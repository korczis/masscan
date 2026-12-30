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
  card: (title, ...body) => h('section', { className: 'mb-3 min-w-0 rounded-base border border-default bg-neutral-primary-soft p-3 shadow-xs sm:p-4' },
    h('h2', { className: 'mb-3 text-base font-semibold text-heading' }, title), ...body),
  button: (label, onclick, kind = 'plain') => h('button', { type: 'button', onclick, className: `inline-flex min-h-11 items-center rounded-base px-4 py-1.5 text-sm lg:min-h-9 font-medium focus:ring-4 ${{
    brand: 'bg-brand text-white hover:bg-brand-strong focus:ring-brand-medium',
    danger: 'bg-danger text-white hover:bg-danger-strong focus:ring-danger-medium',
    plain: 'border border-default bg-neutral-primary-soft text-heading hover:bg-neutral-tertiary focus:ring-neutral-tertiary',
  }[kind]}` }, label),
  badge: (label, kind) => h('span', { className: `rounded-sm px-1.5 py-0.5 text-xs font-medium ${{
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
  /** Named figures side by side, as many in a row as fit. */
  facts: (pairs) => h('dl', { className: 'ui-facts' }, pairs.map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', {}, value)))),
  /** What is needed now and then: one line until it is opened. */
  fold: (title, ...body) => h('details', { className: 'ui-fold' }, h('summary', {}, title), h('div', { className: 'mt-3' }, body)),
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

const field = 'block w-full rounded-base border border-default-medium bg-neutral-secondary-medium px-3 py-2 text-base text-heading focus:border-brand lg:py-1.5 lg:text-sm focus:ring-brand';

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
  const el = h('div', {}, h('label', { htmlFor: id, className: 'mb-1 block text-sm font-medium text-heading' }, name, required ? ' (required)' : ''),
    input, h('p', { id: `${id}-about`, className: 'mt-1 text-xs text-body' }, schema.description ?? ''));
  return { name, el, read, set };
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
    groups.set(group, [...(groups.get(group) ?? []), c.el]);
    return c;
  });
  const grid = (els) => h('div', { className: 'ui-fields' }, els);
  const el = h('div', {}, grid(groups.get('')), h('div', { className: 'mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3' }, [...groups].filter(([group]) => group).map(([group, els]) => ui.fold(`${group} (${els.length})`, grid(els)))));
  const read = async () => {
    const pairs = await Promise.all(controls.map(async (c) => [c.name, await c.read()]));
    return Object.fromEntries(pairs.filter(([, v]) => v !== undefined));
  };
  return { el, read };
}

const pages = {
  async scan(_, query) {
    const t = tool('scan.start');
    const { policy } = state.status;
    // The form opens with what this server may scan, and still sends nothing until told to.
    const { el, read } = form(t, query, { ...(policy.allow.length ? { range: policy.allow } : {}), rate: Math.min(t.inputSchema.properties.rate.examples[0], policy['max-rate']) });
    const notice = h('div', { ariaLive: 'polite' });
    const shown = h('div', { ariaLive: 'polite' });
    const calls = h('div');
    // What is shown stays until the next plan, or the reason there is none, takes its place.
    const plan = async () => {
      const next = h('div');
      await attempt(next, async () => {
        const input = await read();
        calls.replaceChildren(ui.variants('The way to call it', examples(t, input, location.origin, state.surfaces)));
        const p = await ask('scan.plan', Object.fromEntries(Object.entries(input).filter(([k]) => k in tool('scan.plan').inputSchema.properties)));
        next.append(ui.facts([['Addresses', count(p.addresses)], ['Probes', count(p.probes)], ['Packets/s', count(p.rate)], ['At least', `${p.seconds.toFixed(1)} s`]]),
          h('p', { className: 'mt-3 text-sm' }, ui.badge(p.admitted ? 'admitted' : 'refused', p.admitted ? 'good' : 'bad'), ` ${p.refusal ?? (p.transmits ? 'Start sends packets to this network.' : 'A rehearsal: nothing is transmitted.')}`));
      });
      shown.replaceChildren(next);
    };
    const start = () => attempt(notice, async () => { location.hash = `#/jobs/${(await ask('scan.start', await read())).id}`; });
    el.addEventListener('change', plan);
    main.append(h('div', { className: 'grid items-start gap-x-3 xl:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]' },
      ui.card('New scan', el),
      h('div', { className: 'min-w-0 xl:sticky xl:top-15' }, ui.card('Plan', notice, ui.button('Start', start, 'brand'), h('div', { className: 'mt-3' }, shown)), ui.card('The same call elsewhere', calls))));
    await plan();
  },

  async jobs(id) {
    if (id) return job(id);
    const { jobs } = await ask('jobs.list', {});
    main.append(ui.card('Jobs', jobs.length ? ui.table('Jobs', ['Job', 'State', 'Target', 'Ports', 'Probes', 'Records', 'Took', 'Asked by', 'Created'], jobs.map((j) => [
      ui.link(`#/jobs/${j.id}`, j.label || j.id), ui.badge(j.state, kinds[j.state]), j.plan.ranges.join(', '), j.plan.ports, count(j.progress.sent), count(j.records), lasted(j.started, j.finished), j.caller, time(j.created)]))
      : h('p', {}, 'No job yet. ', ui.link('#/scan', 'Start a scan'), '.')));
  },

  /** Scripts and filters; the page is fetched when it is opened. */
  async ide(view = 'script', query) {
    const { ide } = await import('/ide.js');
    if (!Object.hasOwn(ide, view)) throw new Refused({ code: 'not_found', message: `no editor ${view}`, details: [] });
    await ide[view]({ h, ui, ask, attempt, control, tool, main, field, fileText, state }, query);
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
    const text = (value) => (typeof value === 'number' ? count(value) : [value].flat().join(', ') || 'none');
    const { fingerprint, ...limits } = s.policy ?? {};
    main.append(
      ui.card('This server', h('ul', { className: 'mb-3 list-inside list-disc empty:hidden' }, s.missing.map((m) => h('li', {}, m))),
        fingerprint ? ui.facts([['Version', s.version], ['masscan', s.masscan], ...Object.entries(limits).map(([name, value]) => [name, text(value)])]) : null,
        h('div', { className: 'mt-3' }, ui.fold('All of it, as the API answers', ui.code(s)))),
      h('div', { className: 'grid items-start gap-x-3 lg:grid-cols-2' },
        ui.card('WebMCP', h('p', { id: 'webmcp' }, api === 'none' ? 'This browser has no WebMCP. The page, the HTTP API and MCP work without it.'
          : `${registered} tools registered with ${api}, ${state.calls} calls.`), failed.length ? ui.code(failed.join('\n')) : h('p', {}, 'No registration failed.')),
        ui.card('Access', h('label', { htmlFor: 'token', className: 'mb-1 block text-sm font-medium text-heading' }, "The operator's token, kept in this tab"), secret,
          h('div', { className: 'mt-3 flex gap-2' }, ui.button('Use', () => { token.set(secret.value); boot(); }, 'brand'), ui.button('Forget', () => { token.set(''); boot(); })))));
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
  main.append(h('div', { className: 'grid items-start gap-x-3 xl:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]' }, ui.card(t.title, h('p', { className: 'mb-3' }, t.description), el, h('div', { className: 'my-3' }, ui.button('Run', run, t.annotations.consequentialHint ? 'danger' : 'brand')), answer), ui.card('The same call elsewhere', shown)));
}

/** What a scan found, by address and then by port. A probe that is repeated is answered again; it counts once. */
function findings() {
  const hosts = new Map();
  const add = (r) => {
    const host = hosts.get(r.ip) ?? { ip: r.ip, ttl: r.ttl, first: r.time, ports: new Map() };
    const name = `${r.proto}/${r.port}`;
    const port = host.ports.get(name) ?? { name, status: 'open', says: new Set() };
    if (r.status) port.status = r.status; else port.says.add(`${r.service}: ${r.banner}`);
    host.ports.set(name, port);
    hosts.set(r.ip, host);
  };
  return { hosts, add };
}

const natural = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const open = (host) => [...host.ports.values()].filter((p) => p.status === 'open');

/** Addresses per open port, most first, as [port, count]. */
function perPort(hosts) {
  const counts = new Map();
  for (const p of hosts.flatMap(open)) counts.set(p.name, (counts.get(p.name) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || natural(a[0], b[0]));
}

/** ECharts is fetched when the first chart is drawn. */
async function portChart(box, counts) {
  const { ecInit } = await import('/echarts.js');
  const top = counts.slice(0, 12).reverse();
  // The colour of the text around it, also after a change of theme.
  const ink = 'currentColor';
  box.style.height = `${top.length * 22 + 8}px`;
  box.chart ??= ecInit(box);
  box.chart.setOption({
    animation: !matchMedia('(prefers-reduced-motion: reduce)').matches, aria: { enabled: true, label: { description: `Addresses per open port: ${top.map(([k, n]) => `${k} ${n}`).join(', ')}` } }, color: ['#2a78d6'], textStyle: { color: ink },
    grid: { left: 72, right: 40, top: 4, bottom: 4 }, tooltip: {},
    xAxis: { type: 'value', show: false }, yAxis: { type: 'category', data: top.map(([k]) => k), axisLabel: { color: ink }, axisLine: { show: false }, axisTick: { show: false } },
    series: [{ type: 'bar', name: 'addresses', data: top.map(([, n]) => n), barWidth: 14, itemStyle: { borderRadius: 3 }, label: { show: true, position: 'right', color: ink } }],
  });
}

/** Where in the network the answers come from: each /24 that answered, address by address. */
function addressMap(hosts) {
  const blocks = Map.groupBy(hosts.filter((x) => x.ip.includes('.')), (x) => x.ip.slice(0, x.ip.lastIndexOf('.')));
  return [...blocks].slice(0, 4).map(([block, found]) => {
    const at = new Map(found.map((x) => [x.ip, x]));
    return h('figure', { className: 'mb-2' }, h('figcaption', { className: 'mb-1 text-xs text-body' }, `${block}.0/24: ${found.length} answered`),
      h('div', { className: 'addresses', role: 'img', ariaLabel: `Answered in ${block}.0/24: ${found.map((x) => x.ip).join(', ')}` }, Array.from({ length: 256 }, (_, i) => {
        const host = at.get(`${block}.${i}`);
        return host ? h('span', { className: 'found', title: `${host.ip}: ${open(host).length} open`, style: `--much: ${Math.min(100, 40 + open(host).length * 15)}%` }) : h('span');
      })));
  });
}

/** One row for each address, each port in the same place in every row. */
function hostTable(hosts, common) {
  const chip = (p) => h('span', { className: p.status, title: `${p.name} ${p.status}` }, p.name.replace('tcp/', ''));
  const says = hosts.some((x) => [...x.ports.values()].some((p) => p.says.size));
  return ui.table('Addresses', ['Address', 'Ports', ...(says ? ['Says'] : []), 'First seen'], hosts.slice(0, 200).map((x) => [
    h('span', { className: 'font-mono font-medium text-heading' }, x.ip),
    h('div', { className: 'ports' }, common.map((name) => (x.ports.has(name) ? chip(x.ports.get(name)) : h('span', { className: 'none', ariaHidden: 'true' }))), [...x.ports.values()].filter((p) => !common.includes(p.name)).map(chip)),
    ...(says ? [h('div', {}, [...x.ports.values()].flatMap((p) => [...p.says].map((said) => h('p', { className: 'line-clamp-2 text-xs', title: said }, `${p.name} ${said}`))))] : []),
    new Date(x.first * 1000).toLocaleTimeString()]));
}

/** A job: what it does now and what it found, drawn from its events as they come. */
async function job(id) {
  const [notice, head, line, buttons, opened, chart, map, table, log] = Array.from({ length: 9 }, () => h('div'));
  notice.ariaLive = 'polite';
  Object.assign(chart, { className: 'text-heading', role: 'img', ariaLabel: 'Addresses per open port' });
  const { hosts, add } = findings();
  const lines = [];
  const events = ui.fold('Events', log);
  const wanted = h('input', { type: 'search', ariaLabel: 'Filter the addresses', placeholder: 'Filter: address, port or text', className: `${field} mb-3 sm:max-w-xs`, oninput: () => drawTable() });
  const nothing = h('p');
  const found = h('div', { hidden: true }, h('div', { className: 'grid items-start gap-x-3 xl:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]' },
    ui.card('Addresses', wanted, table), h('div', { className: 'min-w-0 max-xl:order-first' }, ui.card('Open ports', chart), ui.card('Where they are', map))));
  let j;
  let now = 0;
  let due;
  let fresh = true;

  const act = (what, then) => () => attempt(notice, async () => then(await ask(what, { job: id })));
  const file = (name) => ui.button(name, () => attempt(notice, async () => {
    const a = await ask('jobs.artifact', { job: id, name });
    opened.replaceChildren(ui.card(name, ui.code(a.content)));
  }));
  const drawTable = () => {
    const all = [...hosts.values()].sort((a, b) => natural(a.ip, b.ip));
    const text = wanted.value.trim().toLowerCase();
    const hits = all.filter((x) => [x.ip, ...[...x.ports.values()].flatMap((p) => [p.name, ...p.says])].join(' ').toLowerCase().includes(text));
    const common = perPort(all).slice(0, 12).map(([name]) => name).sort(natural);
    table.replaceChildren(hostTable(hits, common), h('p', { className: 'mt-2 text-xs text-body', role: 'status' }, `${count(Math.min(200, hits.length))} of ${count(all.length)} addresses`));
  };
  const draw = async () => {
    due = undefined;
    const all = [...hosts.values()];
    const over = j.finished !== null;
    const { sent, total, percent, pps, phase } = j.progress;
    line.replaceChildren(h('span', { id: 'state' }, ui.badge(j.state, kinds[j.state]), j.reason ? ` ${j.reason}` : '', j.partial ? ' (partial)' : ''),
      h('span', { className: 'font-mono text-heading' }, j.plan.ranges.join(', ')), h('span', { className: 'min-w-0 wrap-anywhere' }, `ports ${j.plan.ports}`), over ? '' : phase);
    head.replaceChildren(
      h('div', { className: 'ui-bar mb-3', role: 'progressbar', ariaLabel: 'Progress', ariaValueNow: percent }, h('div', { style: `width: ${percent}%` })),
      ui.facts([['Done', `${Math.round(percent)} %`], ['Probes', `${count(sent)} of ${count(total)}`], ['Packets/s', count(Math.round(over ? j.plan.rate : pps))], ['Addresses', count(all.length)], ['Open ports', count(all.flatMap(open).length)], ['Time', lasted(j.started, j.finished ?? now)]]));
    events.firstChild.textContent = `Events (${count(lines.length)})`;
    log.replaceChildren(ui.code(lines.slice(-200).join('\n')));
    nothing.textContent = over ? 'Nothing answered.' : 'Nothing yet.';
    nothing.hidden = all.length > 0;
    found.hidden = !all.length;
    if (!fresh || !all.length) return;
    fresh = false;
    drawTable();
    map.replaceChildren(...addressMap(all));
    await portChart(chart, perPort(all));
  };
  // Many events come at once; the page is drawn a few times a second.
  const soon = () => { due ??= setTimeout(draw, 200); };
  const pull = async () => {
    j = await ask('jobs.get', { job: id });
    for (let offset = 0; offset !== null;) {
      const page = await ask('jobs.results', { job: id, offset, limit: 10_000 });
      page.records.forEach(add);
      offset = page.next;
    }
    fresh = true;
    // Drawn only here, not with every event: a button replaced under a click would lose it.
    buttons.replaceChildren(
      j.finished ? ui.button('Delete', act('jobs.delete', () => { location.hash = '#/jobs'; }), 'danger') : ui.button('Cancel', act('jobs.cancel', pull), 'danger'),
      ...(j.resumable ? [ui.button('Resume', act('scan.resume', (next) => { location.hash = `#/jobs/${next.id}`; }), 'brand')] : []), ...j.artifacts.map(file));
    await draw();
  };

  await pull();
  buttons.className = 'ms-auto flex flex-wrap gap-2';
  line.className = 'flex min-w-0 flex-wrap items-center gap-2 text-sm';
  nothing.className = 'mt-3 text-sm';
  main.append(ui.card(j.label || `Job ${id}`, notice, h('div', { className: 'mb-3 flex flex-wrap items-center gap-2' }, line, buttons), head, nothing), opened, found, events);
  await ask('jobs.stream', { job: id }, { onEvent: (e) => {
    now = e.time;
    lines.push(`${new Date(e.time).toISOString().slice(11, 19)} ${e.type} ${JSON.stringify(e.data)}`);
    // An ended job tells its story again; only a running one changes with it.
    if (e.type === 'record') { add(e.data); fresh = true; }
    if (j.finished === null && e.type === 'progress') j.progress = e.data;
    if (j.state === 'queued' && e.data.state === 'running') Object.assign(j, { state: 'running', started: e.time });
    soon();
  } });
  await pull();
}

const menu = { scan: 'New scan', jobs: 'Jobs', ide: 'Editor', operations: 'Operations', options: 'Options', status: 'Status' };

async function route() {
  state.leave.abort();
  state.leave = new AbortController();
  const [path, query] = (location.hash || '#/scan').split(/\?(.*)/s);
  const [, page = 'scan', id] = path.split('/');
  main.replaceChildren();
  document.title = `${menu[page] ?? 'Not found'} - masscand`;
  document.getElementById('menu').replaceChildren(...Object.entries(menu).map(([key, label]) => h('li', {}, h('a', {
    href: `#/${key}`, className: `flex min-h-11 items-center rounded-base px-3 lg:min-h-8 ${key === page ? 'bg-neutral-tertiary font-semibold text-heading' : 'text-body hover:bg-neutral-tertiary'}`, ...(key === page ? { ariaCurrent: 'page' } : {}),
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
