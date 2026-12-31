<!-- begin picture banner -->
<p align="center">
<a href="https://korczis.github.io/masscan/order/">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/banner-dark.svg">
  <img alt="masscan: the Internet-scale port scanner, with a server in front. Behind it a field of probes in the order masscan sends them" src="docs/figures/banner-light.svg" width="100%">
</picture>
</a>
</p>
<!-- end picture banner -->

<div align="center">

[![unittests](https://github.com/korczis/masscan/actions/workflows/unittests.yml/badge.svg?branch=master)](https://github.com/korczis/masscan/actions/workflows/unittests.yml/?branch=master)
[![surfaces](https://github.com/korczis/masscan/actions/workflows/surfaces.yml/badge.svg?branch=master)](https://github.com/korczis/masscan/actions/workflows/surfaces.yml/?branch=master)
[![production](https://github.com/korczis/masscan/actions/workflows/production.yml/badge.svg)](https://github.com/korczis/masscan/actions/workflows/production.yml)
[![site](https://img.shields.io/website?url=https%3A%2F%2Fkorczis.github.io%2Fmasscan%2F&label=site)](https://korczis.github.io/masscan/)
<br>
[![OpenAPI 3.1](https://img.shields.io/badge/API-OpenAPI%203.1-1c64f2?logo=openapiinitiative&logoColor=white)](https://korczis.github.io/masscan/swagger/)
[![GraphQL](https://img.shields.io/badge/API-GraphQL-e10098?logo=graphql&logoColor=white)](https://korczis.github.io/masscan/graphiql/)
[![MCP and WebMCP](https://img.shields.io/badge/agents-MCP%20%2B%20WebMCP-6250d6?logo=modelcontextprotocol&logoColor=white)](docs/surfaces/agents.md)
[![Licence: AGPL v3](https://img.shields.io/badge/licence-AGPL%20v3-6b7280)](LICENSE)
[![Supervised by Majordomus](https://img.shields.io/badge/supervised%20by-Majordomus-5b8cff)](https://majordomus.dev)

[**Website**](https://korczis.github.io/masscan/) ·
[**Tutorial**](https://korczis.github.io/masscan/tutorial/) ·
[**In Claude Code**](https://korczis.github.io/masscan/claude/) ·
[**Plan a scan**](https://korczis.github.io/masscan/plan/) ·
[**Documents**](docs/surfaces/README.md) ·
[**Wiki**](https://github.com/korczis/masscan/wiki)

[Install](#install-it) · [Why](#why-it-exists) · [Use cases](#what-people-ask-it) ·
[How it works](#how-it-works) · [Live](#see-it-live) · [Build on it](#build-on-it) ·
[Proof](#proof) · [Limits](#limits)

</div>

# masscan, with a server in front

**Your agent may ask for any scan. You decide which one leaves the machine.**

[masscan](https://github.com/robertdavidgraham/masscan) can scan the whole Internet in under five
minutes, at ten million packets a second, and it does what its command line says. This fork puts a typed
server in front of it, for programs, agents and browsers, and leaves how masscan scans unchanged.
Nothing is sent to a network its operator has not named.

<!-- begin summary -->
**38 operations**, each on **5 surfaces**; all **149 options** of masscan have their place: 84 are typed inputs, 17 became operations, 18 belong to the operator, and 30 are refused or have no effect in masscan itself, each with its reason.
<!-- end summary -->

<!-- begin picture terminal -->
<p align="center">
<a href="https://korczis.github.io/masscan/claude/">
<picture>
  <source media="(max-width: 600px)" srcset="docs/figures/terminal-narrow.svg">
  <img alt="Claude Code and masscan, from the installation to a refusal. An example. Its commands, calls and answers come from the real programs; the sentences of the person and of Claude are written. Nothing was transmitted." src="docs/figures/terminal-wide.svg" width="100%">
</picture>
</a>
</p>
<!-- end picture terminal -->

<div align="center"><sub>Commands, calls and answers are recorded from the real programs; the sentences of
the person and of Claude are written. Nothing was transmitted.
<a href="https://korczis.github.io/masscan/claude/">Replay it at your own pace</a>.</sub></div>

## Install it

*One command. It needs no root.*

```sh
curl -fsSL https://korczis.github.io/masscan/install.sh | sh -s -- --claude --allow 10.20.0.0/24
```

[The script](scripts/install.sh) builds `masscan` and `masscand` from source into `~/.local`, without root,
and connects Claude Code to them, allowed to scan the one network you name. Leave out `--claude` to get
only the programs. It needs a C compiler and Rust. [More ways to install](docs/surfaces/install.md), and
the configuration of [other clients](examples/clients/README.md).

> [!IMPORTANT]
> Scan only networks you are authorised to scan. The server enforces the scope you give it. It cannot know
> whether you had the right to give it.

## The first minute

*Ask first. Asking costs nothing.*

Start the server, then open <http://127.0.0.1:8642>:

```sh
masscand --api --mcp --webmcp --allow 10.20.0.0/24 --max-rate 1000
```

Ask what a scan would do. This sends nothing, with or without a server:

```sh
masscand scan plan 10.20.0.0/24 -p80,443 --rate 500 --allow 10.20.0.0/24
```

Ask the server the same over HTTP:

```sh
curl -sS http://127.0.0.1:8642/api/v1/scans/plan -H 'content-type: application/json' \
  -d '{"range": ["10.20.0.0/24"], "ports": "80,443", "rate": 500}'
```

The answer says how many probes it takes, how long at least, and whether the server would admit it. To
run it, send the same body to `/api/v1/scans/stream`, or ask your agent.

## Why it exists

*A tool that obeys everyone is not a tool for agents.*

**One of the fastest port scanners there is has one interface: a line of text.** Whoever may start it may scan
anything. A program has to build that line from strings, and guess from text what went wrong. An agent has
to do the same, and hold the right to send raw packets while it does.

That is not an integration. That is trust without a limit.

So the fork separates the one who asks from the one who decides:

- **The caller asks**, in types, over whichever surface it speaks. It holds no right to send anything.
- **The operator decides**, once, when the server starts: which network, how fast, how much.
- **masscan sends.** Nothing else does.

| | masscan | This fork |
|---|---|---|
| **Ways in** | command line, configuration file | the same, and HTTP, MCP, WebMCP, GraphQL and a web page |
| **Options** | text | typed, with ranges and examples, refused before anything starts |
| **Who may scan what** | whoever can start it | a network, a rate and a budget set by the operator |
| **A long scan** | a process in a terminal | a job with events, cancelling and resuming |
| **Who sends packets** | masscan | masscan, and nothing else |
| **Work of several steps** | a shell script around it | a [script](docs/surfaces/scripting.md) in one request, with its caller's rights |
| **`--bpf`** | ignored without PF_RING | applied with libpcap, and the server [writes the filter](docs/surfaces/bpf.md) |

[The fork](docs/surfaces/fork.md) has the reasons and the whole comparison, and the
[paper](docs/surfaces/paper.md) says what it costs.

## What people ask it

*You ask a question. You get a plan before you get a packet.*

<!-- begin use cases -->
| You want to know | What the agent does | It calls | Packets |
|---|---|---|---|
| **Set it up for me** | For an agent that does not have the tools yet. It installs, registers and checks them. | [`system.status`](https://korczis.github.io/masscan/operations/system.status/) [`scan.plan`](https://korczis.github.io/masscan/operations/scan.plan/) | none |
| **What answers on my network?** | A plan first, then a small scan, then a table. | [`system.status`](https://korczis.github.io/masscan/operations/system.status/) [`scan.plan`](https://korczis.github.io/masscan/operations/scan.plan/) [`scan.stream`](https://korczis.github.io/masscan/operations/scan.stream/) [`jobs.results`](https://korczis.github.io/masscan/operations/jobs.results/) | only after your yes |
| **What changed since last time?** | Two jobs compared, without sending anything. | [`jobs.list`](https://korczis.github.io/masscan/operations/jobs.list/) [`jobs.results`](https://korczis.github.io/masscan/operations/jobs.results/) | none |
| **How long would it take?** | Plans at several rates, without sending anything. | [`scan.plan`](https://korczis.github.io/masscan/operations/scan.plan/) [`targets.cidr`](https://korczis.github.io/masscan/operations/targets.cidr/) | none |
| **Continue where it stopped** | Finds an interrupted job and resumes it. | [`jobs.list`](https://korczis.github.io/masscan/operations/jobs.list/) [`jobs.get`](https://korczis.github.io/masscan/operations/jobs.get/) [`scan.resume`](https://korczis.github.io/masscan/operations/scan.resume/) [`jobs.stream`](https://korczis.github.io/masscan/operations/jobs.stream/) | only after your yes |
| **Explain this configuration** | Reads an old masscan configuration and says what it does. | [`config.parse`](https://korczis.github.io/masscan/operations/config.parse/) [`scan.plan`](https://korczis.github.io/masscan/operations/scan.plan/) | none |
| **Standing rules for the agent** | Put this into CLAUDE.md or AGENTS.md of the project. | [`system.status`](https://korczis.github.io/masscan/operations/system.status/) [`scan.plan`](https://korczis.github.io/masscan/operations/scan.plan/) | none |
<!-- end use cases -->

Each is a prompt to copy, whole, in [Use it from an agent](docs/surfaces/agents.md).

## How it works

*No caller can widen what the operator allowed. On any surface.*

<!-- begin picture map -->
<p align="center">
<a href="https://korczis.github.io/masscan/graph/">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/map-dark.svg">
  <img alt="Diagram: agents, browsers, programs and terminals reach masscand over HTTP, MCP, WebMCP, GraphQL, Command line. It checks --allow, --max-rate, --max-packets, --max-duration, --max-jobs, --max-output, then refuses and says why, or hands a plan to masscan, which alone sends packets" src="docs/figures/map-light.svg" width="100%">
</picture>
</a>
</p>
<!-- end picture map -->

The same, as it happens in time:

```mermaid
sequenceDiagram
  participant C as Caller
  participant S as masscand
  participant M as masscan
  C->>S: scan a network
  alt outside --allow
    S-->>C: refused, and why
  else inside
    S->>M: a checked plan
    Note over M: sends packets
    M-->>S: records
    S-->>C: typed events
  end
```

masscand has no privilege, and it starts masscan with arguments, never through a shell.
[operate.md](docs/surfaces/operate.md) has tokens, limits and the rights masscan needs, and
[service.md](docs/surfaces/service.md) keeps it running with systemd.

### Every option has its place

The build fails when one has none:

<!-- begin figure options -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/options-dark.svg">
  <img alt="Bar chart: how the 149 options of masscan are reached, by group" src="docs/figures/options-light.svg" width="100%">
</picture>
<!-- end figure options -->

## What is in it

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

<details>
<summary><b>Every operation, on every surface</b></summary>

<!-- begin operations -->
| Operation | HTTP | MCP and WebMCP tool | GraphQL | Command |
|---|---|---|---|---|
| [`scan.run`](https://korczis.github.io/masscan/operations/scan.run/) | `POST /api/v1/scans/run` | `masscan_scan_run` | `mutation scanRun` | `masscand scan run` |
| [`scan.start`](https://korczis.github.io/masscan/operations/scan.start/) | `POST /api/v1/scans` | `masscan_scan_start` | `mutation scanStart` | `masscand scan start` |
| [`scan.stream`](https://korczis.github.io/masscan/operations/scan.stream/) | `POST /api/v1/scans/stream` | `masscan_scan_stream` | `subscription scanStream` | `masscand scan stream` |
| [`scan.plan`](https://korczis.github.io/masscan/operations/scan.plan/) | `POST /api/v1/scans/plan` | `masscan_scan_plan` | `query scanPlan` | `masscand scan plan` |
| [`scan.resume`](https://korczis.github.io/masscan/operations/scan.resume/) | `POST /api/v1/jobs/{job}/resume` | `masscan_scan_resume` | `mutation scanResume` | `masscand scan resume` |
| [`targets.list`](https://korczis.github.io/masscan/operations/targets.list/) | `POST /api/v1/targets/list` | `masscan_targets_list` | `query targetsList` | `masscand targets list` |
| [`targets.ranges`](https://korczis.github.io/masscan/operations/targets.ranges/) | `POST /api/v1/targets/ranges` | `masscan_targets_ranges` | `query targetsRanges` | `masscand targets ranges` |
| [`targets.cidr`](https://korczis.github.io/masscan/operations/targets.cidr/) | `POST /api/v1/targets/cidr` | `masscan_targets_cidr` | `query targetsCidr` | `masscand targets cidr` |
| [`config.echo`](https://korczis.github.io/masscan/operations/config.echo/) | `POST /api/v1/config/echo` | `masscan_config_echo` | `query configEcho` | `masscand config echo` |
| [`config.parse`](https://korczis.github.io/masscan/operations/config.parse/) | `POST /api/v1/config/parse` | `masscan_config_parse` | `query configParse` | `masscand config parse` |
| [`results.convert`](https://korczis.github.io/masscan/operations/results.convert/) | `POST /api/v1/results/convert` | `masscan_results_convert` | `query resultsConvert` | `masscand results convert` |
| [`jobs.list`](https://korczis.github.io/masscan/operations/jobs.list/) | `GET /api/v1/jobs` | `masscan_jobs_list` | `query jobsList` | `masscand jobs list` |
| [`jobs.get`](https://korczis.github.io/masscan/operations/jobs.get/) | `GET /api/v1/jobs/{job}` | `masscan_jobs_get` | `query jobsGet` | `masscand jobs get` |
| [`jobs.results`](https://korczis.github.io/masscan/operations/jobs.results/) | `GET /api/v1/jobs/{job}/results` | `masscan_jobs_results` | `query jobsResults` | `masscand jobs results` |
| [`jobs.events`](https://korczis.github.io/masscan/operations/jobs.events/) | `GET /api/v1/jobs/{job}/events` | `masscan_jobs_events` | `query jobsEvents` | `masscand jobs events` |
| [`jobs.stream`](https://korczis.github.io/masscan/operations/jobs.stream/) | `GET /api/v1/jobs/{job}/stream` | `masscan_jobs_stream` | `subscription jobsStream` | `masscand jobs stream` |
| [`jobs.artifact`](https://korczis.github.io/masscan/operations/jobs.artifact/) | `GET /api/v1/jobs/{job}/artifacts/{name}` | `masscan_jobs_artifact` | `query jobsArtifact` | `masscand jobs artifact` |
| [`jobs.cancel`](https://korczis.github.io/masscan/operations/jobs.cancel/) | `POST /api/v1/jobs/{job}/cancel` | `masscan_jobs_cancel` | `mutation jobsCancel` | `masscand jobs cancel` |
| [`jobs.delete`](https://korczis.github.io/masscan/operations/jobs.delete/) | `DELETE /api/v1/jobs/{job}` | `masscan_jobs_delete` | `mutation jobsDelete` | `masscand jobs delete` |
| [`system.status`](https://korczis.github.io/masscan/operations/system.status/) | `GET /api/v1/system/status` | `masscan_system_status` | `query systemStatus` | `masscand system status` |
| [`system.adapters`](https://korczis.github.io/masscan/operations/system.adapters/) | `GET /api/v1/system/adapters` | `masscan_system_adapters` | `query systemAdapters` | `masscand system adapters` |
| [`system.adapter_check`](https://korczis.github.io/masscan/operations/system.adapter_check/) | `POST /api/v1/system/adapter-check` | `masscan_system_adapter_check` | `mutation systemAdapterCheck` | `masscand system adapter-check` |
| [`system.version`](https://korczis.github.io/masscan/operations/system.version/) | `GET /api/v1/system/version` | `masscan_system_version` | `query systemVersion` | `masscand system version` |
| [`system.selftest`](https://korczis.github.io/masscan/operations/system.selftest/) | `POST /api/v1/system/selftest` | `masscan_system_selftest` | `query systemSelftest` | `masscand system selftest` |
| [`system.benchmark`](https://korczis.github.io/masscan/operations/system.benchmark/) | `POST /api/v1/system/benchmark` | `masscan_system_benchmark` | `query systemBenchmark` | `masscand system benchmark` |
| [`system.help`](https://korczis.github.io/masscan/operations/system.help/) | `GET /api/v1/system/help` | `masscan_system_help` | `query systemHelp` | `masscand system help` |
| [`system.capture_parse`](https://korczis.github.io/masscan/operations/system.capture_parse/) | `POST /api/v1/system/capture-parse` | `masscan_system_capture_parse` | `query systemCaptureParse` | `masscand system capture-parse` |
| [`bpf.compile`](https://korczis.github.io/masscan/operations/bpf.compile/) | `POST /api/v1/bpf/compile` | `masscan_bpf_compile` | `query bpfCompile` | `masscand bpf compile` |
| [`bpf.run`](https://korczis.github.io/masscan/operations/bpf.run/) | `POST /api/v1/bpf/run` | `masscan_bpf_run` | `query bpfRun` | `masscand bpf run` |
| [`bpf.derive`](https://korczis.github.io/masscan/operations/bpf.derive/) | `POST /api/v1/bpf/derive` | `masscan_bpf_derive` | `query bpfDerive` | `masscand bpf derive` |
| [`bpf.language`](https://korczis.github.io/masscan/operations/bpf.language/) | `GET /api/v1/bpf/language` | `masscan_bpf_language` | `query bpfLanguage` | `masscand bpf language` |
| [`script.run`](https://korczis.github.io/masscan/operations/script.run/) | `POST /api/v1/scripts/run` | `masscan_script_run` | `mutation scriptRun` | `masscand script run` |
| [`script.stream`](https://korczis.github.io/masscan/operations/script.stream/) | `POST /api/v1/scripts/stream` | `masscan_script_stream` | `subscription scriptStream` | `masscand script stream` |
| [`script.check`](https://korczis.github.io/masscan/operations/script.check/) | `POST /api/v1/scripts/check` | `masscan_script_check` | `query scriptCheck` | `masscand script check` |
| [`script.functions`](https://korczis.github.io/masscan/operations/script.functions/) | `GET /api/v1/scripts/functions` | `masscan_script_functions` | `query scriptFunctions` | `masscand script functions` |
| [`script.library`](https://korczis.github.io/masscan/operations/script.library/) | `GET /api/v1/scripts/library` | `masscan_script_library` | `query scriptLibrary` | `masscand script library` |
| [`contract.options`](https://korczis.github.io/masscan/operations/contract.options/) | `GET /api/v1/contract/options` | `masscan_contract_options` | `query contractOptions` | `masscand contract options` |
| [`contract.operations`](https://korczis.github.io/masscan/operations/contract.operations/) | `GET /api/v1/contract/operations` | `masscan_contract_operations` | `query contractOperations` | `masscand contract operations` |
<!-- end operations -->

</details>

[Options](docs/generated/options.md) · [Switches](docs/generated/switches.md) ·
[OpenAPI](docs/generated/openapi.json) · [Jobs, events and errors](docs/surfaces/jobs.md)

## See it live

*GitHub runs no script in a README. The website does.*

Everything that moves on this page is a picture drawn from data. These are the originals, to drag, filter
and replay:

<!-- begin live -->
<table>
<tr>
<td width="33%" valign="top"><a href="https://korczis.github.io/masscan/order/"><img src="https://korczis.github.io/masscan/og/order.png" alt="Play the order of probes" width="100%"><br><b>Play the order of probes</b></a><br><sub>p5.js</sub></td>
<td width="33%" valign="top"><a href="https://korczis.github.io/masscan/graph/"><img src="https://korczis.github.io/masscan/og/graph.png" alt="Walk the contract" width="100%"><br><b>Walk the contract</b></a><br><sub>Cytoscape.js, ELK</sub></td>
<td width="33%" valign="top"><a href="https://korczis.github.io/masscan/compose/"><img src="https://korczis.github.io/masscan/og/compose.png" alt="Compose a request" width="100%"><br><b>Compose a request</b></a><br><sub>highlight.js</sub></td>
</tr>
<tr>
<td width="33%" valign="top"><a href="https://korczis.github.io/masscan/claude/"><img src="https://korczis.github.io/masscan/og/claude.png" alt="Replay the session" width="100%"><br><b>Replay the session</b></a><br><sub>Alpine.js</sub></td>
<td width="33%" valign="top"><a href="https://korczis.github.io/masscan/tests/"><img src="https://korczis.github.io/masscan/og/tests.png" alt="Read the evidence" width="100%"><br><b>Read the evidence</b></a><br><sub>Apache ECharts</sub></td>
<td width="33%" valign="top"><a href="https://korczis.github.io/masscan/docs/"><img src="https://korczis.github.io/masscan/og/docs.png" alt="Read the documents" width="100%"><br><b>Read the documents</b></a><br><sub>Flowbite, Flowbite Typography</sub></td>
</tr>
</table>
<!-- end live -->

## Read what it found

The server's page shows results as a tree: a network, its scans, their addresses, the ports of each. Every line
opens in place, and every name leads to a page with an address of its own:

<!-- begin screen jobs -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/page-jobs-dark.png">
  <img alt="The jobs of the server as a tree: networks, the scans of each, and the addresses and ports the newest one found" src="docs/figures/page-jobs-light.png" width="100%">
</picture>
<!-- end screen jobs -->

The page of a network puts its scans side by side and says what the last one changed, of the ports both
asked. [page.md](docs/surfaces/page.md) explains the pages, what an empty mark means, and what Lean proves
about the tree.

## Build on it

*Seven examples, from one request to a streamed scan. A test runs each as it stands.*

| | Example | How it waits |
|---|---|---|
| 1 | [Plan a scan with curl](examples/surfaces/01-plan.sh) | one synchronous request |
| 2 | [The command line](examples/surfaces/02-command-line.sh) | one synchronous command, no server |
| 3 | [A job in Python](examples/surfaces/03-job.py) | asynchronous, asks now and then |
| 4 | [Events with a cursor](examples/surfaces/04-events.mjs) | asynchronous, long polling |
| 5 | [A stream](examples/surfaces/05-stream.mjs) | streamed and asynchronous, can be cancelled |
| 6 | [An MCP client](examples/surfaces/06-mcp.mjs) | a tool call with live progress |
| 7 | [WebMCP](examples/surfaces/07-webmcp.mjs) | the browser's agent calls the open page |

A job in Python, whole:

<details>
<summary><b>examples/surfaces/03-job.py</b></summary>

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

</details>

[Integrate it](docs/surfaces/integrate.md) explains all seven, and [Use it from an
agent](docs/surfaces/agents.md) has the clients, the prompts and what goes over the wire.

### The tools around it

| You work in | It gives you |
|---|---|
| **A browser** | a form for every operation, live progress and charts, [Swagger UI](https://korczis.github.io/masscan/swagger/) and [GraphiQL](https://korczis.github.io/masscan/graphiql/), served by masscand itself |
| **An editor** | [types for TypeScript](docs/generated/api.d.ts), an [OpenAPI document](docs/generated/openapi.json) and a [GraphQL schema](docs/generated/schema.graphql) to generate a client from, and a [schema](docs/generated/server-config.schema.json) for the settings file |
| **An agent** | [a configuration for each client](examples/clients/README.md), and tools that say whether they read, send or delete |
| **A terminal** | every operation as a command, with or without a server |
| **A server room** | one process in the foreground, and [a systemd unit it writes itself](docs/surfaces/service.md) |

## Script it

*Several steps in one request, and no right the caller does not have.*

Every operation is a function of a script in Rhai:

<!-- begin example two-steps.rhai -->
```rhai
// Scan in two steps
// Looks for open ports first, then asks only the hosts that answered for their banners.
// params: {"range": ["10.0.0.0/30"], "ports": "80,443", "offline": true}

let first = scan_run(#{
    range: params.range, ports: params.ports, offline: params.offline, wait: 0, label: "ports",
});
let open = first.records.filter(|r| r.status == "open");
print(`${open.len()} open ports`);

if open.is_empty() {
    return #{ hosts: [], banners: [] };
}

let hosts = [];
for record in open {
    if !(record.ip in hosts) { hosts.push(record.ip); }
}
let second = scan_run(#{
    range: hosts, ports: params.ports, offline: params.offline, banners: true, label: "banners",
});
let banners = second.records.filter(|r| r.kind == "banner");
#{ hosts: hosts, banners: banners.map(|r| #{ ip: r.ip, port: r.port, banner: r.banner }) }
```
<!-- end example two-steps.rhai -->

<!-- begin scripts -->
| Script | What it does |
|---|---|
| [Block by block](examples/scripts/block-by-block.rhai) | Splits the targets into CIDR blocks and scans one after another. A refused block is noted and the others go on. |
| [Compare rates](examples/scripts/compare-rates.rhai) | Plans the same scan at several rates and says how long each would take. Nothing is sent. |
| [The filter for a scan](examples/scripts/filter-for-a-scan.rhai) | Derives the filter that lets only a scan's answers through, and scans with it. |
| [Follow a job](examples/scripts/follow-a-job.rhai) | Starts a scan that goes on by itself, reads its events until it ends, then its records. |
| [Scan in two steps](examples/scripts/two-steps.rhai) | Looks for open ports first, then asks only the hosts that answered for their banners. |
| [What changed](examples/scripts/what-changed.rhai) | Scans a network and compares it with the last complete scan of it that the server kept: which open ports are new, and which are gone. |
<!-- end scripts -->

The server's page has an editor at `#/ide`. It completes functions and their inputs, marks mistakes while
you type, and shows the calls of a running script over time:

<!-- begin screen script -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/editor-script-dark.png">
  <img alt="The editor with a script: its calls over time, its answer and what each call took" src="docs/figures/editor-script-light.png" width="100%">
</picture>
<!-- end screen script -->

Packet filters are drawn as a graph while you write them, and a slider takes one packet through the program
step by step. The server can also write the filter that fits a scan:

<!-- begin screen filter -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/editor-filter-dark.png">
  <img alt="The editor with a packet filter: the program as a graph, its instructions and the way of one packet" src="docs/figures/editor-filter-light.png" width="100%">
</picture>
<!-- end screen filter -->

[scripting.md](docs/surfaces/scripting.md) and [bpf.md](docs/surfaces/bpf.md) explain both.

## Proof

*The worker does not decide that it is done. The tests do.*

Every change runs these, a real scan of a network of its own among them, and the website is built from
their results or not at all:

<!-- begin figure proof -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/proof-dark.svg">
  <img alt="Bar chart: the tests of each suite, 480 in all, and the lines of code they ran" src="docs/figures/proof-light.svg" width="100%">
</picture>
<!-- end figure proof -->

<!-- begin figure latency -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/latency-dark.svg">
  <img alt="Bar chart: median time of one operation on each surface; the table has the numbers" src="docs/figures/latency-light.svg" width="100%">
</picture>
<!-- end figure latency -->

<details>
<summary><b>The other measurements</b></summary>

<!-- begin scans -->
- An offline scan of 32,768 probes at 100,000 per second takes 2,870 ms in masscan and 2,870 ms as a job.
- A stream carried 50,000 of 50,000 records at 79,618 per second. A stand-in printed them, so this is the server's pace and not a scan's.
- The first event of that stream arrived after 3.75 ms.
- The service answers 58.6 ms after it was started. It ends 5.19 ms after SIGTERM, and 1,250 ms when a scan has to write down its place first.
- `--check-server-config` takes 12.7 ms and `--systemd-unit` 9.21 ms.
- The install command takes 97 s, from `curl` to both programs in place: the median of 3 builds from source on 4 cores, Linux x64.
- The page takes over 100,000 records of 10,000 addresses in 61.4 ms, counts their ports in 4.82 ms, finds a page of them in 1.68 ms and compares two such scans in 115 ms; a browser's drawing is not in it.
- masscand is 23.2 MB and held 49 MB of memory after the run; the page loads 712 KB.
- The full tool list is 210 KB of JSON, which an agent pays for in its context.
<!-- end scans -->

<!-- begin machine -->
Measured on 2026-12-30: `Intel(R) Xeon(R) Platinum 8370C CPU @ 2.80GHz`, 4 cores, 16 GiB, `Linux x64`, Node `v26.15.0`, Chrome 159. The machine was shared: its load average was 1.99 before and 0.44 after, so read the figures as an upper bound.
<!-- end machine -->

</details>

<details>
<summary><b>What the tests reach</b></summary>

<!-- begin coverage -->
| What | How much | Shown by |
|---|---|---|
| Names masscan's parser knows that are in the contract | all; a new one fails the build | `masscand closure`, `rust/masscand/tests/closure.rs` |
| Options of masscan that every surface answers for | 149 of 149: 84 a typed option of an operation, 17 an operation of its own, 18 set by the operator or the server, 30 refused or without effect, with the reason | `tests/surfaces/parity.test.mjs`; [options.md](docs/generated/options.md) names the place of each |
| Operations called through a running HTTP | 38 of 38 | `tests/surfaces/parity.test.mjs` |
| Operations called through a running MCP | 38 of 38 | `tests/surfaces/parity.test.mjs` |
| Operations called through a running WebMCP | 38 of 38 | `tests/surfaces/parity.test.mjs` |
| Operations called through a running GraphQL | 38 of 38 | `tests/surfaces/parity.test.mjs` |
| Operations called through a running Command line | 38 of 38 | `tests/surfaces/parity.test.mjs` |
| Options sent through all 5 surfaces with one result | 84 of 84 | the same |
| Tools a native WebMCP browser registered | 38 of 38 | `tests/web/page.test.mjs`, Chrome 159 |
| Lines of `rust/masscand/src` that a test ran | 5,129 of 5,129 | cargo llvm-cov, 146 tests |
| Lines of the server's page that a test ran | 1,251 of 1,251 | `tests/web/page.test.mjs`, 38 tests |
| Lines of its editor that a test ran | 257 of 257 | `tests/web/ide.test.mjs`, 12 tests |
| Lines of the public site that a test ran | 740 of 740 | `tests/web/site.test.mjs`, 45 tests |
| Tools that did their real work in a successful call over HTTP, MCP on both transports, WebMCP, GraphQL and the command line | 38 of 38 | `tests/lan/endpoints.test.mjs`, against the lists the running server gives |
| Parameters of the OpenAPI document that did their work in a real request, over HTTP, MCP and WebMCP alike | 820 of 820 | `tests/lan/endpoints.test.mjs`, where a refusal is a failure |
| Options of a scan whose effect was seen on the wire or in the answer | 82 of 84; only accepted: `pfring`, `sendq` | the same |
| Public functions of the C code that the command line reaches | 340 of 368; the others are listed with a reason | `tests/surfaces/functions.test.mjs` |
| Examples run as written | 7 of 7 | `tests/surfaces/examples.test.mjs` |
| Open ports that a real scan of two network namespaces of one Linux machine found | 4 of 4, with 120 probes | `tests/lan/lan.test.mjs`, against ordinary TCP connections |
| As a systemd service, for the machine and for a user | installed, started, stopped during a scan, killed, restarted and removed under systemd 259; ready in 435 ms, stopped in 1,992 ms; a real scan through it | `tests/service/systemd.test.mjs` |
| The install command of every page, with a real build | fetched, built, installed, used, registered with Claude Code and removed; 97 s on 4 cores | `tests/service/install.test.mjs` |
<!-- end coverage -->

</details>

[What is tested](docs/surfaces/verification.md) says with which denominator, and what is not tested.

### Testimonials

No customer is quoted here, because none was asked. These witnesses cannot be flattered:

<!-- begin testimony -->
> *"Nothing outside the scope is scanned, whoever asks."*<br>
> [A real network](https://korczis.github.io/masscan/tests/lan/), passed in CI

> *"A scan finds the ports that accept a connection, and no other."*<br>
> [A real network](https://korczis.github.io/masscan/tests/lan/), passed in CI

> *"It is active when it answers, under an account without any right."*<br>
> [A real systemd service](https://korczis.github.io/masscan/tests/systemd/), passed in CI

> *"A killed service comes back, and its scan is gone and marked."*<br>
> [A real systemd service](https://korczis.github.io/masscan/tests/systemd/), passed in CI

> *"The same command with --uninstall takes it all back."*<br>
> [The install command, for real](https://korczis.github.io/masscan/tests/install/), passed in CI

> *"The compiler refuses a wrong type, an unknown option and an answer that does not exist."*<br>
> [Types for a client](https://korczis.github.io/masscan/tests/types/), passed in CI
<!-- end testimony -->

## Limits

*What it does not do, before you find out yourself.*

- The tool list is large for an agent's context; let the client load tools on demand if it can.
- One token, no user accounts, no TLS of its own.
- WebMCP works today in Chrome with a feature flag. Elsewhere the page says so and works without it.
- masscand drives masscan as a process. It is not a library binding.
- masscand does not run on Windows.
- Packet filters know a [stated part](docs/surfaces/bpf.md#the-language) of tcpdump's language.

## Build from source

```sh
make -j4 && make surfaces      # the second needs Rust; masscan alone still needs only a C compiler
bin/masscand --api --mcp --webmcp   # then open http://127.0.0.1:8642
```

`make doctor` says what is built, what is older than its source, and what to run next. With
[direnv](https://direnv.net), run `direnv allow` once: inside the checkout `masscan` is then the one built here.
Your own settings go into `.envrc.local`, which git ignores.

## Where to read on

| You are | Start with |
|---|---|
| **New here** | [the tutorial](https://korczis.github.io/masscan/tutorial/), then [install](docs/surfaces/install.md) |
| **Reading results** | [the page of the server](docs/surfaces/page.md) |
| **Connecting an agent** | [agents](docs/surfaces/agents.md) |
| **Writing a program** | [integrate](docs/surfaces/integrate.md), then [jobs, events and errors](docs/surfaces/jobs.md) |
| **Running it for others** | [operate](docs/surfaces/operate.md), then [service](docs/surfaces/service.md) |
| **Judging it** | [the fork](docs/surfaces/fork.md), [the paper](docs/surfaces/paper.md) and [what is tested](docs/surfaces/verification.md) |
| **Looking for masscan itself** | [its manual](docs/masscan.md), by Robert Graham |
| **An AI agent working on this repository** | [AGENTS.md](AGENTS.md) |

This repository is supervised by [Majordomus](https://majordomus.dev). `make hooks` turns on the checks of
every commit and push, and [What is
tested](docs/surfaces/verification.md#the-public-site-is-enforced) lists what enforces the public site.

## Credits and licence

The scanner is [masscan](https://github.com/robertdavidgraham/masscan) by Robert Graham, and
[its manual](docs/masscan.md) is here. This fork is under the same licence, the [GNU Affero General Public
License, version 3](LICENSE).

---

<div align="center"><b>Not everything that can be scanned may be scanned. The difference is written in
<code>--allow</code>.</b></div>
