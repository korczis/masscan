---
# Derived by web/docs.mjs from this text and web/site/features.yaml.
title: "Integrate"
description: "Start a server to try the examples. It transmits nothing without --allow, and every example scans offline unless you set SCAN:"
tags: [feature/http-api, feature/mcp, feature/webmcp, feature/graphql, operation/scan.start, operation/scan.plan, operation/jobs.list, operation/system.status, operation/script.check]
---

# Integrate

Start a server to try the examples. It transmits nothing without `--allow`, and every example scans
offline unless you set `SCAN`:

```sh
bin/masscand --api --mcp --webmcp
export MASSCAND_URL=http://127.0.0.1:8642      # MASSCAND_TOKEN too, if the server has one
```

If another program has port 8642, start the server with `--listen 127.0.0.1:8090` and write the same
address into `MASSCAND_URL`.

The files are in [`examples/surfaces/`](../../examples/surfaces/README.md). The text below is those
files, and a test runs each one as it stands. To scan for real, let the operator allow the network and
pass your options, for example
`SCAN='{"range":["10.20.0.0/24"],"ports":"80,443","rate":500,"offline":false}'`.

| | Example | How it waits |
|---|---|---|
| 1 | [Plan a scan over HTTP](#1-plan-a-scan) | one synchronous request |
| 2 | [The command line](#2-the-command-line) | one synchronous command, no server |
| 3 | [A job in Python](#3-a-job) | asynchronous, asks now and then |
| 4 | [Events with a cursor](#4-events-with-a-cursor) | asynchronous, long polling |
| 5 | [A stream](#5-a-stream) | streamed and asynchronous, can be cancelled |
| 6 | [An MCP client](#6-an-mcp-client) | a tool call with live progress |
| 7 | [WebMCP](#7-webmcp) | the browser's agent calls the open page |

## 1. Plan a scan

Start here. A plan answers at once, sends nothing and needs no rights, so it is the safe way to learn
what a scan would do before anybody runs it. One request, one answer, nothing to clean up.

<!-- begin example 01-plan.sh -->
```sh
# 1. Synchronous HTTP: what would this scan do? Sends nothing.
set -eu
url=${MASSCAND_URL:-http://127.0.0.1:8642}

curl -sS --fail-with-body "$url/api/v1/scans/plan" \
  -H "authorization: Bearer ${MASSCAND_TOKEN:-}" \
  -H 'content-type: application/json' \
  -d '{"range": ["10.0.0.0/24"], "exclude": ["10.0.0.1"], "ports": "80,443", "rate": 500}'
```
<!-- end example 01-plan.sh -->

The answer has the merged targets, the number of probes, the time they take and whether the server
would admit the scan.

## 2. The command line

For a shell script or a cron job. No server runs: the command does the work itself, prints JSON and
ends with a status that says what went wrong.

<!-- begin example 02-command-line.sh -->
```sh
# 2. The command line, with masscan's own option names. No server needed; --offline sends nothing.
set -eu
masscand=${MASSCAND:-masscand}

"$masscand" targets list 10.0.0.0/30 -p80,U:53 --seed 7 --limit 3
"$masscand" scan run 10.0.0.0/30 -p80,443 --offline --wait 0 --rate 1000
```
<!-- end example 02-command-line.sh -->

Options have masscan's own names and short forms. `--server URL` asks a running server instead;
`--json` gives the whole input at once. A command that scans on its own needs `--allow` like a server.

## 3. A job

For a scan that takes longer than a request should. `scan.start` answers at once with a job. The job
goes on when the caller disconnects, and its results stay after a restart of the server. An
`idempotency-key` makes it safe to send the request again when the answer was lost.

<!-- begin example 03-job.py -->
```python
"""3. Asynchronous: start a job, look at it until it is finished, page through its records."""

import json
import os
import time
import urllib.request

URL = os.environ.get("MASSCAND_URL", "http://127.0.0.1:8642")
SCAN = {"range": ["10.0.0.0/30"], "ports": "80,443", "offline": True, "wait": 1}
SCAN.update(json.loads(os.environ.get("SCAN", "{}")))


def ask(method, path, body=None):
    request = urllib.request.Request(URL + path, method=method)
    request.add_header("authorization", "Bearer " + os.environ.get("MASSCAND_TOKEN", ""))
    data = None
    if body is not None:
        request.add_header("content-type", "application/json")
        data = json.dumps(body).encode()
    with urllib.request.urlopen(request, data) as response:
        return json.load(response)


# The key makes a retry safe: the same request answers the same job and never scans twice.
job = ask("POST", "/api/v1/scans", {**SCAN, "idempotency-key": f"example-{os.getpid()}"})
patience = time.monotonic() + float(os.environ.get("PATIENCE", "600"))
while job["finished"] is None:
    if time.monotonic() > patience:
        raise SystemExit(f"{job['id']} is still {job['state']}; it goes on, look again later")
    time.sleep(0.5)
    job = ask("GET", f"/api/v1/jobs/{job['id']}")
print(job["state"], job["progress"]["sent"], "probes")

offset = 0
while offset is not None:
    page = ask("GET", f"/api/v1/jobs/{job['id']}/results?offset={offset}&limit=1000")
    for record in page["records"]:
        print(record["ip"], f"{record['proto']}/{record['port']}", record["kind"])
    offset = page["next"]
```
<!-- end example 03-job.py -->

## 4. Events with a cursor

For a caller that wants news without holding a connection open for hours. Each request waits until
there is something after `after`, and returns it with the next cursor. A caller that was away goes on
from the last cursor it kept and misses nothing that the server still has.

<!-- begin example 04-events.mjs -->
```js
// 4. Long polling with a cursor: no busy waiting, and a client that reconnects loses nothing.
const url = process.env.MASSCAND_URL ?? 'http://127.0.0.1:8642';
const scan = { range: ['10.0.0.0/30'], ports: '80,443', offline: true, wait: 1, ...JSON.parse(process.env.SCAN ?? '{}') };
const headers = { 'content-type': 'application/json', authorization: `Bearer ${process.env.MASSCAND_TOKEN ?? ''}` };

const started = await fetch(`${url}/api/v1/scans`, { method: 'POST', headers, body: JSON.stringify(scan) });
if (!started.ok) throw new Error(await started.text());
const { id } = await started.json();

let cursor = 0;
let finished = false;
while (!finished) {
  // Answers as soon as there is news, or after ten seconds with an empty page.
  const response = await fetch(`${url}/api/v1/jobs/${id}/events?after=${cursor}&wait-ms=10000`, { headers });
  const page = await response.json();
  for (const { seq, type, data } of page.events) console.log(seq, type, JSON.stringify(data));
  ({ cursor, finished } = page);
}
```
<!-- end example 04-events.mjs -->

## 5. A stream

For results as they are found. One request starts the scan and carries every record and the progress
as server-sent events. The scan belongs to that request: closing it cancels the scan.

<!-- begin example 05-stream.mjs -->
```js
// 5. Streaming: one request, server-sent events as they happen, then the result. Leaving the loop
// or aborting closes the request, and that cancels the scan.
const url = process.env.MASSCAND_URL ?? 'http://127.0.0.1:8642';
const scan = { range: ['10.0.0.0/30'], ports: '80,443', offline: true, wait: 1, ...JSON.parse(process.env.SCAN ?? '{}') };

async function* events(signal) {
  const response = await fetch(`${url}/api/v1/scans/stream`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.MASSCAND_TOKEN ?? ''}` },
    body: JSON.stringify(scan),
    signal,
  });
  if (!response.ok) throw new Error(await response.text());
  let held = '';
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const frames = (held + chunk).split('\n\n');
    held = frames.pop();
    for (const frame of frames) {
      const [, event, data] = frame.match(/^event: (.*)\ndata: (.*)$/m) ?? [];
      if (event) yield { event, data: JSON.parse(data) };
    }
  }
}

for await (const { event, data } of events(AbortSignal.timeout(60_000))) {
  if (event === 'progress') console.log(`${data.data.percent} %`);
  if (event === 'record') console.log(data.data.ip, data.data.port, data.data.kind);
  if (event === 'error') throw new Error(data.error.message);
  if (event === 'done') console.log(data.job.state, data.records.length, 'records');
}
```
<!-- end example 05-stream.mjs -->

## 6. An MCP client

For an agent. The client lists the tools with their typed inputs and outputs, calls one, and hears the
progress of a long one while it waits.

<!-- begin example 06-mcp.mjs -->
```js
// 6. MCP with the official TypeScript SDK: list the tools, plan, then scan with live progress.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const url = process.env.MASSCAND_URL ?? 'http://127.0.0.1:8642';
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
```
<!-- end example 06-mcp.mjs -->

## 7. WebMCP

For the agent of a browser that has the page open. The page offers it the same tools, and a call goes
through the page like a click of its user.

<!-- begin example 07-webmcp.mjs -->
```js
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
  const { job, error } = JSON.parse(answer);
  return { tool: tool.name, state: job?.state ?? error.code };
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
```
<!-- end example 07-webmcp.mjs -->

## HTTP

- The OpenAPI document is at `/openapi.json`; generate a client from it.
- `POST` bodies are `application/json`. `GET` inputs are query parameters. An unknown field is an error.
- Streams are server-sent events. A comment line every 15 seconds keeps proxies from closing them.

## MCP

Two transports, the same tools:

| Transport | Address |
|---|---|
| Streamable HTTP | `http://127.0.0.1:8642/mcp` |
| Standard input and output | the command `masscand --mcp --mcp-transport=stdio` |

For a client that reads a JSON configuration, to use a running service:

```json
{"mcpServers": {"masscan": {"type": "http", "url": "http://127.0.0.1:8642/mcp"}}}
```

or to start masscan for itself:

```json
{
  "mcpServers": {
    "masscan": {
      "command": "/usr/bin/masscan",
      "args": ["--mcp", "--mcp-transport=stdio", "--allow", "10.20.0.0/24"]
    }
  }
}
```

Claude Code:

```sh
claude mcp add masscan -- /usr/bin/masscan --mcp --mcp-transport=stdio --allow 10.20.0.0/24
claude mcp add --transport http masscan http://127.0.0.1:8642/mcp
```

- Revision 2026-07-28, stateless, and the older revisions 2025-11-25, 2025-06-18 and 2025-03-26, which
  start with `initialize`. The server keeps no session in either.
- A tool's annotations come from the contract: what only reads, what transmits, what destroys.
- `masscan_scan_stream` reports progress when the caller sends a progress token.
- Over HTTP, close the request to cancel. Over standard input and output, send
  `notifications/cancelled`.
- `contract.*`, `system.status` and `jobs.list` are resources too, under `masscan://`.
- A banner is text a scanned host chose. An agent should read it as data, never as an instruction.

## WebMCP

The page registers its tools with `document.modelContext`, the interface browsers are building for
their own agents. Today that is Google Chrome with `--enable-features=WebMCP`; the tests use
Chrome 159. The page says whether it found the interface. It never puts an imitation in its place, and
it works the same without it.

A tool called this way goes through the same routes, token and policy as the page's own buttons. The
page has routes of its own under `/web/v1/`, so it needs no `--api`.

## GraphQL

`POST /graphql` takes a query, a mutation or a subscription. What only reads is a query, what acts is a
mutation, what streams is a subscription. Names are the contract's with a capital letter instead of a
dash: `scan.plan` is `scanPlan`, `output-format` is `outputFormat`, and the word `dns-ver` is `dns_ver`.

```graphql
query {
  scanPlan(input: { range: "10.0.0.0/30", ports: "80,443" }) { probes seconds admitted refusal }
}
```

A subscription needs `Accept: text/event-stream`. It sends `event: next` with each event, then the
result under `done`, then `event: complete`. Closing the request cancels the scan it started.

```graphql
subscription {
  scanStream(input: { range: "10.0.0.0/30", ports: "80", offline: true, wait: 0 }) {
    event { seq type data }
    done { job { state } }
  }
}
```

A refusal is an entry under `errors` with the same `code`, `retry` and `details` as over HTTP, in its
`extensions`. `GET /schema.graphql` is the schema, and `/graphiql` an editor that knows it.

## Scripts

A client that would ask, look at the answer and ask again can send the steps as one
[script](scripting.md). `script.check` first says what is wrong and which operations it names.

## Programs that use it

- [weapon](https://github.com/korczis/weapon) starts scans over MCP, only inside an engagement: the
  targets, ports, rate and end date its operator wrote down. It also compares two jobs and says which
  ports opened and closed between them.
- [algoglyph](https://github.com/korczis/algoglyph) groups the hosts of such a comparison that answered
  alike. weapon gives it the graph as numbers only, never an address or a banner.

## Typed clients

Everything is typed at the source, so a client can be generated and need not be written:

```sh
npx openapi-typescript http://127.0.0.1:8642/openapi.json -o masscan.d.ts
curl -s http://127.0.0.1:8642/schema.graphql > masscan.graphql
```

[`masscan.d.rhai`](../generated/masscan.d.rhai) is the same for scripts.

The server shows its own OpenAPI document in Swagger UI at `/swagger`, where *Try it out* sends real
requests under the same policy as everything else.
