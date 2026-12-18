// Records the session the site plays: runs the commands and the calls of web/site/demo.yaml against
// the real programs and writes docs/generated/demo.json. Nothing is transmitted.
//
//   node web/demo.mjs            record
//   node web/demo.mjs --check    refuse a recording that the programs no longer give
//   node web/demo.mjs --file F   the same for another file than docs/generated/demo.json
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { load as parse } from 'js-yaml';
import { stdio, usual } from './site/clients.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

/** The parts of an answer that `show` names, under their own names, so a reader sees what matters. */
export const pick = (answer, show) => (show ? Object.fromEntries(show.map((name) => [name.split('.').pop(), name.split('.').reduce((part, key) => part?.[key], answer) ?? null])) : answer);

/** What a client and the program say to each other for one call, line by line as it is sent. */
export function wire(run) {
  const asked = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'example', version: '1' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'masscan_targets_cidr', arguments: { range: ['10.20.0.0-10.20.0.5'] } } },
  ];
  const said = run(asked.map((a) => `${JSON.stringify(a)}\n`).join('')).trim().split('\n').map((line) => JSON.parse(line));
  return asked.flatMap((a) => [{ who: 'client', ...a }, ...said.filter((s) => a.id && s.id === a.id).map((s) => ({ who: 'server', ...s }))]);
}

/** Plays the scenes; `call(operation, input)` and `run(command)` answer for the programs. */
export async function record({ title, about, scenes }, { call, run }) {
  const steps = async (step) => {
    if (step.you) return [{ who: 'you', text: step.you }];
    if (step.claude) return [{ who: 'claude', text: step.claude }];
    if (step.shell) return [{ who: 'shell', text: step.shell }, { who: 'output', text: (step.run ? await run(step.shell) : step.prints).trim() }];
    const answer = await call(step.call, step.input ?? {});
    return [{ who: 'call', operation: step.call, text: `${step.call}(${step.input ? JSON.stringify(step.input) : ''})` }, { who: 'answer', text: JSON.stringify(pick(answer, step.show), null, 2) }];
  };
  const played = [];
  for (const scene of scenes) {
    const all = [];
    for (const step of scene.steps) all.push(...await steps(step));
    played.push({ title: scene.title, about: scene.about, steps: all });
  }
  return { title, about, scenes: played };
}

export const source = () => parse(readFileSync(join(root, 'web/site/demo.yaml'), 'utf8'));

/** The same over the programs in bin/, the calls through the official MCP client. */
export async function live() {
  const { operations } = JSON.parse(readFileSync(join(root, 'docs/generated/matrix.json'), 'utf8'));
  const state = mkdtempSync(join(tmpdir(), 'masscan-demo-'));
  // A state of its own: a server of the person who records, such as the one Claude Code started, keeps theirs.
  const env = { ...process.env, XDG_STATE_HOME: join(state, 'home'), PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}` };
  const client = new Client({ name: 'demo', version: '1' });
  try {
    await client.connect(new StdioClientTransport({ command: join(root, 'bin/masscan'), args: [...stdio(usual), '--state-dir', state], env, stderr: 'ignore' }));
    const played = await record(source(), {
      run: (command) => execFileSync('sh', ['-c', command], { env, encoding: 'utf8' }),
      call: async (id, input) => {
        const answer = await client.callTool({ name: operations.find((o) => o.id === id).mcp, arguments: input });
        return answer.structuredContent ?? JSON.parse(answer.content[0].text);
      },
    });
    return { ...played, wire: wire((input) => execFileSync(join(root, 'bin/masscan'), [...stdio(usual), '--state-dir', join(state, 'wire')], { input, env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] })) };
  } finally {
    await client.close();
    rmSync(state, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { check, file } = parseArgs({ options: { check: { type: 'boolean' }, file: { type: 'string', default: join(root, 'docs/generated/demo.json') } } }).values;
  const text = `${JSON.stringify(await live(), null, 1)}\n`;
  if (!check) writeFileSync(file, text);
  else if (readFileSync(file, 'utf8') !== text) { console.error('demo: the recording is not what the programs say now: node web/demo.mjs'); process.exit(1); }
  console.log('demo: every command and call answers as recorded');
}
