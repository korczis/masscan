# Integrate

Start a server to try the examples. It transmits nothing without `--allow`, and every example scans
offline unless you set `SCAN`:

```sh
bin/masscan --api --mcp --webmcp
export MASSCAND_URL=http://127.0.0.1:8080      # MASSCAND_TOKEN too, if the server has one
```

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
<!-- end example 01-plan.sh -->

The answer has the merged targets, the number of probes, the time they take and whether the server
would admit the scan.

## 2. The command line

For a shell script or a cron job. No server runs: the command does the work itself, prints JSON and
ends with a status that says what went wrong.

<!-- begin example 02-command-line.sh -->
<!-- end example 02-command-line.sh -->

Options have masscan's own names and short forms. `--server URL` asks a running server instead;
`--json` gives the whole input at once. A command that scans on its own needs `--allow` like a server.

## 3. A job

For a scan that takes longer than a request should. `scan.start` answers at once with a job. The job
goes on when the caller disconnects, and its results stay after a restart of the server. An
`idempotency-key` makes it safe to send the request again when the answer was lost.

<!-- begin example 03-job.py -->
<!-- end example 03-job.py -->

## 4. Events with a cursor

For a caller that wants news without holding a connection open for hours. Each request waits until
there is something after `after`, and returns it with the next cursor. A caller that was away goes on
from the last cursor it kept and misses nothing that the server still has.

<!-- begin example 04-events.mjs -->
<!-- end example 04-events.mjs -->

## 5. A stream

For results as they are found. One request starts the scan and carries every record and the progress
as server-sent events. The scan belongs to that request: closing it cancels the scan.

<!-- begin example 05-stream.mjs -->
<!-- end example 05-stream.mjs -->

## 6. An MCP client

For an agent. The client lists the tools with their typed inputs and outputs, calls one, and hears the
progress of a long one while it waits.

<!-- begin example 06-mcp.mjs -->
<!-- end example 06-mcp.mjs -->

## 7. WebMCP

For the agent of a browser that has the page open. The page offers it the same tools, and a call goes
through the page like a click of its user.

<!-- begin example 07-webmcp.mjs -->
<!-- end example 07-webmcp.mjs -->

## HTTP

- The OpenAPI document is at `/openapi.json`; generate a client from it.
- `POST` bodies are `application/json`. `GET` inputs are query parameters. An unknown field is an error.
- Streams are server-sent events. A comment line every 15 seconds keeps proxies from closing them.

## MCP

Two transports, the same tools:

| Transport | Address |
|---|---|
| Streamable HTTP | `http://127.0.0.1:8080/mcp` |
| Standard input and output | the command `masscan --mcp --mcp-transport=stdio` |

For a client that reads a JSON configuration, to use a running service:

```json
{"mcpServers": {"masscan": {"type": "http", "url": "http://127.0.0.1:8080/mcp"}}}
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
claude mcp add --transport http masscan http://127.0.0.1:8080/mcp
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

## Typed clients

Everything is typed at the source, so a client can be generated and need not be written:

```sh
npx openapi-typescript http://127.0.0.1:8080/openapi.json -o masscan.d.ts
curl -s http://127.0.0.1:8080/schema.graphql > masscan.graphql
```

[`masscan.d.rhai`](../generated/masscan.d.rhai) is the same for scripts.

The server shows its own OpenAPI document in Swagger UI at `/swagger`, where *Try it out* sends real
requests under the same policy as everything else.
