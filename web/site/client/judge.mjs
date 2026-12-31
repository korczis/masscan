// What a plan says, computed in the browser: the arithmetic of engine.rs and the verdict of
// policy.rs for IPv4 and numbered ports. tests/web/site.test.mjs puts the same questions to
// `masscand scan plan` and expects the same numbers and the same words.
import { say } from './say.mjs';

const number = (address) => {
  const parts = address.trim().split('.');
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p) && p < 256)) throw new Error(address.trim() ? say('{1} is not an IPv4 address', address.trim()) : say('nothing is not an IPv4 address'));
  return parts.reduce((n, p) => n * 256 + Number(p), 0);
};
export const address = (n) => [24, 16, 8, 0].map((bits) => Math.floor(n / 2 ** bits) % 256).join('.');

/** `a`, `a/prefix` or `a-b` as its first and last address. */
export function span(text) {
  if (text.includes('-')) {
    const [first, last] = text.split('-').map(number);
    if (first > last) throw new Error(say('{1} ends before it starts', text));
    return [first, last];
  }
  const [from, prefix = '32'] = text.split('/');
  if (!/^\d{1,2}$/.test(prefix) || prefix > 32) throw new Error(say('{1} has no prefix from 0 to 32', text));
  const size = 2 ** (32 - prefix);
  const first = Math.floor(number(from) / size) * size;
  return [first, first + size - 1];
}

/** Spans sorted, and joined where they touch or overlap, as masscan does. */
export function merge(spans) {
  const out = [];
  for (const [first, last] of spans.toSorted((a, b) => a[0] - b[0])) {
    const before = out.at(-1);
    if (before && first <= before[1] + 1) before[1] = Math.max(before[1], last); else out.push([first, last]);
  }
  return out;
}
const list = (text) => text.split(/[\s,]+/).filter(Boolean);
const count = (spans) => spans.reduce((n, [first, last]) => n + last - first + 1, 0);

/** A prefix holds for every port after it, until the next one, as in masscan. */
function ports(text) {
  const kinds = { T: [], U: [], S: [] };
  let kind = 'T';
  for (const item of list(text)) {
    const [, prefix, first, last = first] = item.match(/^(?:([TUS]):)?(\d{1,5})(?:-(\d{1,5}))?$/i) ?? [];
    if (first === undefined || Number(last) > 65535 || Number(first) > Number(last)) throw new Error(say('{1} is not a port or a range of ports', item));
    kind = prefix?.toUpperCase() ?? kind;
    kinds[kind].push([Number(first), Number(last)]);
  }
  return Object.values(kinds).reduce((n, spans) => n + count(merge(spans)), 0);
}

/** The plan of a request under the limits of an operator. Throws what cannot be read. */
export function judge({ targets, ports: wanted, retries, rate, offline }, { allow, maxRate, maxPackets }) {
  const ranges = merge(list(targets).map(span));
  const scope = merge(list(allow).map(span));
  const addresses = count(ranges);
  const probes = addresses * ports(wanted) * (retries + 1);
  const outside = ranges.filter(([first, last]) => !scope.some(([from, to]) => from <= first && last <= to));
  const refusal = !probes ? say('nothing to scan: it needs targets and ports, and exclusions may have removed them')
    : probes > maxPackets ? say('{1} probes are more than the operator\'s --max-packets {2}', String(probes), String(maxPackets))
      : offline ? null
        : rate > maxRate ? say('rate {1} is above the operator\'s --max-rate {2}', String(rate), String(maxRate))
          : outside.length ? say('outside the scope the operator allows with --allow') : null;
  return { ranges, outside, addresses, probes, seconds: probes / rate, admitted: !refusal, refusal };
}

const units = [
  [31_557_600, (n) => (n === 1 ? say('1 year') : say('{1} years', n))], [86_400, (n) => (n === 1 ? say('1 day') : say('{1} days', n))], [3600, (n) => (n === 1 ? say('1 hour') : say('{1} hours', n))],
  [60, (n) => (n === 1 ? say('1 minute') : say('{1} minutes', n))], [1, (n) => (n === 1 ? say('1 second') : say('{1} seconds', n))], [0.001, (n) => (n === 1 ? say('1 millisecond') : say('{1} milliseconds', n))],
];
/** Seconds as a person says them. */
export function time(seconds) {
  const [size, says] = units.find(([s]) => seconds >= s) ?? units.at(-1);
  const n = seconds / size;
  return says(n >= 100 ? Math.round(n) : Number(n.toPrecision(2)));
}
