---
# Derived by web/docs.mjs from this text and web/site/features.yaml.
title: "The fork"
description: "masscan is a port scanner you start in a terminal. This fork keeps it as it is and adds a typed server in front of it, so that a program, an agent or a browser can use all of it safely."
tags: [feature/one-contract, operation/scan.plan]
---

# The fork

masscan is a port scanner you start in a terminal. This fork keeps it as it is and adds a typed
server in front of it, so that a program, an agent or a browser can use all of it safely.

## Why

- **Programs and agents had to guess.** They built a command line from text, read text back, and could
  not tell a refused option from an empty result: masscan exits with 0 after some errors.
- **Raw packets need rights.** Whatever scans has to be allowed to send them. A web service or an agent
  should not be.
- **A scan needs a limit the caller cannot change.** masscan does what it is told. Someone has to say
  which network, how fast and how long, before anyone asks.
- **Hand-written wrappers fall behind.** They cover the options their author used. Here the list is
  checked against masscan's own source, and a missing option fails the build.

## What is different

| | masscan | This fork |
|---|---|---|
| Ways in | command line, configuration file | the same, and HTTP, MCP, WebMCP, GraphQL, a web page and a second command line |
| Options | text, checked while it starts | typed, with ranges and examples, refused before anything starts |
| Who may scan what | whoever can start it | an allowed network, rate and budget set by the operator |
| A long scan | a process in a terminal | a job with states, events, a cursor, cancelling and resuming |
| Results | files and text in seven formats | typed records, page by page or as a stream, and the same seven formats |
| Errors | a line of text, sometimes with exit code 0 | a code, the words, whether to try again, and the details |
| Work of several steps | a shell script that reads text | a script in one request, with every operation as a typed function |
| Packet filter | `--bpf`, ignored without PF_RING | applied with libpcap; written, checked and explained by the server |
| Rights | the caller's process sends packets | only masscan sends packets; the server has no rights |
| Documentation | a manual page | OpenAPI with Swagger UI, GraphiQL, and a page for every operation and option |

How masscan scans is unchanged, and `make` without Rust builds it as before. The C code changed where it
had defects, and where `--bpf` is now applied.

### Defects of masscan fixed here

Calling every parameter on a real network, and counting the probes that were sent, found these:

| Option | Before | Now |
|---|---|---|
| `--retries N` | (N+1)² probes to each port | N+1 |
| `--resume-count`, `--shard` | a part that reached past the end of the range never ended | it ends with the range |
| `--resume-index` with a shard | a paused shard went on from the wrong place | it goes on where it stopped |
| `--pcap-payloads` | aborted | reads the file |
| `--vuln ntp-monlist` | refused without `--ports`, and with them nothing was sent | knows its own port and sends its packet |
| `--hello smbv1` | changed nothing, the hello was the default one | asks for SMBv1 alone |
| `--hello-timeout` | ignored, always 2 seconds | the time you give |
| `--banners` on Linux | on a quiet network the timers of a connection waited for the next packet | they run ten times a second |
| answers in a burst on Linux | beyond 32 waiting packets they were lost, on an interface with offloading | about 500 can wait |
| the status line | counted places in the range | counts probes |

`tests/sanitize.sh` counts the probes of offline scans, and `tests/lan/endpoints.test.mjs` those of real ones.

## Before and after

Without the fork, whoever wants a scan holds the right to send packets, and reads text back:

```mermaid
flowchart LR
  P["program or agent<br>builds a command line"] -->|"sh -c"| M["masscan<br>rights to send"]
  M -->|"any address"| N["networks<br>whatever was typed"]
  M -.->|"text, exit code 0"| P
```

With it, the caller has a typed interface and no rights, and the operator's limits stand between the two:

```mermaid
flowchart LR
  P["program, agent or browser<br>typed input"] -->|"HTTP, MCP, WebMCP, GraphQL"| D["masscand<br>no rights"]
  D --> O["policy<br>network, rate, budget"]
  O -->|"inside"| M["masscan<br>rights to send"]
  O -.->|"outside"| X["refused<br>code and reason"]
  M --> N["networks<br>only what is allowed"]
  M -->|"records"| J["job<br>events, files"]
  J --> P
```

## Features

<!-- begin features -->
| Feature | What it gives you |
|---|---|
| [One contract](https://korczis.github.io/masscan/features/one-contract/) | Every option, operation and operator switch is described in one place, and routes, tools, types, forms and reference pages are derived from it. |
| [HTTP API](https://korczis.github.io/masscan/features/http-api/) | A route for every operation, described by OpenAPI 3.1 and shown in Swagger UI, with server-sent events for whatever streams. |
| [MCP for agents](https://korczis.github.io/masscan/features/mcp/) | An MCP server over HTTP or standard streams, with one typed tool for each operation and annotations that say what each may do. |
| [WebMCP and a web page](https://korczis.github.io/masscan/features/webmcp/) | The server's web page has a form for every operation, and it offers the same operations as tools to the agent built into the browser. |
| [GraphQL](https://korczis.github.io/masscan/features/graphql/) | One typed schema in which reading is a query, acting is a mutation and streaming is a subscription, with GraphiQL to explore it. |
| [A scope no caller can widen](https://korczis.github.io/masscan/features/scope/) | Networks, rate, number of probes, duration and jobs are limits set when the server starts, and every request is judged by them. |
| [Plans](https://korczis.github.io/masscan/features/plans/) | A plan says how many probes a scan sends, how long that takes at least and whether the server would admit it, without sending a packet. |
| [Jobs and streams](https://korczis.github.io/masscan/features/jobs/) | A scan is a job with states, numbered events and records, which can be followed, cancelled and resumed over any surface. |
| [Typed results](https://korczis.github.io/masscan/features/results/) | Findings arrive as typed records, and a saved scan converts to each of masscan's own formats. |
| [Results you can walk](https://korczis.github.io/masscan/features/tree/) | The server's page shows what scans found as one tree, and every network, scan, address, port, operation and option in it leads to a page of its own. |
| [Two processes](https://korczis.github.io/masscan/features/separation/) | The server runs without privilege and starts masscan as a separate process, the only one that sends raw packets. |
| [One service](https://korczis.github.io/masscan/features/service/) | One foreground process serves the surfaces you choose on one address, stops without losing a scan, and prints its own systemd unit. |
| [Scripts](https://korczis.github.io/masscan/features/scripts/) | Work of several steps runs in one request, in a small language whose functions are the operations. |
| [Packet filters](https://korczis.github.io/masscan/features/packet-filters/) | The server writes the filter that lets only the answers to a scan through, shows what it does to a packet, and masscan applies it. |
| [The editor](https://korczis.github.io/masscan/features/editor/) | The server's page has an editor for scripts and packet filters, which completes what is typed, marks mistakes and draws what happened. |
| [One kind of error](https://korczis.github.io/masscan/features/errors/) | Every surface reports a refusal or a failure in the same way, with a code, a message, whether to try again, and the details. |
| [Proof, not promises](https://korczis.github.io/masscan/features/proof/) | Tests, coverage, benchmarks and a real scan run for every change, and this site is built from their results or not at all. |
<!-- end features -->

## How it works

```mermaid
flowchart TB
  C["contract<br>options, operations, switches"] --> S["surfaces<br>HTTP, MCP, WebMCP, GraphQL, command line"]
  C --> D["documents<br>OpenAPI, schema, reference, this site"]
  S --> P["plan<br>masscan says what it understood"]
  P --> O["policy<br>network, rate, budget"]
  O --> X["masscan<br>the only process that sends"]
  X --> J["job<br>events, records, files"]
  J --> S
```

A request becomes packets only at the end of a road with three places to be stopped:

```mermaid
flowchart LR
  R["request<br>any surface"] --> T["types<br>from the contract"]
  T -->|"fits"| C["plan.conf<br>written by the server"]
  T -.->|"does not fit"| I["refused<br>invalid_input"]
  C --> E["masscan --echo<br>what it understood"]
  E --> P["policy<br>judges that answer"]
  P -->|"inside"| J["job<br>queued, then running"]
  P -.->|"outside"| S["refused<br>scope_denied"]
  J --> M["masscan<br>sends the packets"]
  M -->|"records, progress"| V["events<br>numbered, kept"]
  V --> A["answer<br>waited for, streamed or asked for"]
```

1. A request arrives on any surface and is checked against the types of the contract.
2. The server writes a configuration file that holds only what was asked for, and masscan prints back
   what it understood.
3. The policy judges that answer, not the words of the request.
4. masscan runs as a separate process. Its records become typed events of a [job](jobs.md).

The [paper](paper.md) explains why it is built this way and what it costs.

## Use it

```sh
make -j4 && make surfaces
bin/masscand --api --mcp --webmcp --allow 10.20.0.0/24 --max-rate 1000
```

Then open the page, let [an agent](agents.md) use it, or call `scan.plan` from a program. [Install](install.md), [operate](operate.md) and
[integrate](integrate.md) have the rest.
