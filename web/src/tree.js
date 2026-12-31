// What scans found, as data: a network, the scans of it, their addresses, the ports of an address. No
// element is made here, so the same functions run in the page, in a test and in the benchmark, and
// proofs/Tree.lean proves what they promise: nothing is lost, nothing counts twice.

/** Rows in one page of a table; the ports of an address do not count. */
export const PAGE = 100;
/** Ports with a column of their own; what other ports say is written in one more. */
export const COLUMNS = 16;

export const natural = new Intl.Collator('en', { numeric: true }).compare;
export const short = (name) => name.replace('tcp/', '');
export const clock = (seconds) => new Date(seconds * 1000).toTimeString().slice(0, 8);
export const when = (ms) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
/** The address of the page of a thing. Every name of one leads there, and is written only here. */
export const to = (kind, name) => `#/${kind}/${encodeURIComponent(name)}`;

const key = (ip) => (ip.includes('.') ? ip.split('.').map((n) => n.padStart(3, '0')).join('.') : `x${ip}`);
export const byAddress = (a, b) => (a.key < b.key ? -1 : 1);

/** Every record of a job, by address and then by port. A probe that is repeated is answered again; it counts once. */
export function findings() {
  const hosts = new Map();
  const add = (r) => {
    const host = hosts.get(r.ip) ?? { ip: r.ip, key: key(r.ip), first: r.time, at: hosts.size, version: 0, ports: new Map() };
    const name = `${r.proto}/${r.port}`;
    const port = host.ports.get(name) ?? { name, status: 'open', seen: r.time, says: new Set() };
    const before = `${port.status} ${port.reason} ${port.says.size}`;
    if (r.status) Object.assign(port, { status: r.status, reason: r.reason, ttl: r.ttl }); else port.says.add(`${r.service}: ${r.banner}`);
    host.first = Math.min(host.first, r.time);
    if (!host.ports.has(name) || before !== `${port.status} ${port.reason} ${port.says.size}`) host.version += 1;
    host.ports.set(name, port);
    hosts.set(r.ip, host);
  };
  return { hosts, add };
}

export const open = (host) => [...host.ports.values()].filter((p) => p.status === 'open');
export const said = (host) => [...host.ports.values()].flatMap((p) => [...p.says].map((text) => `${short(p.name)} ${text}`));
export const block = (ip) => (ip.includes('.') ? `${ip.slice(0, ip.lastIndexOf('.'))}.0/24` : 'IPv6');

/** The network a job looked at: its ranges, in one order. */
export const network = (j) => [...j.plan.ranges].sort(natural).join(', ');
export const active = (j) => j.finished === null;
/** A scan whose silence means something: it sent every probe of its network and ended by itself. What goes on from another, or is a shard, saw a part. */
export const complete = (j) => j.state === 'succeeded' && !j.partial && j.plan.transmits && (j.plan.whole ?? j.operation !== 'scan.resume');
/** The largest of many numbers. They can be more than a function takes as arguments. */
export const largest = (numbers, least = -Infinity) => numbers.reduce((a, b) => Math.max(a, b), least);
/** The jobs by network, the newest first in each and the network last scanned first. */
export const networks = (jobs) => Map.groupBy([...jobs].sort((a, b) => b.created - a.created), network);

/** How many addresses have each port open, most first. */
export function perPort(hosts) {
  const counts = new Map();
  for (const p of hosts.flatMap(open)) counts.set(p.name, (counts.get(p.name) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || natural(a[0], b[0]));
}

/** The lines of groups, each followed by what is in it when it is open. */
export const lines = (groups, isOpen) => groups.flatMap(([name, some]) => [{ name, some }, ...(isOpen(name) ? some.map((x) => ({ x })) : [])]);

/** The page of `size` that holds line `at`, and where it begins. */
export function pageOf(all, at, size = PAGE) {
  const last = Math.max(0, Math.min(at, all.length - 1));
  const first = last - (last % size);
  return { first, page: all.slice(first, first + size) };
}

/** The ports of a plan as [protocol, first, last], and whether that is all of it: ICMP and others have none. */
function wanted(text) {
  const kinds = { T: 'tcp', U: 'udp', S: 'sctp' };
  const parts = [];
  let kind = 'tcp';
  let all = true;
  for (const part of text.split(',')) {
    const [, letter, from, last] = part.match(/^(?:([A-Z]):)?(\d+)(?:-(\d+))?$/) ?? [];
    // A letter holds until the next one.
    if (letter) kind = kinds[letter];
    if (from === undefined || !kind) all = false; else parts.push([kind, Number(from), Number(last ?? from)]);
  }
  return { parts, all };
}

/** The ports of a plan by name, or null when there are more than have a column each. */
export function planned(text) {
  const { parts, all } = wanted(text);
  if (!all || parts.reduce((n, [, from, last]) => n + last - from + 1, 0) > COLUMNS) return null;
  return parts.flatMap(([kind, from, last]) => Array.from({ length: last - from + 1 }, (_, i) => `${kind}/${from + i}`)).sort(natural);
}

/** Whether a plan surely asked a port. */
export function asks(text, name) {
  const [kind, port] = name.split('/');
  return wanted(text).parts.some(([k, from, last]) => k === kind && from <= port && port <= last);
}

/** Whether a plan can have asked a port: it did, or it names something that is not told apart here. */
export const mayAsk = (text, name) => asks(text, name) || !wanted(text).all;

/** Whether two plans surely asked a port in common. */
export const alike = (a, b) => wanted(a).parts.some(([kind, from, last]) => wanted(b).parts.some(([k, f, l]) => k === kind && f <= last && from <= l));

const number = (ip) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);

/** The ranges of a plan as [first, last], IPv4 only. */
export function spans(ranges) {
  return ranges.filter((r) => !r.includes(':')).map((range) => {
    const [from, last] = range.split('-');
    const [ip, bits] = from.split('/');
    const first = number(ip);
    return [first, last ? number(last) : first + 2 ** (32 - Number(bits ?? 32)) - 1];
  });
}

/** Whether a plan may have asked an address. An IPv6 range is not worked out: any may hold it. */
export const covers = (j, ip) => (ip.includes(':') ? j.plan.ranges.some((r) => r.includes(':')) : spans(j.plan.ranges).some(([first, last]) => first <= number(ip) && number(ip) <= last));

/**
 * What two scans of one network say differently: ports open in the one and not in the other. Only a
 * port both of them asked is compared; a port one never asked has not closed.
 */
export function changes(before, after) {
  const list = ({ hosts }) => new Map(hosts.flatMap((x) => open(x).map((p) => [`${x.ip} ${p.name}`, { ip: x.ip, key: x.key, name: p.name }])));
  const [old, now] = [list(before), list(after)];
  const only = (a, b, is) => [...a].filter(([id, x]) => !b.has(id) && asks(before.ports, x.name) && asks(after.ports, x.name)).map(([, x]) => ({ ...x, is }));
  return [...only(now, old, 'opened'), ...only(old, now, 'gone')].sort((a, b) => (a.key === b.key ? natural(a.name, b.name) : byAddress(a, b)));
}
