// The figures of web/figures.mjs, drawn live through the one door to ECharts.
import { LineChart, ScatterChart } from 'echarts/charts';
import { LegendComponent, TitleComponent } from 'echarts/components';
import { use } from 'echarts/core';
import { ecInit } from '../../src/echarts.mjs';
import { figures, themes } from '../../figures.mjs';

use([LineChart, ScatterChart, LegendComponent, TitleComponent]);

export function show(box, name, matrix, bench) {
  const figure = figures(matrix, bench)[name];
  const chart = ecInit(box);
  let shown;
  const paint = (dark) => {
    shown = dark;
    const t = themes[dark ? 'dark' : 'light'];
    chart.setOption({
      animation: !matchMedia('(prefers-reduced-motion: reduce)').matches, textStyle: { fontFamily: getComputedStyle(box).fontFamily },
      tooltip: { trigger: name === 'throughput' ? 'item' : 'axis', axisPointer: { type: 'shadow' }, confine: true, backgroundColor: t.surface, borderColor: t.line, textStyle: { color: t.ink } },
      ...figure.draw(t, box.clientWidth < 640),
    }, { notMerge: true });
  };
  // The legend and the panels stand differently on a narrow screen.
  let narrow = box.clientWidth < 640;
  new ResizeObserver(() => { if (narrow !== box.clientWidth < 640) { narrow = !narrow; paint(shown); } }).observe(box);
  return { paint };
}
