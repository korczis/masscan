// 6. MCP with the official TypeScript SDK: list the tools, plan, then scan with live progress.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const url = process.env.MASSCAND_URL ?? 'http://127.0.0.1:8080';
const scan = { range: ['10.0.0.0/30'], ports: '80,443', offline: true, wait: 1, ...JSON.parse(process.env.SCAN ?? '{}') };
const headers = { authorization: `Bearer ${process.env.MASSCAND_TOKEN ?? ''}` };

const client = new Client({ name: 'masscand-example', version: '1.0.0' });
await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', url), { requestInit: { headers } }));

const { tools } = await client.listTools();
console.log(tools.length, 'tools');

const { structuredContent: plan } = await client.callTool({ name: 'masscan_scan_plan', arguments: scan });
console.log(plan.probes, 'probes,', plan.admitted ? 'admitted' : plan.refusal);

const result = await client.callTool({ name: 'masscan_scan_stream', arguments: scan }, undefined, {
  onprogress: ({ progress, message }) => console.log('progress', progress, JSON.parse(message).type),
  resetTimeoutOnProgress: true,
});
if (result.isError) throw new Error(result.content[0].text);
console.log(result.structuredContent.job.state);
await client.close();
