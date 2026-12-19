// The one door to ECharts: only what the page draws, always described, always the right size.
import { BarChart, CustomChart } from 'echarts/charts';
import { AriaComponent, DataZoomInsideComponent, GridComponent, TooltipComponent } from 'echarts/components';
import { init, use } from 'echarts/core';
import { SVGRenderer } from 'echarts/renderers';

use([BarChart, CustomChart, AriaComponent, DataZoomInsideComponent, GridComponent, TooltipComponent, SVGRenderer]);

export function ecInit(box) {
  const chart = init(box, null, { renderer: 'svg' });
  new ResizeObserver(() => chart.resize()).observe(box);
  return chart;
}
