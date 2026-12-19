// The figures of the documentation and of the site, once: what each draws from which data. The
// Markdown files show them as drawn pictures (docs.mjs), the site as charts a reader can query.
export const themes = {
  light: { surface: '#ffffff', ink: '#191919', soft: '#666666', line: '#e2e2e2', hue: ['#257de0', '#f47230', '#00b894', '#f2a600'], rest: '#b9b9b9' },
  dark: { surface: '#191919', ink: '#efefef', soft: '#9c9c9c', line: '#363636', hue: ['#338ced', '#e76624', '#00a888', '#d28e05'], rest: '#5c5c5c' },
};
export const surfaces = { http: 'HTTP', mcp: 'MCP', webmcp: 'WebMCP', graphql: 'GraphQL', cli: 'Command line' };
export const reach = {
  'a typed option of an operation': ['input', 'content', 'artifact'],
  'an operation of its own': ['operation'],
  'set by the operator or the server': ['managed'],
  'refused or without effect, with the reason': ['refused', 'inert'],
};
export const ways = { http: 'HTTP', graphql: 'GraphQL', mcp: 'MCP over HTTP', 'mcp-stdio': 'MCP over stdio', webmcp: 'WebMCP, in the page', 'cli-server': 'Command line, server', 'cli-local': 'Command line, alone' };
export const number = (n) => (n >= 1000 ? Math.round(n).toLocaleString('en-US') : String(n));

const axis = (t) => ({ axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: t.soft, fontSize: 12 }, splitLine: { lineStyle: { color: t.line } } });
const names = (t, data) => ({ type: 'category', inverse: true, data, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: t.ink, fontSize: 12.5 } });
const legend = (t, data) => ({ data, left: 0, top: 0, icon: 'roundRect', itemWidth: 12, itemHeight: 12, itemGap: 14, textStyle: { color: t.ink, fontSize: 12.5 } });
const inside = { outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' };

/** What stands behind it: the tests of each suite, and how much of its code they ran. */
function proof(tests, suites) {
  const rows = Object.entries(tests).map(([id, { tests: run, coverage = [] }]) => {
    const lines = coverage.reduce((n, f) => n + f.lines, 0);
    return { name: suites[id]?.name ?? id, passed: run.filter((x) => x.state === 'passed').length, all: run.length, lines, covered: coverage.reduce((n, f) => n + f.covered, 0) };
  }).sort((a, b) => b.all - a.all);
  const all = rows.reduce((n, r) => n + r.all, 0);
  return {
    height: 40 + rows.length * 30, head: `${number(all)} tests, by suite`, sub: 'Results of the last run in CI, and the lines of code the suites that count them ran',
    alt: `Bar chart: the tests of each suite, ${number(all)} in all, and the lines of code they ran`,
    draw: (t) => ({
      grid: { left: 0, right: 220, top: 4, bottom: 10, ...inside },
      xAxis: { type: 'value', ...axis(t), axisLabel: { show: false }, splitLine: { show: false } },
      yAxis: names(t, rows.map((r) => r.name)),
      series: [{ type: 'bar', barMaxWidth: 16, itemStyle: { color: t.hue[2], borderRadius: [0, 4, 4, 0] }, data: rows.map((r) => r.passed),
        label: { show: true, position: 'right', color: t.ink, fontSize: 12, formatter: ({ dataIndex: i }) => { const r = rows[i]; return `${r.passed} of ${r.all} passed${r.lines ? `, ${number(r.covered)} of ${number(r.lines)} lines` : ''}`; } } }],
    }),
  };
}

/** Each figure: its height, its words, and `draw(theme, narrow)` giving ECharts options. The results of
 *  the tests are optional, because only the README shows them. */
export function figures(matrix, bench, tests, suites) {
  const groups = [...new Set(matrix.options.map((o) => o.group))];
  const asked = bench.surfaces['targets.cidr'];
  const shown = Object.keys(ways);
  const costs = Object.entries(bench.operations).sort((a, b) => b[1].http.p50 - a[1].http.p50);
  const called = ['http', 'mcp', 'webmcp', 'graphql'];
  const probed = [...new Set(bench.throughput.map((r) => r.operation))];
  const captured = Object.entries(bench.capture);
  return {
    ...(tests ? { proof: proof(tests, suites) } : {}),
    options: {
      height: 420, head: "Where each of masscan's options went", sub: `${matrix.options.length} options by group; every name the parser knows is one of them`,
      alt: `Bar chart: how the ${matrix.options.length} options of masscan are reached, by group`,
      draw: (t, narrow) => ({
        legend: legend(t, Object.keys(reach)),
        grid: { left: 0, right: 24, top: narrow ? 110 : 36, bottom: 10, ...inside },
        xAxis: { type: 'value', ...axis(t) },
        yAxis: names(t, groups),
        series: Object.entries(reach).map(([name, uses], i) => ({
          name, type: 'bar', stack: 'all', barMaxWidth: 18,
          itemStyle: { color: i === 3 ? t.rest : t.hue[i], borderColor: t.surface, borderWidth: 1 },
          data: groups.map((g) => matrix.options.filter((o) => o.group === g && uses.includes(o.use)).length || null),
        })),
      }),
    },
    latency: {
      height: 320, head: `One question, ${shown.length} ways to ask it`, sub: `targets.cidr, median of ${bench.repeats} in milliseconds, loopback; each answer starts a masscan process`,
      alt: 'Bar chart: median time of one operation on each surface; the table has the numbers',
      draw: (t, narrow) => ({
        grid: { left: 0, right: 64, top: narrow ? 24 : 4, bottom: 10, ...inside },
        xAxis: { type: 'value', ...axis(t) },
        yAxis: names(t, shown.map((k) => ways[k])),
        series: [{ name: 'median', type: 'bar', barMaxWidth: 18, itemStyle: { color: t.hue[0], borderRadius: [0, 4, 4, 0] },
          label: { show: true, position: 'right', color: t.ink, formatter: ({ value }) => `${value} ms` }, data: shown.map((k) => asked[k].p50) }],
      }),
    },
    throughput: {
      height: 320, head: 'Requests per second, by clients at once', sub: 'HTTP over loopback with kept connections; each panel has its own scale',
      alt: 'Two line charts: requests per second by number of clients, for an answer of the server and for one of masscan',
      draw: (t, narrow) => {
        const at = (i) => (narrow ? { left: 0, right: 24, top: i ? '58%' : 34, height: '34%' } : { left: i ? '52%' : 0, width: '46%', top: 40, bottom: 10 });
        return {
          title: probed.map((id, i) => ({ text: `${id}, answered by ${['the server', 'a masscan process'][i]}`, left: narrow || !i ? 0 : '52%', top: narrow && i ? '49%' : 0, textStyle: { color: t.ink, fontSize: 13, fontWeight: 500 } })),
          grid: probed.map((_, i) => ({ ...at(i), ...inside })),
          xAxis: probed.map((id, gridIndex) => ({ gridIndex, type: 'category', data: bench.throughput.filter((r) => r.operation === id).map((r) => r.clients), ...axis(t), splitLine: { show: false } })),
          yAxis: probed.map((_, gridIndex) => ({ gridIndex, type: 'value', splitNumber: 4, ...axis(t) })),
          series: probed.map((id, i) => ({
            name: id, type: 'line', xAxisIndex: i, yAxisIndex: i, symbol: 'circle', symbolSize: 9, lineStyle: { width: 2, color: t.hue[0] }, itemStyle: { color: t.hue[0], borderColor: t.surface, borderWidth: 2 },
            data: bench.throughput.filter((r) => r.operation === id).map((r, k, all) => ({ value: r['per-second'], label: { show: k === all.length - 1, position: 'top', color: t.ink, formatter: ({ value }) => number(value) } })),
          })),
        };
      },
    },
    capture: {
      height: 340, head: 'Packets per second, by handler', sub: `Real recordings of handlers/ replayed through capture.start, median of ${captured[0][1].ms.n}; the mark is the floor a run must reach`,
      alt: 'Bar chart: frames per second through the packet runtime for each first-party handler and for a flow table overrun, with the floor each must reach; the table has the numbers',
      draw: (t, narrow) => ({
        legend: legend(t, ['measured', 'floor']),
        grid: { left: 0, right: narrow ? 24 : 80, top: 36, bottom: 10, ...inside },
        xAxis: { type: 'log', ...axis(t) },
        yAxis: names(t, captured.map(([name]) => name)),
        series: [
          { name: 'measured', type: 'bar', barMaxWidth: 18, itemStyle: { color: t.hue[0], borderRadius: [0, 4, 4, 0] },
            label: { show: !narrow, position: 'right', color: t.ink, formatter: ({ value }) => number(value) }, data: captured.map(([, v]) => v['frames-per-second']) },
          { name: 'floor', type: 'scatter', symbol: 'rect', symbolSize: [3, 22], itemStyle: { color: t.hue[1] },
            data: captured.map(([name]) => bench['capture-floors']?.[name]?.['frames-per-second'] ?? null) },
        ],
      }),
    },
    operations: {
      height: 620, head: 'What each operation costs', sub: 'Median in milliseconds over loopback, on a logarithmic scale; the long ones start a masscan process',
      alt: 'Dot chart: median time of every operation over HTTP, MCP, WebMCP and GraphQL; the table has the numbers',
      draw: (t) => ({
        legend: legend(t, called.map((s) => surfaces[s])),
        grid: { left: 0, right: 24, top: 36, bottom: 10, ...inside },
        xAxis: { type: 'log', ...axis(t) },
        yAxis: names(t, costs.map(([id]) => id)),
        series: called.map((s, i) => ({ name: surfaces[s], type: 'scatter', symbolSize: 9, itemStyle: { color: t.hue[i], borderColor: t.surface, borderWidth: 1 }, data: costs.map(([, v]) => v[s].p50) })),
      }),
    },
  };
}
