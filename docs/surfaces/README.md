---
# Derived by web/docs.mjs from this text and web/site/features.yaml.
title: "masscan over HTTP, MCP, WebMCP, GraphQL and one command line"
description: "masscand is the server this fork adds. It runs masscan as a separate process and gives every function of its command line five more doors. One contract describes the functions; the doors are derived from it."
operations: [script.run]
---

# masscan over HTTP, MCP, WebMCP, GraphQL and one command line

`masscand` is the server this fork adds. It runs masscan as a separate process and
gives every function of its command line five more doors. One contract describes the functions; the
doors are derived from it.

| Read | To |
|---|---|
| [fork.md](fork.md) | learn what this fork changes, and why |
| [install.md](install.md) | build and install it |
| [service.md](service.md) | choose what it serves, keep it running with systemd, stop it |
| [operate.md](operate.md) | allow a scope, set limits, give masscan its rights, find out what is wrong |
| [jobs.md](jobs.md) | follow a scan: states, events, cursors, cancelling, resuming, errors |
| [websocket.md](websocket.md) | call every operation, and subscribe in GraphQL, over a WebSocket |
| [scripting.md](scripting.md) | do several steps in one request, and use the editor |
| [bpf.md](bpf.md) | keep packets that are no answer out of a scan |
| [capture.md](capture.md) | watch traffic without sending any: replay, filters, stages, the event stream, replacing a handler while it runs |
| [handlers.md](handlers.md) | write, check, install and replace a handler; the six shipped packages |
| [proofs](../../proofs/README.md) | see what is proved about the packet runtime, what runs the proved code, and what is trusted |
| [agents.md](agents.md) | use it from Claude Code, another MCP client or the browser's agent |
| [integrate.md](integrate.md) | connect a program, an agent or a browser; seven tested examples |
| [paper.md](paper.md) | read the design as a technical report: the problem, the method, the measurements, the limits |
| [verification.md](verification.md) | see what is tested, what is not, and what it costs |
| [operations](../generated/operations.md), [options](../generated/options.md), [switches](../generated/switches.md) | look one up |

Machine-readable: [openapi.json](../generated/openapi.json), [mcp-tools.json](../generated/mcp-tools.json),
[webmcp.json](../generated/webmcp.json), [schema.graphql](../generated/schema.graphql),
[matrix.json](../generated/matrix.json), [masscan.d.rhai](../generated/masscan.d.rhai),
[server-config.schema.json](../generated/server-config.schema.json).

## How it fits together

```mermaid
flowchart LR
  C["contract<br>.ai/repo/surface/"] --> D["masscand<br>derives every surface"]
  D --> H["HTTP API<br>+ Swagger UI"]
  D --> M["MCP<br>/mcp and stdio"]
  D --> G["GraphQL<br>+ GraphiQL"]
  D --> P["web page"]
  D --> L["command line"]
  P --> W["WebMCP<br>the browser's agent"]
  H & M & G & P & L --> E["one engine<br>policy, plan, jobs"]
  W --> P
  R["script<br>Rhai"] -->|"every operation"| E
  E -->|"script.run"| R
  E -->|"-c plan.conf"| X["masscan<br>separate process"]
  X -->|"ndjson, status"| E
```

- **One contract.** `options.yaml` holds every name masscan parses, `operations.yaml` every
  operation, `switches.yaml` what only the operator sets. A test reads masscan's C source again and
  fails when a name is missing from the contract.
- **One engine.** Each operation has one handler behind one policy. A surface only carries a request
  in and an answer out, so none of them can allow what another refuses.
- **A script is one more caller.** Its functions are the operations, so it passes the same policy.
- **masscan decides what it understood.** A plan is written as a configuration file, masscan prints
  it back with `--echo`, and the policy judges that, not the caller's words.
- **Two processes.** The server that listens on the network needs no privilege. Only masscan sends
  raw packets.
