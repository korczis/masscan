// The jobs and what they found, as one tree: a network, the scans of it, their addresses, the ports of
// an address and what they said. The first page shows the upper levels, the page of a job the lower ones.
// A scan is one look at a network, so the figures of a network are those of its last complete scan and
// never a sum. A pale mark says that no answer was recorded, never that a port is closed.

import { COLUMNS, PAGE, active, block, byAddress, clock, complete, findings, largest, lines, natural, network, networks, open, pageOf, perPort, planned, said, short, spans, to, when } from '/tree.js';
import { records } from '/found.js';

/**
 * The first cell of a row of a tree. With `toggle` the row has others under it, and the button `about`
 * names opens them in place; what follows is the name of the row, a link where it has a page.
 */
function branch(h, ui, head, depth, toggle, about, ...name) {
  const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  for (const [key, value] of [['viewBox', '0 0 24 24'], ['fill', 'none'], ['aria-hidden', 'true']]) arrow.setAttribute(key, value);
  for (const [key, value] of [['d', 'm9 5 7 7-7 7'], ['stroke', 'currentColor'], ['stroke-width', '2.5'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']]) path.setAttribute(key, value);
  arrow.append(path);
  return ui.cell(head, h('div', { className: `branch depth-${depth}` },
    toggle ? h('button', { type: 'button', className: 'toggle', onclick: toggle, ariaLabel: about }, arrow) : h('span', { className: 'leaf' }), ...name, h('span', { className: 'more' })));
}

/** Draws the rows of a tree; which are open, and how many are under each, is said on the rows that stay. */
function plant(ui, body, rows) {
  ui.keep(body, rows, (r) => r.key, (r) => r.sign, (r) => r.lead(), (r) => r.cells());
  for (const r of rows) {
    const { tr } = body.rowsByKey.get(r.key);
    tr.dataset.kind = r.kind;
    tr.querySelector('.more').textContent = r.more ?? '';
    const button = tr.querySelector('.toggle');
    if (button) button.ariaExpanded = String(Boolean(r.open));
  }
}

/**
 * Where in the network the answers come from: a square for every address of the plan, a block of 256
 * at a time. A plan of more than four blocks has no such map; the table has a row for each block.
 */
function addressMap(h, ranges) {
  const wanted = spans(ranges);
  const blocks = new Set();
  for (const [first, last] of wanted) for (let b = Math.floor(first / 256); b <= Math.floor(last / 256) && blocks.size < 5; b += 1) blocks.add(b);
  if (!blocks.size || blocks.size > 4) return null;
  const drawn = [...blocks].map((block) => {
    const name = [block >>> 16, (block >>> 8) & 255, block & 255].join('.');
    const cells = Array.from({ length: 256 }, (_, i) => h('span', wanted.some(([a, b]) => block * 256 + i >= a && block * 256 + i <= b) ? { className: 'planned' } : {}));
    const grid = h('div', { className: 'addresses', role: 'img' }, cells);
    return { name, cells, grid, planned: cells.filter((c) => c.className).length, caption: h('figcaption', { className: 'mb-1 text-xs text-body' }) };
  });
  const draw = (hosts) => {
    for (const { name, cells, grid, planned: all, caption } of drawn) {
      const found = hosts.filter((x) => x.ip.startsWith(`${name}.`));
      for (const host of found) {
        const cell = cells[Number(host.ip.slice(name.length + 1))];
        cell.className = open(host).length ? 'found' : 'silent';
        cell.title = `${host.ip}: ${open(host).length} open`;
      }
      caption.textContent = `${name}.0/24: ${found.length} of ${all} answered`;
      grid.ariaLabel = caption.textContent;
    }
  };
  return { el: h('div', { className: 'grid gap-2 p-3' }, drawn.map((d) => h('figure', {}, d.caption, d.grid))), draw };
}

/** New addresses over time, from the times of the records; ECharts is fetched when there is enough to draw. */
async function overTime(box, caption, hosts, count) {
  const times = hosts.map((x) => x.first);
  const [from, to] = [-largest(times.map((t) => -t)), largest(times)];
  if (times.length < 20 || to - from < 10) return false;
  const every = [1, 2, 5, 10, 30, 60, 300, 900, 3600].find((s) => (to - from) / s < 60) ?? Math.ceil((to - from) / 60);
  const bars = new Array(Math.floor((to - from) / every) + 1).fill(0);
  for (const t of times) bars[Math.floor((t - from) / every)] += 1;
  caption.textContent = `New addresses every ${every} s, from ${clock(from)} to ${clock(to)}; at most ${count(Math.max(...bars))}`;
  const { ecInit } = await import('/echarts.js');
  box.chart ??= ecInit(box);
  box.chart.setOption({
    animation: false, aria: { enabled: true, label: { description: caption.textContent } }, color: ['currentColor'],
    grid: { left: 0, right: 0, top: 4, bottom: 0 }, tooltip: { trigger: 'axis', confine: true, formatter: ([{ dataIndex: i, value }]) => `${clock(from + i * every)}: ${value}` },
    xAxis: { type: 'category', show: false }, yAxis: { type: 'value', show: false },
    series: [{ type: 'bar', name: 'new addresses', data: bars, barCategoryGap: '12%' }],
  });
  return true;
}

/** A choice of names, each with its number and a bar: more than one means any of them. */
function facets(h, count, chosen, onchange) {
  const rows = new Map();
  let all = false;
  const el = h('div', { className: 'ui-facets' });
  const more = h('button', { type: 'button', className: 'more', onclick: () => { all = true; draw(last); } });
  let last = [];
  const draw = (entries) => {
    last = entries;
    const most = Math.max(1, ...entries.map(([, n]) => n));
    const shown = entries.filter(([name], i) => all || i < COLUMNS || chosen.has(name));
    for (const [name, n] of shown) {
      if (!rows.has(name)) {
        const [value, bar] = [h('span', { className: 'n' }), h('span', { className: 'bar' })];
        rows.set(name, { value, bar, el: h('button', { type: 'button', onclick: () => { if (!chosen.delete(name)) chosen.add(name); draw(last); onchange(); } }, h('span', {}, name), bar, ' ', value, h('span', { className: 'sr-only' }, ' addresses')) });
      }
      const row = rows.get(name);
      row.value.textContent = count(n);
      row.bar.style.setProperty('--much', `${(n / most) * 100}%`);
      row.el.ariaPressed = String(chosen.has(name));
    }
    more.textContent = `Show all ${count(entries.length)}`;
    more.hidden = shown.length === entries.length;
    // Only what changed its place is moved, so a button stays under the pointer.
    [...shown.map(([name]) => rows.get(name).el), more].forEach((button, i) => { if (el.children[i] !== button) el.insertBefore(button, el.children[i] ?? null); });
    // One that others have overtaken is no longer among the first.
    while (el.children.length > shown.length + 1) el.lastChild.remove();
  };
  return { el, draw };
}

/** Every job, by the network it scanned: the scans of one, and the addresses the newest of them found. */
export async function jobs({ h, ui, ask, state, main, count, kinds, lasted, ago }, query) {
  const every = new Map();
  const found = new Map();
  const tried = new Set();
  const places = [];
  const known = query.has('open');
  const opened = new Set(query.getAll('open'));
  const head = ['Network, scan, address', 'State', 'Addresses', 'Open', 'Ports', 'Took', 'Asked by', 'When'];
  const body = h('tbody', { role: 'rowgroup' });
  const said_ = h('span', { role: 'status', className: 'text-xs text-body' });
  const search = h('input', { type: 'search', ariaLabel: 'Search', placeholder: 'Network, port, label', value: query.get('q') ?? '', className: 'ui-input w-full sm:w-56', oninput: () => draw() });
  let wanted = '';
  const segments = ui.segments('States', (state) => { wanted = state; draw(); });
  let next = null;
  const more = ui.small('Older', async () => { const page = await ask('jobs.list', { after: next, limit: 500 }); take(page.jobs); ({ next } = page); await look(); });
  const foot = h('div', { className: 'ui-foot' }, more);
  const none = h('p', { className: 'p-3 text-sm' }, 'No job yet. ', ui.link('#/scan', 'Plan a scan'), '.');
  const table = ui.framed('Jobs', head, body);
  table.firstChild.className = 'tree jobs';
  for (const i of [2, 3, 5, 7]) table.querySelectorAll('th')[i].className = 'n';
  const take = (some) => { for (const j of some) every.set(j.id, j); };

  const toggle = (key) => () => {
    if (!opened.delete(key)) opened.add(key);
    query.delete('open');
    for (const name of opened.size ? opened : ['none']) query.append('open', name);
    history.replaceState(null, '', `#/jobs?${query}`);
    look();
  };
  /** A job that is gone leaves the tree; one that did not answer is asked again. Neither ends the watch. */
  const lost = (j, { code }) => { if (code === 'not_found') every.delete(j.id); else tried.delete(j.id); };
  /** The records of a job that has ended, once. More than one page of them are left to the page of the job. */
  const read = async (j) => {
    if (active(j) || tried.has(j.id) || !j.records) return;
    tried.add(j.id);
    try {
      const { hosts, whole } = await records(ask, j, 1);
      if (whole) found.set(j.id, hosts);
    } catch (error) { lost(j, error); }
  };
  const cell = (i, content, className = '') => { const td = ui.cell(head[i], content); td.className = className; return td; };
  const chip = (name) => h('a', { href: to('ports', name) }, short(name));
  /** The ports most addresses have open, and where the rest of them are. */
  const chips = (hosts, href, all = perPort(hosts)) => h('span', { className: 'chips' }, all.slice(0, 6).map(([name, n]) => h('span', { title: `${name} is open on ${n}` }, chip(name), ' ', h('b', {}, String(n)))),
    all.length > 6 ? h('span', {}, h('a', { href, ariaLabel: `${all.length - 6} more ports` }, `+${all.length - 6}`)) : '');
  /** What the reason only repeats is not said twice. */
  const stateOf = (j) => h('span', { className: 'flex items-center gap-2' }, ui.badge(j.state, kinds[j.state]), active(j) ? h('span', { className: 'ui-bar w-16 rounded-full' }, h('span', { style: `width: ${j.progress.percent}%` })) : j.reason && j.reason !== j.state ? h('span', { className: 'max-w-48 truncate text-xs', title: j.reason }, j.reason) : '', active(j) ? `${Math.round(j.progress.percent)} %` : '');
  const figures = (hosts) => [cell(2, count(hosts.length), 'n'), cell(3, count(hosts.flatMap(open).length), 'n')];
  const scans = () => {
    const text = search.value.trim().toLowerCase();
    const hits = [...every.values()].sort((a, b) => b.created - a.created).filter((j) => JSON.stringify([j.id, j.plan.ranges, j.plan.ports, j.label, j.state, j.reason, j.caller]).toLowerCase().includes(text));
    segments.draw(Object.entries(Object.groupBy(hits, (j) => j.state)).map(([name, some]) => [name, some.length]), hits.length, wanted);
    return { hits: hits.filter((j) => !wanted || j.state === wanted), narrowed: Boolean(text || wanted) };
  };

  const draw = () => {
    const { hits, narrowed } = scans();
    const groups = Map.groupBy(hits, network);
    const all = networks(every.values());
    // A network keeps its place while the page is open; a new one comes first.
    for (const name of [...all.keys()].reverse()) if (!places.includes(name)) places.unshift(name);
    const rows = places.filter((name) => groups.has(name)).flatMap((name) => {
      const some = groups.get(name);
      const whole = all.get(name);
      const last = whole.find(complete);
      const hosts = last && found.get(last.id);
      const isOpen = narrowed || opened.has(name);
      const top = {
        key: name, kind: 'network', open: isOpen, more: `${narrowed ? `${some.length} of ` : ''}${whole.length}${next ? '+' : ''} ${whole.length === 1 ? 'scan' : 'scans'}`,
        sign: JSON.stringify([whole[0].state, whole[0].progress, last?.id, Boolean(hosts), ago(whole[0].created)]),
        lead: () => branch(h, ui, head[0], 0, toggle(name), `Scans of ${name}`, h('a', { href: to('networks', name) }, name)),
        cells: () => [cell(1, stateOf(whole[0])), ...(hosts ? figures(hosts) : [cell(2, '', 'n'), cell(3, '', 'n')]), cell(4, hosts ? chips(hosts, to('networks', name)) : last ? '' : 'no complete scan yet'), cell(5, ''), cell(6, ''), cell(7, last && last !== whole[0] ? `found ${ago(last.created)} ago` : ago(whole[0].created), 'n')],
      };
      return [top, ...(isOpen ? some.flatMap((j) => scan(j)) : [])];
    });
    plant(ui, body, rows);
    none.hidden = every.size > 0;
    table.hidden = !every.size;
    foot.hidden = next === null;
    said_.textContent = `${count(groups.size)} ${groups.size === 1 ? 'network' : 'networks'}, ${count(hits.length)} of ${count(every.size)}${next ? '+' : ''} scans`;
  };
  const scan = (j) => {
    const hosts = found.get(j.id);
    const isOpen = opened.has(j.id) && Boolean(hosts);
    const at = when(j.created);
    const href = to('jobs', j.id);
    const row = {
      key: j.id, kind: 'scan', open: isOpen, sign: JSON.stringify([j, Boolean(hosts), ago(j.created)]),
      lead: () => branch(h, ui, head[0], 1, active(j) || !j.records ? null : toggle(j.id), `Addresses of the scan of ${at}`, h('a', { href }, at), h('span', { className: 'truncate' }, j.label ?? '')),
      cells: () => [cell(1, stateOf(j)), ...(hosts ? figures(hosts) : [cell(2, '', 'n'), cell(3, '', 'n')]),
        // What was asked is said as that; a port stands alone here only when it is open.
        cell(4, hosts ? chips(hosts, href) : `${j.records ? `${count(j.records)} records, ` : ''}asked ${j.plan.ports.replaceAll(',', ', ')}`, 'cut'), cell(5, lasted(j.started, j.finished), 'n'), cell(6, j.caller), cell(7, ago(j.created), 'n')],
    };
    if (!isOpen) return [row];
    const under = (key, lead, cells) => ({ key: `${j.id} ${key}`, kind: 'address', sign: '', lead, cells });
    return [row, ...hosts.slice(0, 10).map((x) => under(x.ip, () => branch(h, ui, head[0], 2, null, '', h('a', { href: to('addresses', x.ip) }, x.ip)),
      () => [cell(1, ''), cell(2, ''), cell(3, count(open(x).length), 'n'), cell(4, h('span', { className: 'chips' }, open(x).sort((a, b) => natural(a.name, b.name)).map((p) => h('span', {}, chip(p.name))), h('span', { className: 'says' }, said(x)[0] ?? ''))), cell(5, ''), cell(6, ''), cell(7, clock(x.first), 'n')])),
    ...(hosts.length > 10 ? [under('all', () => branch(h, ui, head[0], 2, null, '', h('a', { href }, `All ${count(hosts.length)} addresses`)), () => head.slice(1).map((_, i) => cell(i + 1, '')))] : [])];
  };

  const { signal } = state.leave;
  /** Draws, then fetches what the open rows need, one job after another, and draws that. */
  const look = async () => {
    draw();
    const newest = [...networks([...every.values()].filter(complete)).values()].map(([j]) => j);
    const beside = [...networks(every.values())].filter(([name]) => opened.has(name)).flatMap(([, jobs]) => jobs.slice(0, 5));
    for (const j of new Set([...newest.slice(0, 20), ...beside.slice(0, 20), ...[...opened].map((id) => every.get(id)).filter(Boolean)])) await read(j);
    draw();
  };
  const poll = async () => {
    const page = await ask('jobs.list', { limit: every.size ? 20 : 500 }, { signal });
    if (!every.size) ({ next } = page);
    take(page.jobs);
    // The oldest of a long queue runs first, and is not among the newest.
    const listed = new Set(page.jobs.map((j) => j.id));
    for (const j of [...every.values()].filter((x) => active(x) && !listed.has(x.id)).sort((a, b) => a.created - b.created).slice(0, 20)) {
      try { take([await ask('jobs.get', { job: j.id }, { signal })]); } catch (error) { lost(j, error); }
    }
  };
  await poll();
  if (!known) {
    // What is open at first: the networks while they are few, and the newest scan that found something.
    const names = [...new Set([...every.values()].map(network))];
    const last = [...every.values()].find((j) => complete(j) && j.records) ?? [...every.values()].find((j) => !active(j) && j.records);
    for (const name of names.length > 3 ? names.slice(0, 1) : names) opened.add(name);
    if (last) opened.add(network(last)).add(last.id);
  }
  main.append(ui.panel('Jobs', [said_, h('div', { className: 'flex flex-wrap items-center gap-2 max-sm:w-full sm:ms-auto' }, search)], segments.el, table, none, foot));
  await look();
  const again = () => setTimeout(async () => {
    if (signal.aborted) return;
    await poll().catch(() => {});
    if (!signal.aborted) { await look(); again(); }
  }, [...every.values()].some(active) ? 1000 : 5000);
  again();
}

export async function job({ h, ui, ask, attempt, state, main, count, kinds, time, lasted, tool, examples, same, recent }, id, query) {
  const keep = (changes) => {
    for (const [key, value] of Object.entries(changes)) if (value) query.set(key, value); else query.delete(key);
    history.replaceState(null, '', `#/jobs/${id}${query.size ? `?${query}` : ''}`);
  };
  const { hosts, add } = findings();
  const chosen = new Set(query.get('port')?.split(',') ?? []);
  const log_ = [];
  let events = 0;
  let j = await ask('jobs.get', { job: id });
  let now = 0;
  let due;
  let fresh = true;
  let first = 0;
  let counts = new Map();
  const running = () => j.finished === null;
  const fixed = planned(j.plan.ports);
  const columns = new Set(fixed ?? []);

  // The strip: what it is, how far it is, and what can be done with it.
  const notice = h('div', { ariaLive: 'polite' });
  const badge = h('span', { id: 'state', role: 'status' });
  // What was opened or closed by hand, and what was open when it first came; nothing closes by itself.
  const opened = new Map((query.get('ip')?.split(',') ?? []).map((ip) => [ip, true]));
  let seek = query.get('ip')?.split(',')[0];
  const said_ = h('span', { className: 'text-sm' });
  const figures = h('dl', { className: 'ui-figures' });
  const bar = h('div', { className: 'ui-bar', role: 'progressbar', ariaLabel: 'Probes sent' }, h('div'));
  const buttons = h('div', { className: 'ms-auto flex flex-wrap gap-2' });
  const title = [when(j.created), j.label].filter(Boolean).join(', ');
  document.title = `${title}, ${network(j)} - masscand`;

  // The table: a row stays the same element while the scan goes on, so a selection and a click hold.
  const wanted = h('input', { type: 'search', ariaLabel: 'Filter the addresses', placeholder: 'Address, port or text', value: query.get('q') ?? '', className: 'ui-input w-full sm:w-56', oninput: () => { first = 0; keep({ q: wanted.value.trim() }); drawTable(); } });
  const shown = h('span', { role: 'status', className: 'text-xs text-body' });
  const nothing = h('p', { className: 'p-3 text-sm' });
  const head = h('tr', { role: 'row' });
  const body = h('tbody', { role: 'rowgroup' });
  const table = h('div', { className: 'ui-table', role: 'region', ariaLabel: 'Addresses' }, h('table', { role: 'table', className: 'matrix tree' },
    h('caption', { className: 'sr-only' }, 'Addresses and the ports that answered; a blank is a port no answer was recorded from'), h('thead', { role: 'rowgroup' }, head), body));
  const step = (label, by) => ui.small(label, () => { first += by; drawTable(); });
  const [back, on] = [step('Previous', -PAGE), step('Next', PAGE)];
  const pager = h('div', { className: 'ui-foot' }, h('span', { className: 'me-auto text-xs' }), back, on);

  const orders = { address: byAddress, open: (a, b) => open(b).length - open(a).length || orders.address(a, b), seen: (a, b) => a.first - b.first || a.at - b.at };
  // While answers arrive the last one stands last, so no row moves away from under the pointer.
  const order = () => (query.get('sort') in orders ? query.get('sort') : running() ? 'seen' : 'address');
  const sorted = (key, label, className = '') => {
    const by = order();
    return h('th', { scope: 'col', role: 'columnheader', className, ariaSort: by === key ? (key === 'open' ? 'descending' : 'ascending') : 'none' },
      h('button', { type: 'button', onclick: () => { keep({ sort: key }); drawTable(); head.querySelector('[aria-sort$=ending] button').focus(); } }, label));
  };
  const hits = () => {
    const text = wanted.value.trim().toLowerCase();
    return [...hosts.values()].filter((x) => (!chosen.size || open(x).some((p) => chosen.has(p.name)))
      && (!text || [x.ip, ...x.ports.keys(), ...said(x)].join(' ').toLowerCase().includes(text))).sort(orders[order()]);
  };
  const copies = [ui.copy('Copy addresses', () => hits().map((x) => x.ip).join('\n')), ui.copy('Copy ip:port', () => hits().flatMap((x) => open(x).map((p) => `${x.ip.includes(':') ? `[${x.ip}]` : x.ip}:${p.name.split('/')[1]}`)).join('\n'))];

  const cell = (label, props, ...children) => { const td = h('td', { role: 'cell', ...props }, ...children); td.dataset.label = label; return td; };
  const turn = (key) => () => {
    opened.set(key, !opened.get(key));
    keep({ ip: [...opened].filter(([name, is]) => is && hosts.has(name)).map(([name]) => name).join(',') });
    drawTable();
  };
  /** An address, and when it is open each of its ports with all that was recorded of it. */
  const address = (x, depth, names, other, says, plan) => {
    const isOpen = Boolean(opened.get(x.ip));
    const row = {
      key: x.ip, kind: 'address', open: isOpen, sign: `${x.version} ${plan}`, lead: () => branch(h, ui, '', depth, turn(x.ip), `Ports of ${x.ip}`, h('a', { href: to('addresses', x.ip) }, x.ip)),
      cells: () => [
        ...names.map((name) => { const p = x.ports.get(name); return cell(short(name), p ? { className: `port ${p.status}${p.says.size ? ' says' : ''}`, title: `${name} ${p.status}` } : { className: `port ${fixed ? 'planned' : 'none'}` }, p ? h('span', {}, p.status) : ''); }),
        ...(other ? [cell('Other ports', { className: 'text' }, [...x.ports.keys()].filter((name) => !columns.has(name)).map(short).join('  '))] : []),
        cell('Open', { className: 'n' }, String(open(x).length)),
        ...(says ? [cell('Says', { className: 'cut' }, said(x).join('; '))] : []),
        cell('First seen', { className: 'n' }, clock(x.first)),
      ],
    };
    if (!isOpen) return [row];
    const wide = head.children.length - 1;
    return [row, ...[...x.ports.values()].sort((a, b) => natural(a.name, b.name)).map((p) => ({
      key: `${x.ip} ${p.name}`, kind: 'port', sign: `${x.version} ${wide}`, lead: () => branch(h, ui, '', depth + 1, null, '', h('a', { href: to('ports', p.name) }, p.name)),
      cells: () => [cell('', { colSpan: wide, className: 'detail' }, h('span', { className: `state ${p.status}` }, p.status), h('span', {}, p.reason ? `${p.reason}, TTL ${p.ttl}, ` : '', clock(p.seen)), ...[...p.says].map((text) => h('q', {}, text)))],
    })), { key: `${x.ip} plan`, kind: 'port', sign: String(wide), lead: () => branch(h, ui, '', depth + 1, null, ''), cells: () => [cell('', { colSpan: wide, className: 'detail' }, h('a', { href: `#/scan?${new URLSearchParams({ range: x.ip, ports: j.plan.ports, rate: j.plan.rate })}` }, 'Plan a scan of this address'))] }];
  };
  /** A block of 256 addresses: under each port the number of its addresses that have it open. */
  const group = (name, some, names, other, says) => {
    const n = new Map(perPort(some));
    return {
      key: name, kind: 'block', open: opened.get(name), more: `${count(some.length)} ${some.length === 1 ? 'address' : 'addresses'}`, lead: () => branch(h, ui, '', 0, turn(name), `Addresses in ${name}`, h('span', { className: 'font-mono font-semibold text-heading' }, name)),
      sign: JSON.stringify([[...n], some.length, names, other, says]),
      cells: () => [...names.map((port) => cell(short(port), { className: `port sum ${n.get(port) ? '' : 'none'}`, title: `${port} is open on ${n.get(port) ?? 0} of ${some.length}`, style: `--much: ${((n.get(port) ?? 0) / some.length) * 100}%` }, h('b', {}, n.get(port) ? count(n.get(port)) : ''))),
        ...(other ? [cell('Other ports', { className: 'text' })] : []), cell('Open', { className: 'n' }, count(some.flatMap(open).length)), ...(says ? [cell('Says', { className: 'cut' })] : []), cell('First seen', { className: 'n' }, clock(-largest(some.map((x) => -x.first))))],
    };
  };
  const drawTable = () => {
    const found = hits();
    const names = [...columns].sort(natural);
    const says = found.some((x) => said(x).length);
    const other = [...counts.keys()].some((name) => !columns.has(name));
    const plan = [...names, says, other, order()].join();
    if (head.dataset.plan !== plan) {
      head.dataset.plan = plan;
      // What the names of the ports take in pixels, in a wide font; what has no room beside the others stands upright.
      const need = names.length * (8 * largest(names.map((name) => short(name).length)) + 8);
      head.className = need > 340 ? 'many crowded' : need > 200 ? 'many' : '';
      const plain = (label, className) => h('th', { scope: 'col', role: 'columnheader', className }, label);
      head.replaceChildren(sorted('address', 'Address', 'lead'), ...names.map((name) => plain(short(name), 'port')), ...(other ? [plain('Other ports', 'other')] : []), sorted('open', 'Open', 'n'), ...(says ? [plain('Says', 'cut')] : []), sorted('seen', 'First seen', 'n seen'));
    }
    // One block says no more than the title; more of them are a level of their own.
    const blocks = Map.groupBy(found, (x) => block(x.ip));
    const grouped = new Set([...hosts.keys()].map(block)).size > 1;
    for (const name of blocks.keys()) if (!opened.has(name)) opened.set(name, found.length <= PAGE || name === (seek && block(seek)));
    const narrowed = Boolean(wanted.value.trim());
    const all = grouped ? lines([...blocks].sort((a, b) => natural(a[0], b[0])), (name) => narrowed || opened.get(name)) : found.map((x) => ({ x }));
    if (seek) first = all.findIndex((l) => l.x?.ip === seek);
    seek = undefined;
    const shownNow = pageOf(all, first);
    ({ first } = shownNow);
    const { page } = shownNow;
    // A page that starts inside a block says which one.
    if (grouped && page[0]?.x) page.unshift({ name: block(page[0].x.ip), some: blocks.get(block(page[0].x.ip)) });
    plant(ui, body, page.flatMap(({ x, name, some }) => (x ? address(x, grouped ? 1 : 0, names, other, says, plan) : [group(name, some, names, other, says)])));
    shown.textContent = `${count(found.length)} of ${count(hosts.size)} addresses`;
    for (const button of copies) button.disabled = !found.length;
    pager.hidden = all.length <= PAGE;
    pager.firstChild.textContent = `${count(first + 1)} to ${count(Math.min(first + PAGE, all.length))} of ${count(all.length)} rows`;
    back.disabled = first === 0;
    on.disabled = first + PAGE >= all.length;
  };

  const ports = facets(h, count, chosen, () => { first = 0; keep({ port: [...chosen].join(',') }); drawTable(); });
  const map = addressMap(h, j.plan.ranges);
  const chart = h('div', { className: 'h-14 text-fg-brand', role: 'img', ariaLabel: 'New addresses over time' });
  const caption = h('p', { className: 'mt-1 text-xs' });
  const timed = ui.panel('Answers over time', [], h('div', { className: 'p-3' }, chart, caption));
  timed.hidden = true;
  const where = map ? ui.panel('Where they are', [], map.el) : '';
  const about = ui.panel('Plan', [], ui.rows([['Ranges', j.plan.ranges.join(', ')], ['Ports', j.plan.ports], ['Rate set', `${count(j.plan.rate)} packets/s`], ['Asked by', j.caller], ['Created', time(j.created)], ['Job', id]]));

  const log = h('div', { className: 'p-3' });
  const files = h('div', { className: 'grid gap-3 p-3' });
  const results = h('div', { className: 'grid items-start gap-x-2 xl:grid-cols-[minmax(0,1fr)_20rem]' },
    ui.panel('Addresses', [shown, h('div', { className: 'flex flex-wrap items-center gap-2 max-sm:w-full sm:ms-auto' }, wanted, copies)], nothing, table, pager),
    h('div', { className: 'min-w-0' }, ui.panel('Open ports', [], ports.el), where, timed, about));
  const call = h('div', { className: 'p-3' });
  const framed = (el) => h('section', { className: 'ui-card' }, el);
  const views = ui.tabs('What to see of this job', [['results', 'Results', results], ['events', 'Events', framed(log)], ['files', 'Files', framed(files)], ['call', 'Same call', framed(call)]], query.get('view'), (view) => {
    keep({ view: view === 'results' ? null : view });
    if (view === 'events') drawLog();
  });
  const drawLog = () => log.replaceChildren(ui.code(log_.join('\n') || 'No events.'));

  const drawStrip = () => {
    const { sent, total, percent, pps, phase } = j.progress;
    const word = `${j.state}${j.partial ? ' (partial)' : ''}`;
    if (badge.textContent !== word) badge.replaceChildren(ui.badge(word, kinds[j.state]));
    said_.textContent = j.reason ?? (running() ? { listening: 'All sent, listening for late answers' }[phase] ?? '' : '');
    bar.hidden = !running();
    bar.ariaValueNow = percent;
    bar.firstChild.style.width = `${percent}%`;
    ui.pairs(figures, [
      ['Probes', `${count(sent)} of ${count(total)}`], running() ? ['Packets/s', `${count(Math.round(pps))} of ${count(j.plan.rate)}`] : ['Rate set', `${count(j.plan.rate)}/s`],
      ['Addresses', count(hosts.size)], ['Open ports', count([...counts.values()].reduce((a, b) => a + b, 0))], ['Time', lasted(j.started, j.finished ?? now)]]);
    views.tabs.events.textContent = `Events (${count(events)})`;
  };
  const draw = async () => {
    due = undefined;
    const all = [...hosts.values()];
    if (fresh) {
      counts = new Map([...(fixed ?? []).map((name) => [name, 0]), ...perPort(all)]);
      // Once it has a column a port keeps it; the first ones are those that answered most.
      const most = [...counts].sort((a, b) => b[1] - a[1] || natural(a[0], b[0]));
      for (const [name] of most) if (columns.size < COLUMNS) columns.add(name);
      for (const { ports: more } of all) for (const name of more.keys()) if (!counts.has(name)) counts.set(name, 0);
      ports.draw(running() ? [...counts].sort((a, b) => natural(a[0], b[0])) : [...counts].sort((a, b) => b[1] - a[1] || natural(a[0], b[0])));
    }
    drawStrip();
    if (views.chosen() === 'events') drawLog();
    nothing.hidden = all.length > 0;
    nothing.textContent = running() ? 'No answer yet.' : !j.plan.transmits ? 'A rehearsal: nothing was sent, so nothing could answer.' : `${count(j.progress.sent)} probes sent, no answer recorded.`;
    table.hidden = !all.length;
    if (!fresh) return;
    fresh = false;
    drawTable();
    map?.draw(all);
    timed.hidden = !await overTime(chart, caption, all, count);
  };
  // Many events come at once; the page is drawn a few times a second, a large one once.
  const soon = () => { due ??= setTimeout(draw, hosts.size > 500 ? 1000 : 200); };

  const act = (what, then) => () => attempt(notice, async () => then(await ask(what, { job: id })));
  const file = h('div');
  const pull = async () => {
    j = await ask('jobs.get', { job: id });
    for (let offset = 0; offset !== null;) {
      const page = await ask('jobs.results', { job: id, offset, limit: 10_000 });
      page.records.forEach(add);
      offset = page.next;
    }
    fresh = true;
    const go = (next) => { location.hash = `#/jobs/${next.id}`; };
    const again = h('a', { href: `#/scan?${new URLSearchParams({ range: j.plan.ranges.join('\n'), ports: j.plan.ports, rate: j.plan.rate, like: id })}`, className: ui.brand }, 'Plan it again');
    // Drawn only here, not with every event. Where Cancel was, nothing that destroys may follow.
    buttons.replaceChildren(...(running() ? [ui.button('Cancel', act('jobs.cancel', pull), 'danger')]
      : [ui.twice('Delete', 'Delete for good?', act('jobs.delete', () => { location.hash = '#/jobs'; })), ...(j.resumable ? [ui.button('Resume', act('scan.resume', go))] : []), again]));
    views.tabs.files.textContent = `Files (${j.artifacts.length})`;
    files.replaceChildren(h('div', { className: 'flex flex-wrap items-center gap-2 text-sm' }, j.artifacts.length ? j.artifacts.map((name) => ui.button(name, () => attempt(notice, async () => file.replaceChildren(ui.code((await ask('jobs.artifact', { job: id, name })).content))))) : 'This job kept no files.'), file);
    await draw();
  };

  call.append(ui.variants(same, examples(tool('jobs.results'), { job: id }, location.origin, state.surfaces)));
  main.append(h('section', { className: 'ui-card' }, h('div', { className: 'flex flex-wrap items-center gap-x-3 gap-y-1 px-3 pt-2' }, ui.trail([['#/jobs', 'Jobs'], [to('networks', network(j)), network(j)]]), badge, h('h2', { className: 'min-w-0 truncate font-mono text-base font-semibold text-heading', title }, title), said_, buttons),
    h('div', { className: 'px-3' }, notice), h('div', { className: 'flex flex-wrap-reverse items-center gap-x-6 px-3' }, views.list, figures), bar), views.el);
  await pull();
  await ask('jobs.stream', { job: id }, { onEvent: (e) => {
    now = e.time;
    events += 1;
    log_.push(`${new Date(e.time).toISOString().slice(11, 19)} ${e.type} ${JSON.stringify(e.data)}`);
    if (log_.length > 200) log_.shift();
    // An ended job tells its story again; only a running one changes with it.
    if (e.type === 'record') { add(e.data); fresh = true; }
    if (running() && e.type === 'progress') j.progress = e.data;
    if (j.state === 'queued' && e.data.state === 'running') Object.assign(j, { state: 'running', started: e.time });
    soon();
  } });
  await pull();
  await recent();
}
