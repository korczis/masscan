// 7. WebMCP: the open masscand page offers its tools to the browser's own agent. This plays the
// agent, in a Chrome that has WebMCP; `agent` is what runs inside the page.
import { chromium } from 'playwright-core';

const url = process.env.MASSCAND_URL ?? 'http://127.0.0.1:8642';
const scan = { range: ['10.0.0.0/30'], ports: '80,443', offline: true, wait: 1, ...JSON.parse(process.env.SCAN ?? '{}') };

async function agent(input) {
  let tool;
  const end = performance.now() + 20_000;
  while (!tool) { // the page offers its tools one by one, a moment after it has loaded
    if (performance.now() > end) throw new Error('the page does not offer the tool');
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    tool = (await document.modelContext.getTools()).find(({ name }) => name === 'masscan_scan_stream');
  }
  const answer = await document.modelContext.executeTool(tool, input, { signal: AbortSignal.timeout(60_000) });
  // A streaming tool answers what it saw on the way (`events`, `missed`) and the end (`result`).
  const { events, result, error } = JSON.parse(answer);
  return { tool: tool.name, events: events?.length, state: result?.job?.state ?? error.code };
}

const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-features=WebMCP'] });
const page = await browser.newPage();
await page.goto(url);
if (process.env.MASSCAND_TOKEN) {
  await page.getByLabel("The operator's token").fill(process.env.MASSCAND_TOKEN);
  await page.getByRole('button', { name: 'Use' }).click();
}
console.log(await page.evaluate(agent, scan));
await browser.close();
