// The charts only the site has, through the one door to ECharts: maps of many things at once, whose
// marks lead to their pages. `rows` are the same data the table beside each chart shows.
import { HeatmapChart, LineChart, SankeyChart, TreemapChart } from 'echarts/charts';
import { MarkAreaComponent, MarkLineComponent, VisualMapComponent } from 'echarts/components';
import { use } from 'echarts/core';
import { ecInit } from '../../src/echarts.mjs';
import { themes } from '../../figures.mjs';
import { lang } from './address.mjs';
import { time } from './judge.mjs';
import { say } from './say.mjs';

use([HeatmapChart, LineChart, SankeyChart, TreemapChart, MarkAreaComponent, MarkLineComponent, VisualMapComponent]);

const tip = (t) => ({ confine: true, backgroundColor: t.surface, borderColor: t.line, textStyle: { color: t.ink, fontSize: 14 } });
const paintable = (t, kind) => ({ good: t.hue[2], warn: t.hue[3], bad: t.hue[1], none: t.rest, input: t.hue[0], operation: t.hue[1], managed: t.hue[2] })[kind];
const safe = (s) => String(s).replace(/[&<]/g, (c) => (c === '&' ? '&amp;' : '&lt;'));

const draw = {
  /** { name, children: [{ name, value, kind, says, href }] } by group, sized by value. */
  treemap: (t, { groups, what }) => ({
    tooltip: { ...tip(t), formatter: ({ data }) => `<strong>${safe(data.name)}</strong><br>${safe(data.says ?? `${data.children.length} ${what}`)}` },
    series: [{
      type: 'treemap', roam: false, nodeClick: false, breadcrumb: { show: false }, left: 0, right: 0, top: 0, bottom: 0,
      upperLabel: { show: true, height: 24, color: t.ink, fontSize: 13, fontWeight: 600 }, label: { color: '#101828', fontSize: 12.5, overflow: 'truncate', ellipsis: '…' },
      itemStyle: { color: t.surface, borderColor: t.surface, borderWidth: 2, gapWidth: 2 },
      data: groups.map((g) => ({ ...g, children: g.children.map((c) => ({ ...c, itemStyle: { color: paintable(t, c.kind) } })) })),
    }],
  }),
  /** Operations down, surfaces across, the median in milliseconds as colour and number. */
  heatmap: (t, { across, down, cells }) => ({
    tooltip: { ...tip(t), formatter: ({ data }) => `<strong>${safe(down[data.value[1]])}</strong><br>${across[data.value[0]]}: ${data.value[2]} ms` },
    grid: { left: 0, right: 0, top: 30, bottom: 0, outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' },
    xAxis: { type: 'category', data: across, position: 'top', axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: t.ink, fontSize: 13 } },
    yAxis: { type: 'category', data: down, inverse: true, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: t.ink, fontSize: 12.5 } },
    // By the logarithm: answers take from one to some hundred milliseconds.
    visualMap: { show: false, dimension: 3, min: Math.min(...cells.map((c) => c.value[3])), max: Math.max(...cells.map((c) => c.value[3])), inRange: { color: ['#d9efe6', '#fbe3a8', '#f2a07c'] } },
    series: [{ type: 'heatmap', data: cells, label: { show: true, color: '#101828', fontSize: 12.5, formatter: ({ value }) => String(value[2]) }, itemStyle: { borderColor: t.surface, borderWidth: 2, borderRadius: 4 } }],
  }),
  sankey: (t, { nodes, links }) => ({
    tooltip: { ...tip(t), trigger: 'item' },
    series: [{
      type: 'sankey', left: 0, right: 150, top: 8, bottom: 8, nodeGap: 12, draggable: false, emphasis: { focus: 'adjacency' },
      label: { color: t.ink, fontSize: 13 }, levels: [{ depth: 1, label: { width: 140, overflow: 'break' } }], lineStyle: { color: 'gradient', opacity: 0.3 }, links,
      data: nodes.map(({ kind, ...n }, i) => ({ ...n, itemStyle: { color: paintable(t, kind) ?? t.hue[i % 4] } })),
    }],
  }),
  /** How long this scan takes at every rate, up to what the operator allows. */
  rates: (t, { probes, rate, maxRate }) => {
    const rates = Array.from({ length: 49 }, (_, i) => 10 ** (1 + i / 8));
    const line = { silent: true, symbol: 'none' };
    return {
      tooltip: { ...tip(t), trigger: 'axis', formatter: ([{ value }]) => `${say('{1} a second', Math.round(value[0]).toLocaleString(lang))}<br>${time(value[1])}` },
      grid: { left: 0, right: 24, top: 30, bottom: 30, outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' },
      xAxis: { type: 'log', min: 10, max: 1e7, name: say('packets a second'), nameLocation: 'middle', nameGap: 28, nameTextStyle: { color: t.soft }, axisLabel: { color: t.soft, formatter: (v) => ({ 1e3: '1k', 1e4: '10k', 1e5: '100k', 1e6: '1M', 1e7: '10M' })[v] ?? v }, splitLine: { show: false } },
      yAxis: { type: 'log', axisLabel: { color: t.soft, formatter: time }, splitLine: { lineStyle: { color: t.line } } },
      series: [{
        type: 'line', showSymbol: false, data: rates.map((r) => [r, probes / r]), lineStyle: { width: 3, color: t.hue[0] }, itemStyle: { color: t.hue[0] },
        markLine: { ...line, data: [{ xAxis: rate, lineStyle: { color: t.ink, type: 'solid' }, label: { formatter: say('this scan'), color: t.ink } }] },
        markArea: { ...line, itemStyle: { color: t.hue[1], opacity: 0.12 }, label: { color: t.ink, position: 'insideTop' }, data: [[{ name: say('refused'), xAxis: Math.min(maxRate, 1e7) }, { xAxis: 1e7 }]] },
      }],
    };
  },
};

/** One chart in `box`; `show` draws it again for other rows or the other theme. */
export function map(box, kind, go) {
  const chart = ecInit(box);
  chart.on('click', ({ data }) => { if (data?.href) go(data.href); });
  return {
    show(rows, dark) {
      const t = themes[dark ? 'dark' : 'light'];
      chart.setOption({ animation: !matchMedia('(prefers-reduced-motion: reduce)').matches, textStyle: { fontFamily: getComputedStyle(box).fontFamily }, ...draw[kind](t, rows) }, { notMerge: true });
    },
  };
}
