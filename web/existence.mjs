// Whether each operation and option really exists everywhere: read from what was generated and
// from what the tests really did, never from the contract that claims it. docs.mjs and the site
// refuse a gap, and the site shows the matrix.
import { surfaces } from './figures.mjs';

export const columns = {
  openapi: 'OpenAPI, with an example', mcp: 'MCP tool', webmcp: 'WebMCP tool', graphql: 'GraphQL field', cli: 'Command', reference: 'Reference', tested: 'Called by a test on every surface', real: 'Does its real work on every surface, with every parameter', named: 'Tests of its own', bench: 'Benchmark on every surface', page: 'Public page',
};

/** One row per operation: what was found in each column, or null. */
export function operations({ matrix, openapi, mcp, webmcp, graphql, reference, verified, bench, named, pages }) {
  const calls = Object.values(openapi.paths).flatMap((path) => Object.values(path));
  return matrix.operations.map((op) => {
    const call = calls.find((c) => c.operationId === op.id);
    const given = call && (call.requestBody ? call.requestBody.content['application/json'].example : (call.parameters ?? []).every((p) => !p.required || 'example' in p));
    const seen = verified['by-operation'][op.id]?.surfaces ?? [];
    const cost = bench.operations[op.id];
    const work = verified.endpoints?.operations[op.id];
    const whole = work && ['stdio', 'graphql', 'cli'].every((s) => work.surfaces[s] >= 0 && work.surfaces[s] !== null) && ['http', 'mcp', 'webmcp'].every((s) => work.surfaces[s] === work.parameters);
    return {
      id: op.id,
      openapi: given ? op.http : null,
      mcp: mcp.tools.find((t) => t.name === op.mcp && t.inputSchema.examples?.length)?.name ?? null,
      webmcp: webmcp.tools.find((t) => t.route.id === op.id && t.inputSchema.examples?.length)?.name ?? null,
      graphql: new RegExp(`^\\t${op.graphql.split(' ')[1]}[(:]`, 'm').test(graphql) ? op.graphql : null,
      cli: op.cli,
      reference: reference.includes(`| \`${op.id}\` |`) ? 'operations' : null,
      tested: Object.keys(surfaces).every((s) => seen.includes(s)) ? seen.join(', ') : null,
      real: whole ? `${work.parameters} parameters` : null,
      named: named[op.id]?.length ? `${named[op.id].length}` : null,
      bench: ['http', 'mcp', 'webmcp', 'graphql'].every((s) => cost?.[s]?.p50 >= 0) ? `${cost.http.p50} ms` : null,
      page: pages.has(`operations/${op.id}/`) ? `operations/${op.id}/` : null,
    };
  });
}

/**
 * The tests that call each operation, read from the source of the tests: one belongs to an
 * operation when its body names it. `files` maps a path to its text.
 */
export function naming(files, matrix) {
  const tests = Object.entries(files).flatMap(([file, text]) => {
    const starts = [...text.matchAll(file.endsWith('.rs') ? /^(?:async )?fn (\w+)\(\) \{$/gm : /^test\((['`])(.+?)\1,/gm)];
    return starts.map((m, i) => ({ file, line: text.slice(0, m.index).split('\n').length, name: (m[2] ?? m[1]).replaceAll('_', file.endsWith('.rs') ? ' ' : '_'), body: text.slice(m.index, starts[i + 1]?.index) }));
  });
  return Object.fromEntries(matrix.operations.map((op) => [op.id, tests
    .filter((t) => [`"${op.id}"`, `'${op.id}'`, op.mcp, op.graphql.split(' ')[1]].some((name) => new RegExp(`(?<![\\w.])${name.replaceAll('.', '\\.')}(?!\\w)`).test(t.body)))
    .map(({ file, line, name }) => ({ file, line, name }))]));
}

const typed = (o) => ['input', 'content', 'artifact'].includes(o.use);
/** The operation that answers for an option: it carries the option out, echoes it, or says where it went. */
export const answers = (o) => o.operation ?? (typed(o) ? 'config.echo' : 'config.parse');
/** How many surfaces gave a test the same answer about an option. */
export const answered = (o, verified) => verified[typed(o) ? 'by-option' : 'placed']?.[o.name] ?? 0;
/** The options every surface answered for. */
export const everywhere = ({ matrix, verified }) => matrix.options.filter((o) => answered(o, verified) === Object.keys(surfaces).length);

/** One row per option of masscan, whether a caller sets it or not: where it went, the surfaces that
 *  answered for it, what the answer costs, and its page. */
export function options({ matrix, verified, bench, pages }) {
  return matrix.options.map((o) => ({
    id: o.name, reached: typed(o) ? 'typed input' : o.operation ?? o.reason ?? null,
    tested: everywhere({ matrix: { options: [o] }, verified }).length ? String(answered(o, verified)) : null,
    bench: bench.operations[answers(o)]?.http?.p50 >= 0 ? answers(o) : null,
    page: pages.has(`options/${o.name}/`) ? `options/${o.name}/` : null,
  }));
}

export const gaps = (rows) => rows.flatMap((row) => Object.entries(row).filter(([, v]) => !v).map(([column]) => `${row.id} has no ${columns[column] ?? column}`));
