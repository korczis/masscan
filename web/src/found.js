// The pages of what scans found: a network, an address, a port. Each has an address of its own, and
// every mention of one leads to it. A pale mark says that no answer was recorded, never that a port is
// closed.
import { active, alike, asks, block, byAddress, changes, clock, complete, covers, findings, largest, mayAsk, natural, network, networks, open, perPort, said, short, to, when } from '/tree.js';

/** Scans of one thing that are read and shown side by side; older ones are named and lead to their page. */
const SCANS = 8;
/** Networks a port is looked for in, those scanned last. */
const NETWORKS = 20;
const read = new Map();

/**
 * The addresses a job that has ended found, in order, and whether these are all: at most `pages` of
 * 10,000 records are read. What a job kept does not change, so it is asked for once.
 */
export async function records(ask, j, pages = 10) {
  const had = read.get(j.id);
  if (had && (had.whole || had.pages >= pages)) return had;
  const { hosts, add } = findings();
  let offset = j.records ? 0 : null;
  for (let i = 0; i < pages && offset !== null; i += 1) {
    const page = await ask('jobs.results', { job: j.id, offset, limit: 10_000 });
    page.records.forEach(add);
    offset = page.next;
  }
  const all = { hosts: [...hosts.values()].sort(byAddress), whole: offset === null, pages, ports: j.plan.ports };
  read.set(j.id, all);
  return all;
}

/** The scans that sent something and ended, newest first. */
const ended = async (ask) => (await ask('jobs.list', { limit: 500 })).jobs.filter((j) => !active(j) && j.plan.transmits).sort((a, b) => b.created - a.created);

/** The strip above a page: where one is, its figures, and what can be done with it. */
function strip({ h, ui }, name, trail, figures, ...tools) {
  document.title = `${name} - masscand`;
  return h('section', { className: 'ui-card' }, h('div', { className: 'flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2' }, ui.trail(trail), h('h2', { className: 'min-w-0 truncate font-mono text-base font-semibold text-heading', title: name }, name),
    ui.pairs(h('dl', { className: 'ui-figures' }), figures), h('div', { className: 'ms-auto flex flex-wrap gap-2' }, tools)));
}

const plan = ({ h, ui }, label, j, range) => h('a', { href: `#/scan?${new URLSearchParams({ range, ports: j.plan.ports, rate: j.plan.rate })}`, className: ui.brand }, label);

/**
 * Things by scan: a line for each, a column for each scan with the newest first. `rows` are
 * { key, href, name, more, at(i) }, where `at` gives the class, the words and the title of a cell.
 */
function history({ h, ui }, title, first, scans, rows) {
  const cell = (label, className, content, about, much = 0) => { const td = ui.cell(label, content); td.className = className; td.title = about; td.style.setProperty('--much', `${much}%`); return td; };
  const head = h('tr', { role: 'row' }, h('th', { scope: 'col', role: 'columnheader', className: 'lead' }, first),
    scans.map((j) => h('th', { scope: 'col', role: 'columnheader', className: 'port' }, h('a', { href: to('jobs', j.id), title: j.label ?? '', className: 'text-fg-brand-strong hover:underline' }, when(j.created).split(/(?<=,)/).map((part) => h('span', {}, part)), j.label ? h('span', { className: 'label' }, j.label) : ''))), h('th', { scope: 'col', role: 'columnheader', className: 'cut' }, 'Last recorded'));
  const body = h('tbody', { role: 'rowgroup' }, rows.map((r) => h('tr', { role: 'row' }, ui.cell(first, h('div', { className: 'branch' }, h('a', { href: r.href, className: 'font-mono' }, r.name))),
    scans.map((j, i) => { const { className, content = '', about, much } = r.at(i); return cell(when(j.created), `port ${className}`, content, about, much); }), cell('Last recorded', 'cut', r.more, r.more))));
  return ui.panel(title, [h('span', { role: 'status', className: 'text-xs text-body' }, `${rows.length} ${rows.length === 1 ? 'line' : 'lines'}, ${scans.length} ${scans.length === 1 ? 'scan' : 'scans'}`)],
    rows.length ? h('div', { className: 'ui-table', role: 'region', ariaLabel: title }, h('table', { role: 'table', className: 'matrix tree history', style: `--scans: ${scans.length}; --halves: ${2 * scans.length}` }, h('caption', { className: 'sr-only' }, `${title}; a blank is no recorded answer`), h('thead', { role: 'rowgroup' }, head), body)) : h('p', { className: 'p-3 text-sm' }, 'No answer was recorded.'));
}

/** Names, each with a number or a state, every one leading to its page. A number is drawn as a part of the largest. */
const leads = ({ h, ui, count }, entries) => {
  const most = largest(entries.map(([, , n]) => (Array.isArray(n) ? 0 : n)), 1);
  return h('ul', { className: 'ui-leads' }, entries.map(([href, name, n]) => h('li', {}, h('a', Array.isArray(n) ? { href } : { href, className: 'much', style: `--much: ${(n / most) * 100}%` },
    h('span', { className: 'truncate font-mono', title: name }, name), h('span', { className: 'ms-auto shrink-0 tabular-nums' }, Array.isArray(n) ? ui.badge(...n) : count(n))))));
};

const missing = (Refused, what) => { throw new Refused({ code: 'not_found', message: `no scan that ended and is kept here ${what}`, details: [] }); };
const partly = ({ h }, all) => (all.every((a) => a.whole) ? '' : h('p', { className: 'px-3 text-sm' }, 'One of these scans kept more than 100,000 records; only the first of them are read here.'));

/** A network: its addresses over its scans, what the last scan changed, and the ports that are open. */
async function networkPage(kit, name) {
  const { h, ui, ask, main, count, ago, Refused } = kit;
  const jobs = networks(await ended(ask)).get(name) ?? missing(Refused, `looked at ${name}`);
  const scans = jobs.slice(0, SCANS);
  const all = [];
  for (const j of scans) all.push(await records(ask, j));
  // Two scans are compared when both are complete, were read whole and asked a port in common.
  const [now, ...older] = scans.flatMap((j, i) => (complete(j) ? [i] : []));
  const before = older.find((i) => all[now].whole && all[i].whole && alike(all[now].ports, all[i].ports));
  const newest = all[now] ?? { hosts: [] };
  const hosts = new Map(all.flatMap((a) => a.hosts).map((x) => [x.ip, x]));
  const most = largest(all.flatMap((a) => a.hosts.map((x) => open(x).length)), 1);
  const found = all.map((a) => new Map(a.hosts.map((x) => [x.ip, x])));
  const rows = [...hosts.values()].sort(byAddress).slice(0, 500).map((x) => ({ href: to('addresses', x.ip), name: x.ip, more: open(found.find((f) => f.has(x.ip)).get(x.ip)).map((p) => short(p.name)).sort(natural).join(', '),
    at: (i) => { const n = found[i].has(x.ip) ? open(found[i].get(x.ip)).length : 0; return { className: `sum ${n ? '' : 'none'}`, about: n ? `${n} open` : 'no open port recorded', much: (n / most) * 100, content: h('b', {}, n ? String(n) : '') }; } }));
  const differ = before === undefined ? [] : changes(all[before], all[now]);
  main.append(strip(kit, name, [['#/jobs', 'Jobs']], [['Scans', count(jobs.length)], ['Addresses', now === undefined ? '-' : count(newest.hosts.length)], ['Open ports', now === undefined ? '-' : count(newest.hosts.flatMap(open).length)], ['Looked at', `${ago((scans[now] ?? jobs[0]).created)} ago`]], plan(kit, 'Plan it again', jobs[0], jobs[0].plan.ranges.join('\n'))),
    partly(kit, all),
    h('div', { className: 'grid items-start gap-x-2 xl:grid-cols-[minmax(0,1fr)_20rem]' },
      h('div', { className: 'min-w-0' }, history(kit, 'Open ports of each address, by scan', 'Address', scans, rows), rows.length < hosts.size ? h('p', { className: 'px-3 pb-3 text-sm' }, `The first ${rows.length} of ${count(hosts.size)} addresses. The page of a scan has all of its own.`) : ''),
      h('div', { className: 'min-w-0' },
        ui.panel('What the last scan changed', [], before === undefined ? h('p', { className: 'p-3 text-sm' }, 'It takes two complete scans that asked a port in common and are read here to their end.') : differ.length
          ? leads(kit, differ.slice(0, 50).map((d) => [to('addresses', d.ip), `${d.ip} ${short(d.name)}`, d.is === 'opened' ? ['now open', 'busy'] : ['no open answer now', 'none']])) : h('p', { className: 'p-3 text-sm' }, 'Nothing: every port both asked says the same.')),
        ui.panel('Open ports', [], leads(kit, perPort(newest.hosts).slice(0, 50).map(([port, n]) => [to('ports', port), port, n]))),
        ui.panel('Its scans', [], leads(kit, jobs.slice(0, 50).map((j) => [to('jobs', j.id), j.label ? `${when(j.created)} ${j.label}` : when(j.created), [j.state, kit.kinds[j.state]]]))))));
}

/** Whether a scan surely asked a port, on all of its network. */
const asked = (j, name) => complete(j) && asks(j.plan.ports, name);

/** An address: each of its ports over the scans that could have asked it, and what they said. */
async function addressPage(kit, ip) {
  const { h, ui, ask, main, count, Refused } = kit;
  const jobs = [];
  const all = [];
  const hosts = [];
  // The last scans; when none of them heard from it, the newest that did takes the place of the last.
  for (const j of (await ended(ask)).filter((x) => covers(x, ip))) {
    if (hosts.length >= SCANS && hosts.some(Boolean)) break;
    const a = await records(ask, j);
    const at = Math.min(hosts.length, SCANS - 1);
    [jobs[at], all[at], hosts[at]] = [j, a, a.hosts.find((x) => x.ip === ip)];
  }
  const seen = hosts.findIndex(Boolean);
  if (seen < 0) missing(Refused, `heard from ${ip}`);
  const last = hosts[seen];
  const names = [...new Set(hosts.filter(Boolean).flatMap((x) => [...x.ports.keys()]))].sort(natural);
  const rows = names.map((name) => { const p = hosts.find((x) => x?.ports.has(name)).ports.get(name); return { href: to('ports', name), name, more: [p.status, p.reason && `${p.reason}, TTL ${p.ttl}`, clock(p.seen)].filter(Boolean).join(', '),
    at: (i) => { const it = hosts[i]?.ports.get(name); return it ? { className: it.status, content: h('span', {}, it.status), about: it.status } : asked(jobs[i], name) ? { className: 'planned', about: 'asked, no answer recorded' } : { className: 'none', about: 'not known to be asked' }; } }; });
  const text = said(last);
  main.append(strip(kit, ip, [['#/jobs', 'Jobs'], [to('networks', network(jobs[seen])), network(jobs[seen])]], [['Open ports', count(open(last).length)], ['Last answer', when(last.first * 1000)], ['Answered', `${count(hosts.filter(Boolean).length)} of ${count(jobs.length)} scans`]], ui.copy('Copy address', () => ip), plan(kit, 'Plan a scan of this address', jobs[seen], ip)),
    partly(kit, all), h('div', { className: 'grid items-start gap-x-2 xl:grid-cols-[minmax(0,1fr)_20rem]' },
      h('div', { className: 'min-w-0' }, history(kit, 'Its ports, by scan', 'Port', jobs, rows), text.length ? ui.card('What it said, as it was sent', h('p', { className: 'mb-2 text-sm' }, 'Text from the network. It is shown as text and never followed.'), ui.code(text.join('\n'))) : ''),
      ui.panel('Networks it is in', [], leads(kit, [...networks(jobs)].map(([name, some]) => [to('networks', name), name, some.length])))));
}

/** A port: who has it open, in each network by the last complete scan that asked it, or else by the last scan that heard of it. */
async function portPage(kit, name) {
  const { h, ui, ask, main, count, ago, Refused } = kit;
  const each = [...networks(await ended(ask)).values()];
  const found = [];
  const all = [];
  for (const jobs of each.slice(0, NETWORKS)) {
    const whole = jobs.find((j) => asked(j, name));
    for (const j of whole ? [whole] : jobs.filter((x) => mayAsk(x.plan.ports, name))) {
      const a = await records(ask, j);
      const has = a.hosts.filter((x) => x.ports.get(name)?.status === 'open');
      if (has.length || whole) { all.push(a); found.push({ j, has }); break; }
    }
  }
  if (!found.length) missing(Refused, `asked ${name} to the end or found it open`);
  const rows = found.flatMap(({ j, has }) => has.map((x) => { const p = x.ports.get(name); return [h('a', { href: to('addresses', x.ip), className: 'font-mono font-medium text-fg-brand hover:underline' }, x.ip), h('a', { href: to('networks', network(j)), className: 'beside font-mono text-xs hover:underline' }, network(j)), [...p.says].join('; ') || (p.reason ? `${p.reason}, TTL ${p.ttl}` : ''), clock(p.seen)]; }));
  main.append(strip(kit, name, [['#/jobs', 'Jobs']], [['Open on', `${count(rows.length)} addresses`], ['Networks that asked it', count(found.length)], ['Blocks', count(new Set(found.flatMap(({ has }) => has.map((x) => block(x.ip)))).size)]]), partly(kit, all),
    h('div', { className: 'grid items-start gap-x-2 xl:grid-cols-[minmax(0,1fr)_20rem]' },
      ui.panel('Where it is open', [], rows.length ? ui.table('Where it is open', ['Address', 'Network', 'What it said', 'Seen'], rows.slice(0, 500)) : h('p', { className: 'p-3 text-sm' }, 'Asked, and open nowhere.'), rows.length > 500 ? h('p', { className: 'p-3 text-sm' }, 'The first 500 of them.') : ''),
      ui.panel('Scans this comes from', [], each.length > NETWORKS ? h('p', { className: 'px-3 pt-3 text-sm' }, `Of the ${NETWORKS} networks scanned last; there are ${each.length}.`) : '', leads(kit, found.map(({ j, has }) => [to('jobs', j.id), `${network(j)}, ${ago(j.created)} ago`, has.length])))));
}

export const pages = { networks: networkPage, addresses: addressPage, ports: portPage };
