// The ways into one running masscand, as their clients use them: HTTP, MCP over HTTP and over
// standard streams (the official SDK), native WebMCP in Chrome, GraphQL and the command line.
// `used` keeps every parameter that a door carried and the server answered without a refusal.
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { graphql } from '../../web/src/webmcp.js';
import { browser, load, masscand, offered, root } from '../web/harness.mjs';

const sdk = (path) => import(pathToFileURL(load.resolve(`@modelcontextprotocol/sdk/${path}`)));
const { Client } = await sdk('client/index.js');
const { StreamableHTTPClientTransport } = await sdk('client/streamableHttp.js');
const { StdioClientTransport } = await sdk('client/stdio.js');
const run = promisify(execFile);
const json = { 'content-type': 'application/json' };

export const { tools } = JSON.parse(readFileSync(join(root, 'docs/generated/webmcp.json'), 'utf8'));
export const tool = (id) => tools.find((t) => t.route.id === id);

/** Runs masscand with arguments; a refusal is an answer, so its text comes back too. */
export async function program(...args) {
  try {
    return (await run(masscand, args, { maxBuffer: 1 << 26 })).stdout;
  } catch (error) {
    if (!error.stderr) throw error;
    return error.stderr;
  }
}

/** The last event of a stream, which holds the answer. */
const ended = (text, back = 1) => JSON.parse(text.trim().split('\n\n').at(-back).match(/^data: (.*)$/m)[1]);

/** An MCP client of its own; with `args` it starts a masscand that speaks over standard streams. */
export async function agent(url, args) {
  const client = new Client({ name: 'tests', version: '1' });
  await client.connect(args ? new StdioClientTransport({ command: masscand, args: ['--mcp', '--mcp-transport=stdio', ...args] }) : new StreamableHTTPClientTransport(new URL('/mcp', url)));
  return client;
}

/**
 * What `used` does not show: an operation no answered call reached over a surface, also one that takes
 * nothing, and a parameter none carried. `shown` is [operation, its parameters]; `whole` are the
 * surfaces that have to carry every parameter.
 */
export function left(shown, used, surfaces, whole = surfaces) {
  return surfaces.flatMap((surface) => shown.flatMap(([id, names]) => {
    const seen = used[surface]?.[id];
    if (!seen) return [`${id} was not called over ${surface}`];
    return whole.includes(surface) ? names.filter((n) => !seen.has(n)).map((n) => `${id} ${n} over ${surface}`) : [];
  }));
}

/** Opens every door of `server`. `standard` are the arguments of the masscand behind standard streams. */
export async function doors(server, { standard } = {}) {
  const chrome = await browser();
  const page = await chrome.newPage();
  await page.goto(server.url);
  await offered(page, tools.length);
  const client = await agent(server.url);
  const child = standard && await agent(null, standard);
  const used = {};

  const overMcp = (to) => async ({ name }, input) => {
    const { structuredContent, content } = await to.callTool({ name, arguments: input }, undefined, { timeout: 120_000 });
    return structuredContent ?? JSON.parse(content[0].text);
  };
  const ways = {
    async http({ route }, input) {
      const rest = { ...input };
      const path = route.path.replace(/\{(.+?)\}/g, (_, k) => { const v = rest[k]; delete rest[k]; return encodeURIComponent(v); });
      const response = route.method === 'POST'
        ? await fetch(server.url + path, { method: 'POST', headers: json, body: JSON.stringify(rest) })
        : await fetch(`${server.url}${path}?${new URLSearchParams(rest)}`, { method: route.method });
      return route.mode !== 'stream' || !response.ok ? response.json() : ended(await response.text());
    },
    mcp: overMcp(client),
    async webmcp({ name, route }, input) {
      const answer = await page.evaluate(async ([n, i]) => {
        const found = (await document.modelContext.getTools()).find((t) => t.name === n);
        return JSON.parse(await document.modelContext.executeTool(found, i));
      }, [name, input]);
      if (route.mode !== 'stream' || answer.error) return answer;
      // A streaming tool tells an agent what it saw on the way, then the end; the end is what the
      // other surfaces answer. What it saw is in order and whole, or says how much it missed.
      const seqs = answer.events.map((e) => e.seq);
      if (seqs.some((seq, i) => i > 0 && seq !== seqs[i - 1] + 1)) throw new Error(`${name}: events out of order: ${seqs}`);
      if (answer.missed < 0 || (answer.missed === 0 && seqs.length && seqs[0] !== 1 && !('after' in input || 'cursor' in input))) throw new Error(`${name}: events lost: ${seqs}`);
      return answer.result;
    },
    async graphql(of, input) {
      const stream = of.route.mode === 'stream';
      const response = await fetch(`${server.url}/graphql`, { method: 'POST', headers: { ...json, accept: stream ? 'text/event-stream' : 'application/json' }, body: JSON.stringify(graphql(of, input)) });
      const { data, errors } = stream ? ended(await response.text(), 2) : await response.json();
      if (errors) return { error: { message: errors[0].message, ...errors[0].extensions } };
      const [answer] = Object.values(data);
      return stream ? answer.done : answer;
    },
    async cli({ route }, input) {
      const [group, name] = route.id.split('.');
      const said = await program(group, name.replaceAll('_', '-'), '--server', server.url, '--json', JSON.stringify(input));
      return JSON.parse(route.mode === 'stream' ? said.trim().split('\n').pop() : said);
    },
    ...(child ? { stdio: overMcp(child) } : {}),
  };
  const surfaces = Object.fromEntries(Object.entries(ways).map(([name, way]) => [name, async (of, input) => {
    const answer = await way(of, input);
    if (!answer.error || answer.state) {
      const seen = (used[name] ??= {})[of.route.id] ??= new Set();
      Object.keys(input).forEach((k) => seen.add(k));
    }
    return answer;
  }]));
  return {
    surfaces, used, client, child, page,
    close: async () => { await child?.close(); await client.close(); await chrome.close(); },
  };
}
