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

/** How a request reaches the network: every surface, the one server, the limits it checks, masscan. */
function path(matrix) {
  const served = Object.entries(surfaces).map(([key, name]) => [name, matrix.operations.filter((o) => o[key]).length]);
  const limits = matrix.switches.filter((w) => /^(allow|max-)/.test(w.name) && w.schema.type !== 'boolean').map((w) => `--${w.name}`);
  const total = matrix.operations.length;
  return {
    height: 340, head: 'One server in front of masscan', sub: `${total} operations on ${served.length} surfaces, judged by limits only the operator sets; masscan alone sends packets`,
    alt: `Diagram: ${served.map(([n]) => n).join(', ')} reach masscand, which checks ${limits.join(', ')} and hands a plan to masscan, which alone sends packets`,
    // Exact shapes rather than a graph series, whose boxes ECharts stretches. Only the README shows it,
    // at one width, so there is no narrow form.
    draw: (t) => {
      const box = (x, y, w, h, color, lines) => [
        { type: 'rect', shape: { x, y, width: w, height: h, r: 8 }, style: { fill: t.surface, stroke: color, lineWidth: 2 } },
        ...lines.map(([text, { bold, soft } = {}], i) => ({ type: 'text', x: x + w / 2, y: y + h / 2 + (i - (lines.length - 1) / 2) * 18, style: { text, fill: soft ? t.soft : t.ink, fontSize: bold ? 14 : 12.5, fontWeight: bold ? 600 : 400, align: 'center', verticalAlign: 'middle' } })),
      ];
      const arrow = (points, color) => {
        const [[x0, y0], [x1, y1]] = points.slice(-2);
        const a = Math.atan2(y1 - y0, x1 - x0);
        const back = (d) => [x1 - 9 * Math.cos(a + d), y1 - 9 * Math.sin(a + d)];
        return [{ type: 'polyline', shape: { points }, style: { fill: null, stroke: color, lineWidth: 2 } }, { type: 'polygon', shape: { points: [[x1, y1], back(0.4), back(-0.4)] }, style: { fill: color } }];
      };
      const tall = 52, gap = (320 - tall) / (served.length - 1);
      const middle = [['masscand', { bold: true }], ['types, a plan, one policy', { soft: true }], ...limits.map((l) => [l])];
      return {
        graphic: { elements: [
          ...served.flatMap(([name, n], i) => [...box(16, i * gap, 170, tall, t.hue[0], [[name, { bold: true }], [`${n} operations`, { soft: true }]]), ...arrow([[188, i * gap + tall / 2], [298, i * gap + tall / 2]], t.hue[0])]),
          ...box(300, 0, 210, 320, t.hue[2], middle),
          ...arrow([[512, 75], [668, 75]], t.hue[2]),
          { type: 'text', x: 590, y: 64, style: { text: 'a checked plan', fill: t.soft, fontSize: 12, align: 'center', verticalAlign: 'bottom' } },
          ...arrow([[668, 115], [512, 115]], t.rest),
          { type: 'text', x: 590, y: 130, style: { text: 'records, progress', fill: t.soft, fontSize: 12, align: 'center', verticalAlign: 'top' } },
          ...box(670, 30, 194, 130, t.hue[1], [['masscan', { bold: true }], ['the only one that sends', { soft: true }], ['packets, on its own', { soft: true }], ['TCP/IP stack', { soft: true }]]),
          ...arrow([[767, 162], [767, 238]], t.hue[1]),
          ...box(670, 240, 194, 80, t.rest, [['a network you named', { bold: true }], ['with --allow, or nothing', { soft: true }]]),
        ] },
      };
    },
  };
}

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
  return {
    path: path(matrix),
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
