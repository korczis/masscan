// The rows of the charts only the site has (client/maps.mjs draws them), and the background of its
// headline: all of it computed from the contract, the tests, the benchmark and masscan's cipher.
import { reach, surfaces } from '../figures.mjs';

const kinds = { input: 'input', content: 'input', artifact: 'input', operation: 'operation', managed: 'managed', refused: 'none', inert: 'none' };
const groups = (items, by) => Object.entries(Object.groupBy(items, by));

export function maps({ matrix, suites, bench }) {
  const summary = new Map(matrix.operations.map((o) => [o.id, o.summary]));
  const down = Object.entries(bench.operations).sort((a, b) => b[1].http.p50 - a[1].http.p50).map(([id]) => id);
  const across = ['http', 'mcp', 'webmcp', 'graphql'];
  const ways = Object.entries(reach);
  return {
    options: { groups: groups(matrix.options, (o) => o.group).map(([name, all]) => ({ name, says: `${all.length} options`, children: all.map((o) => ({ name: o.name, value: 1, kind: kinds[o.use], says: o.summary ?? o.reason ?? summary.get(o.operation), href: `options/${o.name}/` })) })) },
    coverage: { groups: suites.filter((s) => s.coverage?.length).map((s) => ({ name: s.name, says: `${s.coverage.filter((f) => f.lines).length} files`, children: s.coverage.filter((f) => f.lines).map((f) => ({ name: f.file.split('/').pop(), value: f.lines, kind: f.covered === f.lines ? 'good' : f.covered / f.lines >= 0.9 ? 'warn' : 'bad', says: `${f.covered} of ${f.lines} lines run`, href: `coverage/?filter=${encodeURIComponent(f.file)}` })) })) },
    costs: { across: across.map((s) => surfaces[s]), down, cells: down.flatMap((id, y) => across.map((s, x) => { const ms = bench.operations[id][s].p50; return { value: [x, y, ms, Math.log10(Math.max(ms, 0.01))], href: `operations/${id}/` }; })) },
    flow: {
      nodes: [...groups(matrix.options, (o) => o.group).map(([name]) => ({ name })), ...ways.map(([name, [use]]) => ({ name, kind: kinds[use] }))],
      links: groups(matrix.options, (o) => o.group).flatMap(([source, all]) => ways.map(([target, uses]) => ({ source, target, value: all.filter((o) => uses.includes(o.use)).length })).filter((l) => l.value)),
    },
  };
}

/**
 * A quiet field of dots: each is one port of one address, and the later masscan would probe it, the
 * fainter it is. `order` is masscan's own permutation, so the picture is computed and never drawn.
 */
export function background(order, { wide = 64, high = 28, step = 24, shades = 6 } = {}) {
  const count = wide * high;
  const rows = Array.from({ length: shades }, () => '');
  for (let i = 0; i < count; i += 1) {
    const at = order(i);
    rows[Math.floor((i / count) * shades)] += `M${(at % wide) * step + step / 2} ${Math.floor(at / wide) * step + step / 2}h0`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${wide * step} ${high * step}" fill="none" stroke="#3b82f6" stroke-linecap="round">${rows.map((d, i) => `<path stroke-width="${(5 - i * 0.6).toFixed(1)}" stroke-opacity="${(0.34 - i * 0.05).toFixed(2)}" d="${d}"/>`).join('')}</svg>`;
}
