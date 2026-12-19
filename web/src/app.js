// The web interface. Every form, table and example is drawn from the contract the server sends;
// no operation, option or limit is written here.
import { Refused, call, examples, register, token } from '/webmcp.js';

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

const ui = {
  card: (title, ...body) => h('section', { className: 'mb-4 rounded-base border border-default bg-neutral-primary-soft p-4 shadow-xs sm:p-6' },
    h('h2', { className: 'mb-4 text-lg font-semibold text-heading' }, title), ...body),
  button: (label, onclick, kind = 'plain') => h('button', { type: 'button', onclick, className: `inline-flex min-h-11 items-center rounded-base px-5 py-2.5 text-sm font-medium focus:ring-4 ${{
    brand: 'bg-brand text-white hover:bg-brand-strong focus:ring-brand-medium',
    danger: 'bg-danger text-white hover:bg-danger-strong focus:ring-danger-medium',
    plain: 'border border-default bg-neutral-primary-soft text-heading hover:bg-neutral-tertiary focus:ring-neutral-tertiary',
  }[kind]}` }, label),
  badge: (label, kind) => h('span', { className: `rounded-sm px-2 py-0.5 text-sm font-medium ${{
    good: 'bg-success-soft text-fg-success-strong', bad: 'bg-danger-soft text-fg-danger-strong',
    busy: 'bg-brand-softer text-fg-brand-strong', none: 'bg-neutral-tertiary text-heading',
  }[kind]}` }, label),
  /** Text that wraps, with the button that copies it above it, never over it. What is no text is JSON. */
  code(value, language = typeof value === 'string' ? '' : 'json') {
    const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    const shown = h('code', {}, text);
    // Colouring a long answer would hold the page up.
    if (language && text.length < 100_000) colours().then(({ highlight }) => { shown.innerHTML = highlight(text, language); });
    const copy = h('button', { type: 'button', className: 'inline-flex min-h-11 items-center px-4 text-sm font-medium text-heading hover:text-fg-brand focus:outline-none focus:ring-4 focus:ring-inset focus:ring-brand-medium', onclick: async () => {
      await navigator.clipboard.writeText(text);
      copy.textContent = 'Copied';
      said.textContent = 'The code was copied';
      setTimeout(() => { copy.textContent = 'Copy'; said.textContent = ''; }, 2000);
    } }, 'Copy');
    const said = h('span', { role: 'status', className: 'sr-only' });
    return h('div', { className: 'overflow-hidden rounded-base border border-default bg-neutral-tertiary' }, h('div', { className: 'flex items-center justify-between border-b border-default ps-4 text-sm' }, h('span', {}, { sh: 'Shell', js: 'JavaScript', graphql: 'GraphQL', json: 'JSON' }[language] ?? 'Text'), said, copy),
      h('pre', { tabIndex: 0, className: 'max-h-96 overflow-y-auto whitespace-pre-wrap wrap-anywhere p-4 text-sm leading-6 text-heading' }, shown));
  },
  /**
   * A table as wide as its box. In a narrow box each row becomes a block that names its cells, so
   * nothing scrolls sideways; the roles keep it a table for those who hear it.
   */
  table(caption, head, rows) {
    const cell = (c, i) => { const td = h('td', { role: 'cell' }, c); td.dataset.label = head[i]; return td; };
    return h('div', { className: 'ui-table', role: 'region', ariaLabel: caption },
      h('table', { role: 'table', className: head.length > 4 ? 'wide' : '' }, h('caption', { className: 'sr-only' }, caption),
        h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' }, head.map((c) => h('th', { scope: 'col', role: 'columnheader' }, c)))),
        h('tbody', { role: 'rowgroup' }, rows.map((r) => h('tr', { role: 'row' }, r.map(cell))))));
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
  link: (href, label) => h('a', { href, className: 'font-medium text-fg-brand underline' }, label),
  alert: (error) => h('div', { role: 'alert', className: 'mb-4 rounded-base bg-danger-soft p-4 text-sm text-fg-danger-strong' },
    h('p', { className: 'font-medium' }, `${error.code ?? 'error'}: ${error.message}`), h('ul', { className: 'list-inside list-disc' }, (error.details ?? []).map((d) => h('li', {}, d)))),
};

const tool = (id) => state.tools.find((t) => t.route.id === id);
const ask = (id, input, options) => call(tool(id), input, { signal: state.leave.signal, ...options });
const kinds = { queued: 'busy', running: 'busy', succeeded: 'good', failed: 'bad', cancelled: 'none', interrupted: 'bad' };
const time = (ms) => (ms ? new Date(ms).toLocaleString() : '-');

/** Shows a refusal in `box`; leaving the page is not one. */
async function attempt(box, work) {
  try {
    box.replaceChildren();
    await work();
  } catch (error) {
    if (error.name !== 'AbortError') box.replaceChildren(ui.alert(error));
  }
}

const field = 'block w-full rounded-base border border-default-medium bg-neutral-secondary-medium px-3 py-2.5 text-base text-heading focus:border-brand focus:ring-brand';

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
    input = h(long ? 'textarea' : 'input', { id, className: field, placeholder: hint, ...(long ? { rows: 2 } : { type: 'text' }) });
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
  const el = h('div', {}, h('label', { htmlFor: id, className: 'mb-2 block text-sm font-medium text-heading' }, name, required ? ' (required)' : ''),
    input, h('p', { id: `${id}-about`, className: 'mt-1 text-sm text-body' }, schema.description ?? ''));
  return { name, el, read, set };
}

/** A whole form; options beyond the operation's own are folded by group. */
function form(t, query = new URLSearchParams()) {
  const { properties, required = [], examples: [example] = [{}] } = t.inputSchema;
  // What an address brings is typed in, never sent by itself.
  const start = { ...example, ...Object.fromEntries([...query].filter(([name]) => name in properties)) };
  // What the example sets comes first, then the options by group, then what is about the request.
  const groups = new Map([['', []]]);
  const option = (name) => state.options.find((o) => o.name === name && o.use !== 'operation');
  const scans = Object.keys(properties).filter(option).length > 5;
  const controls = Object.entries(properties).map(([name, schema]) => {
    const asFile = Boolean(schema.contentEncoding) || (schema.type === 'string' && option(name)?.use === 'content');
    const c = control(name, schema, required.includes(name), asFile);
    if (name in start && !asFile) c.set(start[name]);
    const group = name in start || !scans ? '' : option(name)?.group ?? 'request';
    groups.set(group, [...(groups.get(group) ?? []), c.el]);
    return c;
  });
  const grid = (els) => h('div', { className: 'grid gap-4 md:grid-cols-2' }, els);
  const el = h('div', {}, [...groups].map(([group, els]) => (group
    ? h('details', { className: 'mt-4 rounded-base border border-default p-4' }, h('summary', { className: 'min-h-6 cursor-pointer font-medium text-heading' }, `${group} (${els.length})`), h('div', { className: 'mt-4' }, grid(els)))
    : grid(els))));
  const read = async () => {
    const pairs = await Promise.all(controls.map(async (c) => [c.name, await c.read()]));
    return Object.fromEntries(pairs.filter(([, v]) => v !== undefined));
  };
  return { el, read };
}

const pages = {
  async scan(_, query) {
    const { el, read } = form(tool('scan.start'), query);
    const notice = h('div', { ariaLive: 'polite' });
    const shown = h('div', { ariaLive: 'polite' });
    const plan = () => attempt(notice, async () => {
      const p = await ask('scan.plan', Object.fromEntries(Object.entries(await read()).filter(([k]) => k in tool('scan.plan').inputSchema.properties)));
      shown.replaceChildren(ui.card('Plan', h('p', { className: 'mb-4' }, ui.badge(p.admitted ? 'admitted' : 'refused', p.admitted ? 'good' : 'bad'), ` ${p.refusal ?? `${p.probes} probes to ${p.addresses} addresses, at least ${p.seconds.toFixed(1)} s${p.transmits ? '' : ', nothing is transmitted'}`}`), ui.code(p)));
    });
    const start = () => attempt(notice, async () => { location.hash = `#/jobs/${(await ask('scan.start', await read())).id}`; });
    main.append(ui.card('New scan', notice, el, h('div', { className: 'mt-6 flex flex-wrap gap-3' }, ui.button('Plan', plan), ui.button('Start', start, 'brand'))), shown);
  },

  async jobs(id) {
    if (id) return job(id);
    const { jobs } = await ask('jobs.list', {});
    main.append(ui.card('Jobs', jobs.length ? ui.table('Jobs', ['Job', 'State', 'Records', 'Asked by', 'Created'], jobs.map((j) => [
      ui.link(`#/jobs/${j.id}`, j.label || j.id), ui.badge(j.state, kinds[j.state]), String(j.records), j.caller, time(j.created)]))
      : h('p', {}, 'No job yet. ', ui.link('#/scan', 'Start a scan'), '.')));
  },

  /** Scripts and filters; the page is fetched when it is opened. */
  async ide(view = 'script', query) {
    const { ide } = await import('/ide.js');
    if (!Object.hasOwn(ide, view)) throw new Refused({ code: 'not_found', message: `no editor ${view}`, details: [] });
    await ide[view]({ h, ui, ask, attempt, control, tool, main, field, fileText, state }, query);
  },

  /** Capture sessions and handler packages; the page is fetched when it is opened. */
  async captures(id, query) {
    const { capture } = await import('/capture.js');
    const context = { h, ui, ask, attempt, form, tool, main, field, state, time };
    await (id ? capture.session(context, id) : capture.list(context, query));
  },

  async handlers(id) {
    const { capture } = await import('/capture.js');
    await capture.handlers({ h, ui, ask, attempt, main, time }, id);
  },

  async operations(id) {
    if (id) return operation(tool(id));
    main.append(ui.card('Operations', ui.table('Operations', ['Operation', 'HTTP', 'MCP and WebMCP', 'GraphQL', 'Command', 'Effect'], state.operations.map((o) => [
      h('div', {}, ui.link(`#/operations/${o.id}`, o.title), h('p', {}, o.summary)), o.http, o.mcp, o.graphql, o.cli, o['offline-only'] ? `${o.effect}, offline only here` : o.effect]))));
  },

  async options() {
    const box = h('div');
    const draw = (want) => {
      const hits = state.options.filter((o) => JSON.stringify(o).toLowerCase().includes(want.toLowerCase()));
      box.replaceChildren(h('p', { className: 'my-3', role: 'status' }, `${hits.length} of ${state.options.length} options`), ui.table('Options', ['Option', 'Also', 'Use', 'Meaning'], hits.map((o) => [
        o.name, [...(o.aliases ?? []), ...(o.short ?? [])].join(' '), o.use, o.operation ? ui.link(`#/operations/${o.operation}`, o.operation) : o.summary ?? o.reason])));
    };
    main.append(ui.card('Options', h('label', { htmlFor: 'search', className: 'mb-2 block text-sm font-medium text-heading' }, 'Search'),
      h('input', { id: 'search', type: 'search', className: field, oninput: (e) => draw(e.target.value) }), box));
    draw('');
  },

  async status() {
    const s = state.status;
    const { api, registered, failed } = state.webmcp;
    const secret = h('input', { id: 'token', type: 'password', autocomplete: 'off', className: field });
    main.append(
      ui.card('This server', h('ul', { className: 'mb-4 list-inside list-disc' }, s.missing.map((m) => h('li', {}, m))), ui.code(s)),
      ui.card('WebMCP', h('p', { id: 'webmcp' }, api === 'none' ? 'This browser has no WebMCP. The page, the HTTP API and MCP work without it.'
        : `${registered} tools registered with ${api}, ${state.calls} calls.`), failed.length ? ui.code(failed.join('\n')) : h('p', {}, 'No registration failed.')),
      ui.card('Access', h('label', { htmlFor: 'token', className: 'mb-2 block text-sm font-medium text-heading' }, "The operator's token, kept in this tab"), secret,
        h('div', { className: 'mt-4 flex gap-3' }, ui.button('Use', () => { token.set(secret.value); boot(); }, 'brand'), ui.button('Forget', () => { token.set(''); boot(); }))));
  },
};

async function operation(t) {
  const { el, read } = form(t);
  const answer = h('div', { ariaLive: 'polite', id: 'answer' });
  const shown = h('div');
  const draw = async () => shown.replaceChildren(ui.variants('The way to call it', examples(t, await read(), location.origin, state.surfaces)));
  const run = () => attempt(answer, async () => {
    const seen = [];
    const value = await ask(t.route.id, await read(), { onEvent: (e) => { seen.push(e); answer.replaceChildren(ui.code(seen)); } });
    answer.replaceChildren(ui.code(value));
  });
  el.addEventListener('change', draw);
  await draw();
  main.append(ui.card(t.title, h('p', { className: 'mb-4' }, t.description), el, h('div', { className: 'my-4' }, ui.button('Run', run, t.annotations.consequentialHint ? 'danger' : 'brand')), answer), ui.card('The same call elsewhere', shown));
}

/** Records per port; ECharts is fetched when the first chart is drawn. */
async function portChart(box, records) {
  const { ecInit } = await import('/echarts.js');
  const counts = new Map();
  for (const r of records) counts.set(`${r.proto}/${r.port}`, (counts.get(`${r.proto}/${r.port}`) ?? 0) + 1);
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 15).reverse();
  const ink = getComputedStyle(box).color;
  box.chart ??= ecInit(box);
  box.chart.setOption({
    animation: !matchMedia('(prefers-reduced-motion: reduce)').matches, aria: { enabled: true, label: { description: `Records per port: ${top.map(([k, n]) => `${k} ${n}`).join(', ')}` } }, color: ['#2a78d6'], textStyle: { color: ink },
    grid: { left: 80, right: 24, top: 8, bottom: 32 }, tooltip: {},
    xAxis: { type: 'value', minInterval: 1, axisLabel: { color: ink } }, yAxis: { type: 'category', data: top.map(([k]) => k), axisLabel: { color: ink } },
    series: [{ type: 'bar', name: 'records', data: top.map(([, n]) => n), barMaxWidth: 22 }],
  });
}

async function job(id) {
  const head = h('div');
  const notice = h('div', { ariaLive: 'polite' });
  const chart = h('div', { className: 'h-72 text-heading', role: 'img', ariaLabel: 'Records per port' });
  const found = h('div');
  const opened = h('div');
  const log = h('div');
  const lines = [];
  let drawn;
  const act = (what, then = () => {}) => () => attempt(notice, async () => then(await ask(what, { job: id })));
  const file = (name) => ui.button(name, () => attempt(notice, async () => {
    const a = await ask('jobs.artifact', { job: id, name });
    opened.replaceChildren(ui.card(name, ui.code(a.content)));
  }));
  const draw = async () => {
    const j = await ask('jobs.get', { job: id });
    const { records, total } = await ask('jobs.results', { job: id, limit: 500 });
    const over = j.finished !== null;
    // Drawn again only when something changed: a button replaced under a click would lose it.
    const now = JSON.stringify([j, records]);
    if (now === drawn) return;
    drawn = now;
    head.replaceChildren(
      h('p', { className: 'mb-4', id: 'state' }, ui.badge(j.state, kinds[j.state]), j.reason ? ` ${j.reason}` : '', j.partial ? ' (partial)' : ''),
      h('div', { className: 'mb-1 flex justify-between text-sm font-medium text-heading' }, h('span', { id: 'job-probes' }, `${j.progress.sent} of ${j.progress.total} probes, ${j.progress.phase}`), h('span', { id: 'job-percent' }, `${j.progress.percent} %`)),
      h('progress', { className: 'h-2.5 w-full accent-brand', max: 100, value: j.progress.percent, ariaLabel: 'Progress' }),
      h('div', { className: 'mt-4 flex flex-wrap gap-3' },
        over ? ui.button('Delete', act('jobs.delete', () => { location.hash = '#/jobs'; }), 'danger') : ui.button('Cancel', act('jobs.cancel', draw), 'danger'),
        j.resumable ? ui.button('Resume', act('scan.resume', (next) => { location.hash = `#/jobs/${next.id}`; }), 'brand') : null, j.artifacts.map(file)));
    found.replaceChildren(ui.card(`Records (${total})`, total ? ui.table('Records', ['Address', 'Port', 'What', 'Detail'], records.map((r) => [
      r.ip, `${r.proto}/${r.port}`, r.status ?? r.service, r.banner ?? `${r.reason}, ttl ${r.ttl}`])) : h('p', {}, over ? 'Nothing answered.' : 'Nothing yet.')));
    chart.parentElement.hidden = !total;
    if (total) await portChart(chart, records);
  };
  // The stream says what changes while it happens. Progress moves the bar where it stands; a new
  // state or record draws the job again, one drawing at a time, however fast the events come.
  const moved = (progress) => {
    head.querySelector('progress').value = progress.percent;
    head.querySelector('#job-probes').textContent = `${progress.sent} of ${progress.total} probes, ${progress.phase}`;
    head.querySelector('#job-percent').textContent = `${progress.percent} %`;
  };
  let drawing = Promise.resolve();
  let queued = false;
  const redraw = () => {
    if (!queued) drawing = drawing.then(() => { queued = false; return attempt(notice, draw); });
    queued = true;
  };
  main.append(ui.card(`Job ${id}`, notice, head), opened, ui.card('Records per port', chart), found, ui.card('Events', log));
  await draw();
  await ask('jobs.stream', { job: id }, { onEvent: (e) => {
    lines.push(`${new Date(e.time).toISOString().slice(11, 19)} ${e.type} ${JSON.stringify(e.data)}`);
    log.replaceChildren(ui.code(lines.slice(-200).join('\n')));
    if (e.type === 'progress') moved(e.data);
    else if (e.type !== 'log') redraw();
  } });
  await drawing;
  await draw();
}

const menu = { scan: 'New scan', jobs: 'Jobs', captures: 'Captures', handlers: 'Handlers', ide: 'Editor', operations: 'Operations', options: 'Options', status: 'Status' };

async function route() {
  state.leave.abort();
  state.leave = new AbortController();
  const [path, query] = (location.hash || '#/scan').split(/\?(.*)/s);
  const [, page = 'scan', id] = path.split('/');
  main.replaceChildren();
  document.title = `${menu[page] ?? 'Not found'} - masscand`;
  document.getElementById('menu').replaceChildren(...Object.entries(menu).map(([key, label]) => h('li', {}, h('a', {
    href: `#/${key}`, className: `flex min-h-11 items-center rounded-base px-3 ${key === page ? 'bg-neutral-tertiary font-semibold text-heading' : 'text-body hover:bg-neutral-tertiary'}`, ...(key === page ? { ariaCurrent: 'page' } : {}),
  }, label))));
  const box = h('div');
  main.append(box);
  await attempt(box, () => (pages[page] ?? (() => { throw new Refused({ code: 'not_found', message: `no page ${page}`, details: [] }); }))(id, new URLSearchParams(query)));
}

let registration = new AbortController();

/** Loads the contract, offers the tools to the browser, and draws. Also after a change of token. */
async function boot() {
  registration.abort();
  registration = new AbortController();
  const badge = document.getElementById('readiness');
  const show = (text, kind) => { badge.className = `ms-auto shrink-0 whitespace-nowrap ${ui.badge('', kind).className}`; badge.textContent = text; };
  try {
    const { tools, surfaces } = await call({ route: { method: 'GET', path: '/webmcp.json', mode: 'sync' } }, {});
    for (const el of document.querySelectorAll('[data-surface]')) el.hidden = !surfaces.includes(el.dataset.surface);
    Object.assign(state, { surfaces, tools, status: await call(tools.find((t) => t.route.id === 'system.status'), {}) });
    state.options = (await ask('contract.options', {})).options;
    state.operations = (await ask('contract.operations', {})).operations;
    state.webmcp = await register(tools, { signal: registration.signal, onCall: () => { state.calls += 1; } });
    show(state.status.ready ? 'ready' : 'offline only', state.status.ready ? 'good' : 'none');
  } catch (error) {
    show(error.code ?? 'unreachable', 'bad');
    Object.assign(state, { tools: [], webmcp: { api: 'none', registered: 0, failed: [] }, status: { missing: [error.message] } });
    if (location.hash !== '#/status') { location.hash = '#/status'; return; }
  }
  await route();
}

// Flowbite's drawer hides the sidebar from assistive technology on every width; only a closed
// drawer on a phone is really hidden, and then its links may not take the focus either.
const sidebar = document.getElementById('sidebar');
const wide = matchMedia('(min-width: 640px)');
const reveal = () => {
  if (wide.matches && sidebar.hasAttribute('aria-hidden')) sidebar.removeAttribute('aria-hidden');
  sidebar.inert = sidebar.hasAttribute('aria-hidden');
};
new MutationObserver(reveal).observe(sidebar, { attributeFilter: ['aria-hidden'] });
wide.addEventListener('change', reveal);
addEventListener('hashchange', route);
await boot();
