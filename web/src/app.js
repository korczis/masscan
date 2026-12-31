// The web interface. Every form, table and example is drawn from the contract the server sends;
// no operation, option or limit is written here.
import { Refused, call, examples, register, token } from '/webmcp.js';
import { networks, to, when } from '/tree.js';

const state = { surfaces: [], tools: [], options: [], operations: [], status: null, webmcp: null, calls: 0, leave: new AbortController() };
const main = document.getElementById('main');

/** An element: h('p', { id }, ...children). Text is always text, never markup. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else el[key] = value;
  }
  el.append(...children.flat().filter((c) => c !== null));
  return el;
}

const colours = () => import('/highlight.js');

const press = 'inline-flex min-h-11 items-center justify-center rounded-base px-3 text-sm font-medium focus:outline-none focus:ring-4 disabled:cursor-not-allowed disabled:opacity-50 lg:min-h-8';
const plain = 'border border-default bg-neutral-primary-soft text-heading hover:bg-neutral-tertiary focus:ring-neutral-tertiary';

const ui = {
  /** A box with a title, what belongs beside the title, and regions that own their padding. */
  panel: (title, tools, ...regions) => h('section', { className: 'ui-card' }, h('div', { className: 'ui-head' }, h('h2', {}, title), tools), ...regions),
  card: (title, ...body) => ui.panel(title, [], h('div', { className: 'ui-body' }, ...body)),
  brand: `${press} bg-brand text-white hover:bg-brand-strong focus:ring-brand-medium`,
  button: (label, onclick, kind = 'plain') => h('button', { type: 'button', onclick, className: { brand: ui.brand, danger: `${press} bg-danger text-white hover:bg-danger-strong focus:ring-danger-medium`, plain: `${press} ${plain}` }[kind] }, label),
  small: (label, onclick) => h('button', { type: 'button', onclick, className: `${press} ${plain} lg:min-h-7 lg:px-2 lg:text-xs` }, label),
  /** What cannot be undone: the first press asks, a second one within five seconds does it. */
  twice(label, question, onclick) {
    const button = ui.button(label, () => {
      if (button.textContent === question) { onclick(); return; }
      button.textContent = question;
      setTimeout(() => { button.textContent = label; }, 5000);
    });
    return button;
  },
  /** A button that copies what `text()` gives at that moment, and says whether it did. */
  copy(label, text, className) {
    const button = ui.small(label, async () => {
      // Only a page from https or from this machine is given a clipboard.
      button.textContent = await (async () => navigator.clipboard.writeText(text()))().then(() => 'Copied', () => 'Not copied');
      document.getElementById('said').textContent = button.textContent;
      setTimeout(() => { button.textContent = label; }, 2000);
    });
    if (className) button.className = className;
    return button;
  },
  /** One of several kinds, each with its number, or all of them. */
  segments(label, choose) {
    const el = h('div', { role: 'group', ariaLabel: label, className: 'ui-segments' });
    const draw = (kinds, all, chosen) => {
      const now = JSON.stringify([kinds, all, chosen]);
      if (el.dataset.now === now) return;
      const held = el.contains(document.activeElement);
      el.dataset.now = now;
      el.replaceChildren(...[['', all], ...kinds].map(([name, n]) => h('button', { type: 'button', ariaPressed: String(name === chosen), onclick: () => choose(name) }, `${name || 'all'} `, h('span', {}, count(n)))));
      if (held) el.querySelector('[aria-pressed=true]')?.focus();
    };
    return { el, draw };
  },
  badge: (label, kind) => h('span', { className: `ui-badge rounded-sm px-1.5 py-0.5 text-xs font-medium ${{
    good: 'bg-success-soft text-fg-success-strong', bad: 'bg-danger-soft text-fg-danger-strong',
    busy: 'bg-brand-softer text-fg-brand-strong', none: 'bg-neutral-tertiary text-heading',
  }[kind]}` }, label),
  /** Text that wraps, with the button that copies it above it, never over it. What is no text is JSON. */
  code(value, language = typeof value === 'string' ? '' : 'json') {
    const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    const shown = h('code', {}, text);
    // Colouring a long answer would hold the page up.
    if (language && text.length < 100_000) colours().then(({ highlight }) => { shown.innerHTML = highlight(text, language); });
    const copy = ui.copy('Copy', () => text, 'inline-flex min-h-11 items-center px-3 text-sm font-medium text-heading hover:text-fg-brand focus:outline-none focus:ring-4 focus:ring-inset focus:ring-brand-medium lg:min-h-8');
    return h('div', { className: 'overflow-hidden rounded-base border border-default bg-neutral-tertiary' }, h('div', { className: 'flex items-center justify-between border-b border-default ps-4 text-sm' }, h('span', {}, { sh: 'Shell', js: 'JavaScript', graphql: 'GraphQL', json: 'JSON' }[language] ?? 'Text'), copy),
      h('pre', { tabIndex: 0, className: 'max-h-96 overflow-y-auto whitespace-pre-wrap wrap-anywhere p-3 text-xs leading-5 text-heading' }, shown));
  },
  /**
   * A table as wide as its box. In a narrow box each row becomes a block that names its cells, so
   * nothing scrolls sideways; the roles keep it a table for those who hear it.
   */
  table(caption, head, rows) {
    const body = h('tbody', { role: 'rowgroup' });
    ui.keep(body, rows, (r) => rows.indexOf(r), () => '', (r) => ui.cell(head[0], r[0]), (r) => r.slice(1).map((c, i) => ui.cell(head[i + 1], c)));
    return ui.framed(caption, head, body);
  },
  cell(label, content) { const td = h('td', { role: 'cell' }, content); td.dataset.label = label; return td; },
  framed: (caption, head, body) => h('div', { className: 'ui-table', role: 'region', ariaLabel: caption },
    h('table', { role: 'table', className: head.length > 4 ? 'wide' : '' }, h('caption', { className: 'sr-only' }, caption),
      h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, head.map((c) => h('th', { scope: 'col', role: 'columnheader' }, c)))), body)),
  /**
   * Makes the rows of a table those of `items`. A row is the same element as long as its key is the
   * same, and its first cell is never replaced: what is selected, focused or about to be clicked stays.
   */
  keep(body, items, key, sign, lead, rest) {
    body.rowsByKey ??= new Map();
    const next = new Map(items.map((item) => {
      const row = body.rowsByKey.get(key(item)) ?? { tr: h('tr', { role: 'row' }, lead(item)) };
      if (row.sign !== sign(item)) {
        while (row.tr.children.length > 1) row.tr.lastChild.remove();
        row.tr.append(...rest(item));
        row.sign = sign(item);
      }
      return [key(item), row];
    }));
    for (const [name, { tr }] of body.rowsByKey) if (!next.has(name)) tr.remove();
    let at = body.firstElementChild;
    for (const { tr } of next.values()) if (tr === at) at = at.nextElementSibling; else body.insertBefore(tr, at);
    body.rowsByKey = next;
  },
  /** Views of one thing, one shown at a time: `views` are [id, label, element]. */
  tabs(label, views, wanted, onchoose) {
    let chosen;
    const ids = views.map(([id]) => id);
    const tabs = Object.fromEntries(views.map(([id, name, el]) => {
      Object.assign(el, { id: `view-${id}`, role: 'tabpanel', ariaLabel: name });
      const tab = h('button', { type: 'button', role: 'tab', onclick: () => choose(id), onkeydown: ({ key }) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[key];
        if (step) choose(ids.at((ids.indexOf(id) + step) % ids.length)).focus();
      } }, name);
      tab.setAttribute('aria-controls', el.id);
      return [id, tab];
    }));
    const show = (id) => {
      chosen = id;
      for (const [name, , el] of views) { el.hidden = name !== id; tabs[name].ariaSelected = String(name === id); tabs[name].tabIndex = name === id ? 0 : -1; }
      return tabs[id];
    };
    const choose = (id) => { show(id); onchoose(id); return tabs[id]; };
    show(ids.includes(wanted) ? wanted : ids[0]);
    return { tabs, chosen: () => chosen, list: h('div', { role: 'tablist', ariaLabel: label, className: 'ui-tabs' }, Object.values(tabs)), el: h('div', {}, views.map(([, , el]) => el)) };
  },
  /**
   * The same thing in several forms, one shown at a time: tabs where they fit, a select where they do
   * not. The choice is kept for the next page. `parts` are [name, language, text].
   */
  variants(label, parts) {
    const names = parts.map(([name]) => name);
    const panel = h('div', { role: 'tabpanel', id: 'variant', ariaLabel: label });
    const select = h('select', { ariaLabel: label, className: field, onchange: () => choose(select.value) }, names.map((name) => h('option', {}, name)));
    const tabs = names.map((name) => h('button', { type: 'button', role: 'tab', onclick: () => choose(name), onkeydown: ({ key }) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[key];
      if (step) choose(names.at((names.indexOf(name) + step) % names.length)).focus();
    } }, name));
    const choose = (wanted) => {
      const at = Math.max(0, names.indexOf(wanted));
      localStorage.setItem('surface', names[at]);
      select.value = names[at];
      tabs.forEach((tab, i) => { tab.ariaSelected = String(i === at); tab.tabIndex = i === at ? 0 : -1; tab.setAttribute('aria-controls', 'variant'); });
      panel.replaceChildren(ui.code(parts[at][2], parts[at][1]));
      return tabs[at];
    };
    choose(localStorage.getItem('surface'));
    return h('div', { className: 'variants' }, h('div', { className: 'variants-select' }, select), h('div', { role: 'tablist', ariaLabel: label, className: 'variants-tabs' }, tabs), panel);
  },
  /** Named figures side by side, as many in a row as fit. */
  facts: (pairs) => ui.pairs(h('dl', { className: 'ui-facts' }), pairs),
  /** A name and its value to a line. */
  rows: (pairs) => ui.pairs(h('dl', { className: 'ui-rows-of' }), pairs),
  pairs(list, pairs) { list.replaceChildren(...pairs.map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', {}, value)))); return list; },
  /** What is needed now and then: one line until it is opened. */
  fold: (title, ...body) => h('details', { className: 'ui-fold' }, h('summary', {}, title), h('div', { className: 'mt-2' }, body)),
  /** Where a page is: what it is a part of, each part leading to its own page. */
  trail: (parts) => h('nav', { ariaLabel: 'Breadcrumb', className: 'ui-trail' }, parts.map(([href, label]) => h('a', { href }, label))),
  link: (href, label) => h('a', { href, className: 'font-medium text-fg-brand underline' }, label),
  alert: (error) => h('div', { role: 'alert', className: 'mb-4 rounded-base bg-danger-soft p-4 text-sm text-fg-danger-strong' },
    h('p', { className: 'font-medium' }, `${error.code ?? 'error'}: ${error.message}`), h('ul', { className: 'list-inside list-disc' }, (error.details ?? []).map((d) => h('li', {}, d)))),
};

const tool = (id) => state.tools.find((t) => t.route.id === id);
const ask = (id, input, options) => call(tool(id), input, { signal: state.leave.signal, ...options });
const kinds = { queued: 'busy', running: 'busy', succeeded: 'good', failed: 'bad', cancelled: 'none', interrupted: 'bad' };
const time = (ms) => (ms ? new Date(ms).toLocaleString() : '-');
const count = (n) => Number(n).toLocaleString('en');
const lasted = (from, to) => (from && to ? `${count(((to - from) / 1000).toFixed(1))} s` : '-');

/** Shows a refusal in `box`; leaving the page is not one. */
async function attempt(box, work) {
  try {
    box.replaceChildren();
    await work();
  } catch (error) {
    if (error.name !== 'AbortError') box.replaceChildren(ui.alert(error));
  }
}

const field = 'ui-input block w-full';

/**
 * A list to look through: words to search for, a kind to choose, and one line for each thing.
 * `kind` says which kind a thing is, `cells` its cells without the first, which `lead` makes.
 */
function listing(title, noun, { kind, head, key, lead, cells, tools = [], query }) {
  let items = [];
  const body = h('tbody', { role: 'rowgroup' });
  const said = h('span', { role: 'status', className: 'text-xs text-body' });
  const kinds = ui.segments(`Kinds of ${noun}`, (name) => { chosen = name; draw(); });
  const search = h('input', { type: 'search', id: 'search', ariaLabel: 'Search', placeholder: 'Search', value: query.get('q') ?? '', className: 'ui-input w-full sm:w-56', oninput: () => draw() });
  let chosen = '';
  const draw = () => {
    const text = search.value.trim().toLowerCase();
    const hits = items.filter((x) => JSON.stringify(x).toLowerCase().includes(text));
    kinds.draw(Object.entries(Object.groupBy(hits, kind)).map(([name, some]) => [name, some.length]), hits.length, chosen);
    const shown = hits.filter((x) => !chosen || kind(x) === chosen);
    ui.keep(body, shown, key, (x) => JSON.stringify([cells.length, x, listing.surface]), (x) => ui.cell(head[0], lead(x)), (x) => cells(x).map((c, i) => ui.cell(head[i + 1], c)));
    said.textContent = `${count(shown.length)} of ${count(items.length)} ${noun}`;
  };
  const el = ui.panel(title, [said, h('div', { className: 'flex flex-wrap items-center gap-2 max-sm:w-full sm:ms-auto' }, search, tools)], kinds.el, ui.framed(title, head, body));
  return { el, draw, set: (next) => { items = next; draw(); } };
}

async function fileText(input, base64) {
  const bytes = new Uint8Array(await input.files[0].arrayBuffer());
  return base64 ? btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')) : new TextDecoder().decode(bytes);
}

/** One input from its schema, with `read()` giving the typed value or undefined. */
function control(name, schema, required, asFile) {
  const id = `f-${name}`;
  const hint = schema.examples ? `Example: ${typeof schema.examples[0] === 'string' ? schema.examples[0] : JSON.stringify(schema.examples[0])}` : '';
  const types = (schema.anyOf ?? [schema]).map((s) => s.type);
  const items = schema.items ?? {};
  let input;
  let read;
  if (schema.type === 'boolean') {
    input = h('select', { id, className: field }, h('option', { value: '' }, 'not set'), h('option', { value: 'true' }, 'yes'), h('option', { value: 'false' }, 'no'));
    read = () => JSON.parse(input.value || 'null') ?? undefined;
  } else if (schema.enum ?? items.enum) {
    const many = !schema.enum;
    input = h('select', { id, className: field, multiple: many }, many ? [] : h('option', { value: '' }, 'not set'), (schema.enum ?? items.enum).map((v) => h('option', { value: v }, v)));
    read = () => { const picked = [...input.selectedOptions].map((o) => o.value).filter(Boolean); return picked.length ? (many ? picked : picked[0]) : undefined; };
  } else if (asFile) {
    input = h('input', { id, type: 'file', className: field });
    read = () => (input.files.length ? fileText(input, schema.contentEncoding) : undefined);
  } else {
    const lines = schema.type === 'array';
    const long = lines || schema.maxLength > 1000;
    input = h(long ? 'textarea' : 'input', { id, className: field, placeholder: hint, ...(long ? { rows: 1 } : { type: 'text' }) });
    if (long) input.classList.add('field-sizing-content', 'resize-none');
    const one = (text) => {
      if (items.type === 'object') return JSON.parse(text);
      const numeric = [...types, items.type].some((t) => t === 'integer' || t === 'number');
      if (numeric && text !== '' && !Number.isNaN(Number(text))) return Number(text);
      return types.includes('boolean') && /^(true|false)$/.test(text) ? text === 'true' : text;
    };
    read = () => {
      const text = input.value.trim();
      if (!text) return undefined;
      return lines ? text.split('\n').map((l) => one(l.trim())) : one(text);
    };
  }
  const set = (value) => {
    const texts = [value].flat().map((v) => (typeof v === 'string' ? v : JSON.stringify(v)));
    if (input.options) for (const o of input.options) o.selected = texts.includes(o.value);
    else input.value = texts.join('\n');
  };
  input.setAttribute('aria-describedby', `${id}-about`);
  const el = h('div', {}, h('label', { htmlFor: id, className: 'mb-0.5 block text-xs font-medium text-heading' }, name, required ? ' (required)' : ''),
    input, h('p', { id: `${id}-about`, className: 'mt-0.5 line-clamp-2 text-xs text-body', title: schema.description ?? '' }, schema.description ?? ''));
  return { name, el, read, set, given: () => (input.type === 'file' ? input.files.length > 0 : input.value !== '') };
}

/** A whole form; options beyond the operation's own are folded by group. */
function form(t, query = new URLSearchParams(), usual = {}) {
  const { properties, required = [], examples: [example] = [{}] } = t.inputSchema;
  // What an address brings is typed in, never sent by itself.
  const start = { ...example, ...usual, ...Object.fromEntries([...query].filter(([name]) => name in properties)) };
  // What the example sets comes first, then the options by group, then what is about the request.
  const groups = new Map([['', []]]);
  const option = (name) => state.options.find((o) => o.name === name && o.use !== 'operation');
  const scans = Object.keys(properties).filter(option).length > 5;
  const controls = Object.entries(properties).map(([name, schema]) => {
    const asFile = Boolean(schema.contentEncoding) || (schema.type === 'string' && option(name)?.use === 'content');
    const c = control(name, schema, required.includes(name), asFile);
    if (name in start && !asFile) c.set(start[name]);
    const group = name in start || !scans ? '' : option(name)?.group ?? 'request';
    groups.set(group, [...(groups.get(group) ?? []), c]);
    return c;
  });
  const grid = (some) => h('div', { className: 'ui-fields' }, some.map((c) => c.el));
  // A folded group says how many of its options are set, so nothing is in force unseen.
  const folds = [...groups].filter(([group]) => group).map(([group, some]) => {
    const fold = ui.fold('', grid(some));
    const name = () => { const set = some.filter((c) => c.given()).length; fold.firstChild.textContent = `${group} (${some.length})${set ? `, ${set} set` : ''}`; };
    fold.addEventListener('input', name);
    name();
    return fold;
  });
  const el = h('div', {}, grid(groups.get('')), h('div', { className: 'mt-3 grid grid-cols-2 gap-1.5 empty:hidden sm:grid-cols-4 2xl:grid-cols-6' }, folds));
  const read = async () => {
    const pairs = await Promise.all(controls.map(async (c) => [c.name, await c.read()]));
    return Object.fromEntries(pairs.filter(([, v]) => v !== undefined));
  };
  return { el, read };
}

const same = 'The way to call it';
const beside = 'grid items-start gap-x-2 xl:grid-cols-[minmax(0,1fr)_26rem]';

/** Tells `then` that the form was changed, once the typing pauses. */
function settled(el, then) {
  let due;
  el.addEventListener('input', () => { clearTimeout(due); due = setTimeout(then, 250); });
}

/** A part of the page that is fetched when it is needed. Whoever left meanwhile gets nothing drawn. */
async function part(...paths) {
  const { signal } = state.leave;
  const all = await Promise.all(paths.map((path) => import(path)));
  signal.throwIfAborted();
  return all;
}

/** What a part of the page works with. Its questions end with the page they were asked for, whenever they are asked. */
const kit = () => ({ h, ui, ask: ((signal) => (id, input, options) => ask(id, input, { signal, ...options }))(state.leave.signal), attempt, state, main, count, kinds, time, lasted, ago, tool, examples, same, recent, Refused });

const pages = {
  async scan(_, query) {
    const t = tool('scan.start');
    const { policy } = state.status;
    // The form opens with what this server may scan, and still sends nothing until told to.
    const { el, read } = form(t, query, { ...(policy.allow.length ? { range: policy.allow } : {}), rate: Math.min(t.inputSchema.properties.rate.examples[0], policy['max-rate']) });
    const notice = h('div', { ariaLive: 'polite' });
    const shown = h('div', { ariaLive: 'polite' });
    const calls = h('div', { className: 'ui-body' });
    let latest = 0;
    // What is shown stays until the next plan, or the reason there is none, takes its place.
    const plan = async () => {
      const mine = latest += 1;
      const next = h('div');
      let admitted = false;
      await attempt(next, async () => {
        const input = await read();
        calls.replaceChildren(ui.variants(same, examples(t, input, location.origin, state.surfaces)));
        const p = await ask('scan.plan', Object.fromEntries(Object.entries(input).filter(([k]) => k in tool('scan.plan').inputSchema.properties)));
        admitted = p.admitted;
        next.append(ui.facts([['Addresses', count(p.addresses)], ['Probes', count(p.probes)], ['Sending takes', `${count(p.seconds.toFixed(1))} s`]]),
          h('p', { className: 'mt-2 mb-1 text-xs' }, `${count(p.rate)} of at most ${count(policy['max-rate'])} packets/s`), h('div', { className: 'ui-bar rounded-full' }, h('div', { style: `width: ${Math.min(100, (p.rate / policy['max-rate']) * 100)}%` })),
          h('p', { className: 'mt-3 text-sm' }, ui.badge(p.admitted ? 'admitted' : 'refused', p.admitted ? 'good' : 'bad'), ` ${p.refusal ?? (p.transmits ? 'Start sends packets to this network.' : 'A rehearsal: nothing is transmitted.')}`));
      });
      // An answer to what the form said before is no answer to what it says now.
      if (mine !== latest) return;
      start.disabled = !admitted;
      shown.replaceChildren(next);
    };
    const start = ui.button('Start', () => attempt(notice, async () => { location.hash = `#/jobs/${(await ask('scan.start', await read())).id}`; }), 'brand');
    start.classList.add('w-full');
    settled(el, plan);
    main.append(h('div', { className: beside },
      ui.card('New scan', query.has('like') ? h('p', { className: 'mb-3 text-sm' }, 'Addresses, ports and rate are those of ', ui.link(`#/jobs/${query.get('like')}`, 'this job'), '; every other option is as usual.') : null, el),
      h('div', { className: 'min-w-0 xl:sticky xl:top-14' }, ui.card('Plan', shown, h('div', { className: 'mt-3' }, notice, start)), ui.panel('The same call elsewhere', [], calls))));
    await plan();
  },

  async jobs(id, query) {
    const [page] = await part('/job.js');
    await (id ? page.job(kit(), id, query) : page.jobs(kit(), query));
  },
  ...Object.fromEntries(['networks', 'addresses', 'ports'].map((kind) => [kind, async (name) => (await part('/found.js'))[0].pages[kind](kit(), name)])),

  /** Scripts and filters; the page is fetched when it is opened. */
  async ide(view = 'script', query) {
    const [{ ide }] = await part('/ide.js');
    if (!Object.hasOwn(ide, view)) throw new Refused({ code: 'not_found', message: `no editor ${view}`, details: [] });
    await ide[view]({ ...kit(), part, control, field, fileText }, query);
  },

  async operations(id, query) {
    if (id) return operation(tool(id));
    // One name for each operation: the one it has where the reader calls it from.
    const names = { HTTP: 'http', 'MCP and WebMCP': 'mcp', GraphQL: 'graphql', Command: 'cli' };
    const where = h('select', { ariaLabel: 'Names for', className: 'ui-input', onchange: () => { listing.surface = where.value; list.draw(); } }, Object.keys(names).map((name) => h('option', { selected: name === listing.surface }, name)));
    const list = listing('Operations', 'operations', {
      query, kind: (o) => o.effect, key: (o) => o.id, tools: [where], head: ['Operation', 'What it does', 'Effect', 'Its name there'],
      lead: (o) => h('a', { href: `#/operations/${o.id}`, className: 'font-medium text-fg-brand hover:underline' }, o.title),
      cells: (o) => [o.summary, h('span', {}, ui.badge(o.effect, { network: 'bad', state: 'busy' }[o.effect] ?? 'none'), o['offline-only'] ? [' ', ui.badge('offline only', 'none')] : ''), h('code', { className: 'text-xs' }, o[names[where.value]])],
    });
    list.set(state.operations);
    main.append(list.el);
  },

  async options(name, query) {
    if (name) return option(state.options.find((o) => o.name === name) ?? (() => { throw new Refused({ code: 'not_found', message: `no option ${name}`, details: [] }); })());
    const list = listing('Options', 'options', {
      query, kind: (o) => o.use, key: (o) => o.name, head: ['Option', 'Meaning', 'Also', 'Use'],
      lead: (o) => h('a', { href: to('options', o.name), className: 'font-mono font-medium text-fg-brand hover:underline' }, o.name),
      cells: (o) => [o.operation ? ui.link(`#/operations/${o.operation}`, o.operation) : o.summary ?? o.reason, [...(o.aliases ?? []), ...(o.short ?? [])].join(' '), ui.badge(o.use, { input: 'good', refused: 'bad' }[o.use] ?? 'none')],
    });
    list.set(state.options);
    main.append(list.el);
  },

  async status() {
    const s = state.status;
    const { api, registered, failed } = state.webmcp;
    const secret = h('input', { id: 'token', type: 'password', autocomplete: 'off', className: field });
    const text = (value) => (typeof value === 'number' ? count(value) : typeof value === 'boolean' ? (value ? 'yes' : 'no') : value.join(', ') || 'none');
    // Without its token a server tells neither its tools nor its limits.
    const says = (name) => tool('system.status').outputSchema.properties.policy.properties[name].description.replace(/\.$/, '');
    const { fingerprint, ...limits } = s.policy ?? {};
    main.append(h('div', { className: 'grid items-start gap-x-2 lg:grid-cols-2 2xl:grid-cols-3' },
      ui.panel('This server', [], h('ul', { className: 'list-inside list-disc p-3 text-sm empty:hidden' }, s.missing.map((m) => h('li', {}, m))),
        fingerprint ? ui.rows([['Version', s.version], ['masscan', s.masscan], ...Object.entries(limits).map(([name, value]) => [[`${says(name)} `, h('code', {}, name)], text(value)])]) : null),
      ui.card('Access', h('label', { htmlFor: 'token', className: 'mb-1 block text-sm font-medium text-heading' }, "The operator's token, kept in this tab"), secret,
        h('div', { className: 'mt-3 flex gap-2' }, ui.button('Use', () => { token.set(secret.value); boot(); }, 'brand'), ui.button('Forget', () => { token.set(''); boot(); }))),
      ui.card('WebMCP', h('p', { id: 'webmcp', className: 'text-sm' }, api === 'none' ? 'This browser has no WebMCP. The page, the HTTP API and MCP work without it.'
        : `${registered} tools registered with ${api}, ${state.calls} calls.`), failed.length ? ui.code(failed.join('\n')) : h('p', { className: 'text-sm' }, 'No registration failed.'))),
    ui.fold('All of it, as the API answers', ui.code(s)));
  },
};

/** An option of masscan: what it means, what it takes, and every operation that has it. */
function option(o) {
  document.title = `${o.name} - masscand`;
  const takers = state.tools.filter((t) => Object.hasOwn(t.inputSchema.properties ?? {}, o.name));
  main.append(h('div', { className: beside },
    h('div', { className: 'min-w-0' }, ui.panel(o.name, [ui.badge(o.use, { input: 'good', refused: 'bad' }[o.use] ?? 'none')], h('p', { className: 'px-3 py-2 text-sm' }, o.summary ?? o.reason ?? `It is the operation ${o.operation}.`),
      ui.rows([['Group', o.group], ['Other names', [...(o.aliases ?? []), ...(o.short ?? [])].join(' ') || 'none'], ['Holds a secret', o.credential ? 'yes' : 'no'], ...(o.operation ? [['Operation', ui.link(`#/operations/${o.operation}`, o.operation)]] : [])])),
    o.schema ? ui.card('What it takes', ui.code({ type: o.schema, example: o.example })) : ''),
    ui.panel('Operations that have it', [], takers.length ? h('ul', { className: 'ui-leads' }, takers.map((t) => h('li', {}, h('a', { href: `#/operations/${t.route.id}` }, h('span', {}, t.title), h('code', { className: 'ms-auto text-xs' }, t.route.id))))) : h('p', { className: 'p-3 text-sm' }, 'None takes it as an input.'))));
}

async function operation(t) {
  document.title = `${t.title} - masscand`;
  const { el, read } = form(t);
  const answer = h('div', { ariaLive: 'polite', id: 'answer' });
  const shown = h('div');
  const draw = async () => shown.replaceChildren(ui.variants(same, examples(t, await read(), location.origin, state.surfaces)));
  const run = () => attempt(answer, async () => {
    const seen = [];
    const value = await ask(t.route.id, await read(), { onEvent: (e) => { seen.push(e); answer.replaceChildren(ui.code(seen)); } });
    answer.replaceChildren(ui.code(value));
  });
  settled(el, draw);
  await draw();
  main.append(h('div', { className: beside }, ui.card(t.title, h('p', { className: 'mb-3 text-sm' }, t.description), el, h('div', { className: 'my-3' }, ui.button('Run', run, t.annotations.consequentialHint ? 'danger' : 'brand')), answer), ui.card('The same call elsewhere', shown)));
}

/**
 * The networks in the menu of every page, the one last scanned first; the one being read shows its last
 * scans. A server that does not answer has said so elsewhere.
 */
async function recent() {
  const { jobs } = await call(tool('jobs.list'), { limit: 100 }).catch(() => ({ jobs: [] }));
  const here = decodeURIComponent(location.hash.split('?')[0]);
  const line = (j, text, href) => h('a', { href, className: 'ui-menu gap-2', ...(decodeURIComponent(href) === here ? { ariaCurrent: 'page' } : {}) }, h('span', { className: `dot ${kinds[j.state]}` }),
    h('span', { className: 'truncate font-mono text-xs' }, text), h('span', { className: 'sr-only' }, j.state), h('span', { className: 'ms-auto shrink-0 text-xs' }, ago(j.created)));
  const list = document.getElementById('recent');
  const held = list.contains(document.activeElement) && document.activeElement.getAttribute('href');
  list.replaceChildren(...[...networks(jobs)].slice(0, 6).map(([name, some]) => {
    const inside = here === `#/networks/${name}` || some.some((j) => here === `#/jobs/${j.id}`);
    return h('li', {}, line(some[0], name, to('networks', name)), inside ? h('ul', { className: 'ms-3 border-s border-default ps-1' }, some.slice(0, 5).map((j) => h('li', {}, line(j, j.label || when(j.created), to('jobs', j.id))))) : '');
  }));
  if (held) list.querySelector(`[href="${held}"]`)?.focus();
  return jobs.length;
}

const ago = (then) => { const [n, unit] = [[86400, 'd'], [3600, 'h'], [60, 'm'], [1, 's']].map(([s, u]) => [Math.floor((Date.now() - then) / 1000 / s), u]).find(([k]) => k > 0) ?? [0, 's']; return `${n}${unit}`; };

/** The pages of the menu: a name, and an outline of 24 by 24 in the manner of Flowbite Icons. */
const menu = {
  jobs: ['Jobs', 'M4 5h16M8 12h12M8 19h12M4 5v14m0-7h4m-4 7h4'], scan: ['New scan', 'm20 20-4.500-4.500M17 10.500a6.500 6.500 0 1 1-13 0 6.500 6.500 0 0 1 13 0Z'],
  ide: ['Editor', 'm8 8-4 4 4 4m8-8 4 4-4 4M13.500 6l-3 12'], operations: ['Operations', 'M4 5h16v14H4V5Zm3.500 4 3 3-3 3M13 15h4'],
  options: ['Options', 'M4 7h9m5 0h2M4 17h2m5 0h9M13 4.500v5h5v-5h-5Zm-7 10v5h5v-5H6Z'], status: ['Status', 'M3 12h4l3-7 4 14 3-7h4'],
};
const icon = (d) => {
  const [svg, path] = ['svg', 'path'].map((name) => document.createElementNS('http://www.w3.org/2000/svg', name));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
};

async function route() {
  state.leave.abort();
  state.leave = new AbortController();
  const [path, query] = location.hash.split(/\?(.*)/s);
  const [, page = 'scan', id] = path.split('/').map(decodeURIComponent);
  main.replaceChildren();
  document.title = `${menu[page]?.[0] ?? 'Not found'} - masscand`;
  document.getElementById('menu').replaceChildren(...Object.entries(menu).map(([key, [label, outline]]) => h('li', {}, h('a', {
    href: `#/${key}`, className: 'ui-menu', ...(key === page && !(key === 'jobs' && id) ? { ariaCurrent: 'page' } : {}),
  }, icon(outline), label, h('span', { ariaHidden: 'true', className: 'ms-auto text-xs' }, { operations: state.operations.length, options: state.options.length }[key] || '')))));
  const box = h('div');
  main.append(box);
  await attempt(box, () => (pages[page] ?? (() => { throw new Refused({ code: 'not_found', message: `no page ${page}`, details: [] }); }))(id, new URLSearchParams(query)));
}

// A click anywhere on a line does what its name does. The name is the link; keys and readers use that.
main.addEventListener('click', ({ target }) => {
  const line = target.closest('tbody tr');
  if (!line || target.closest('a, button') || String(getSelection())) return;
  (line.cells[0].querySelector('a') ?? line.cells[0].querySelector('button'))?.click();
});

let registration = new AbortController();

/** Loads the contract, offers the tools to the browser, and draws. Also after a change of token. */
async function boot() {
  registration.abort();
  registration = new AbortController();
  const badge = document.getElementById('readiness');
  const show = (text, kind) => { badge.className = `ms-auto shrink-0 whitespace-nowrap md:ms-0 ${ui.badge('', kind).className}`; badge.textContent = text; };
  try {
    const { tools, surfaces } = await call({ route: { method: 'GET', path: '/webmcp.json', mode: 'sync' } }, {});
    for (const el of document.querySelectorAll('[data-surface]')) el.hidden = !surfaces.includes(el.dataset.surface);
    Object.assign(state, { surfaces, tools, status: await call(tools.find((t) => t.route.id === 'system.status'), {}) });
    state.options = (await ask('contract.options', {})).options;
    state.operations = (await ask('contract.operations', {})).operations;
    state.webmcp = await register(tools, { signal: registration.signal, onCall: () => { state.calls += 1; } });
    const { policy } = state.status;
    document.getElementById('scope').textContent = `may scan ${policy.allow.join(', ') || 'nothing, only rehearse'} \u00b7 at most ${count(policy['max-rate'])} packets/s`;
    show(state.status.ready ? 'ready' : 'offline only', state.status.ready ? 'good' : 'none');
  } catch (error) {
    show(error.code ?? 'unreachable', 'bad');
    document.getElementById('scope').textContent = '';
    Object.assign(state, { tools: [], webmcp: { api: 'none', registered: 0, failed: [] }, status: { missing: [error.message] } });
    if (location.hash !== '#/status') { location.hash = '#/status'; return; }
  }
  const jobs = await recent();
  // The page opens on what there is to see: the jobs, or the form that makes the first one.
  if (!location.hash) history.replaceState(null, '', jobs ? '#/jobs' : '#/scan');
  await route();
}

// Flowbite's drawer hides the sidebar from assistive technology on every width; only a closed
// drawer on a phone is really hidden, and then its links may not take the focus either.
const sidebar = document.getElementById('sidebar');
const wide = matchMedia('(min-width: 1024px)');
const reveal = () => {
  if (wide.matches && sidebar.hasAttribute('aria-hidden')) sidebar.removeAttribute('aria-hidden');
  sidebar.inert = sidebar.hasAttribute('aria-hidden');
};
new MutationObserver(reveal).observe(sidebar, { attributeFilter: ['aria-hidden'] });
wide.addEventListener('change', reveal);
addEventListener('hashchange', () => { route(); recent(); });
await boot();

// For the tests of the kit alone.
export { h, ui };
