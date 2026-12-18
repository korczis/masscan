<div align="center">

# masscan, with a server in front

**The Internet-scale port scanner, as a typed service for programs, agents and browsers.<br>
Nothing is sent to a network its operator has not named.**

[![unittests](https://github.com/korczis/masscan/actions/workflows/unittests.yml/badge.svg?branch=master)](https://github.com/korczis/masscan/actions/workflows/unittests.yml/?branch=master)
[![surfaces](https://github.com/korczis/masscan/actions/workflows/surfaces.yml/badge.svg?branch=master)](https://github.com/korczis/masscan/actions/workflows/surfaces.yml/?branch=master)
[![production](https://github.com/korczis/masscan/actions/workflows/production.yml/badge.svg)](https://github.com/korczis/masscan/actions/workflows/production.yml)
[![site](https://img.shields.io/website?url=https%3A%2F%2Fkorczis.github.io%2Fmasscan%2F&label=site)](https://korczis.github.io/masscan/)

[**Website**](https://korczis.github.io/masscan/) ·
[**Tutorial**](https://korczis.github.io/masscan/tutorial/) ·
[**In Claude Code**](https://korczis.github.io/masscan/claude/) ·
[**Plan a scan**](https://korczis.github.io/masscan/plan/) ·
[**Documents**](docs/surfaces/README.md)

</div>

<!-- begin figure path -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/path-dark.svg">
  <img alt="Diagram: HTTP, MCP, WebMCP, GraphQL, Command line reach masscand, which checks --allow, --max-rate, --max-packets, --max-duration, --max-jobs, --max-output and hands a plan to masscan, which alone sends packets" src="docs/figures/path-light.svg">
</picture>
<!-- end figure path -->

<!-- begin summary -->
**29 operations**, each on **5 surfaces**; **88** of masscan's **149 options** are typed inputs, 17 became operations, 18 belong to the operator, and 26 are refused or have no effect in masscan itself, each with its reason.
<!-- end summary -->

## Install it

```sh
curl -fsSL https://korczis.github.io/masscan/install.sh | sh -s -- --claude --allow 10.20.0.0/24
```

[The script](scripts/install.sh) builds `masscan` and `masscand` from source into `~/.local`, without root,
and connects Claude Code to them, allowed to scan the one network you name. Leave out `--claude` to get
only the programs. It needs a C compiler and Rust. [More ways to install](docs/surfaces/install.md), and
the configuration of [other clients](examples/clients/README.md).

## The first minute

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

## Why a fork

masscan does what its command line says, for whoever may start it. A program or an agent has to build
that line from text, guess from text what went wrong, and hold the right to send raw packets. This fork
puts a typed server in front, and leaves how masscan scans unchanged.

| | masscan | This fork |
|---|---|---|
| **Ways in** | command line, configuration file | the same, and HTTP, MCP, WebMCP, GraphQL and a web page |
| **Options** | text | typed, with ranges and examples, refused before anything starts |
| **Who may scan what** | whoever can start it | a network, a rate and a budget set by the operator |
| **A long scan** | a process in a terminal | a job with events, cancelling and resuming |
| **Who sends packets** | masscan | masscan, and nothing else |

Every option of masscan has its place, and the build fails when one has none:

<!-- begin figure options -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/options-dark.svg">
  <img alt="Bar chart: how the 149 options of masscan are reached, by group" src="docs/figures/options-light.svg">
</picture>
<!-- end figure options -->

[The fork](docs/surfaces/fork.md) has the reasons and the whole comparison.

## What happens to a request

No caller can widen what the operator allowed, on any surface:

```mermaid
sequenceDiagram
  autonumber
  participant C as Program, agent or browser
  participant S as masscand, no privilege
  participant M as masscan
  participant N as Network
  C->>S: scan 10.20.0.0/24, ports 80 and 443
  alt outside --allow, or over a limit
    S-->>C: refused, with the reason
  else inside
    S->>M: a checked plan, as arguments, never a shell line
    M->>N: SYN
    N-->>M: SYN-ACK
    M-->>S: records and progress
    S-->>C: typed events, then the result
  end
```

Scan only networks you are authorised to scan. [operate.md](docs/surfaces/operate.md) has tokens, limits
and the rights masscan needs, and [service.md](docs/surfaces/service.md) keeps it running with systemd.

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
| [Two processes](https://korczis.github.io/masscan/features/separation/) | The server runs without privilege and starts masscan as a separate process, the only one that sends raw packets. |
| [One service](https://korczis.github.io/masscan/features/service/) | One foreground process serves the surfaces you choose on one address, stops without losing a scan, and prints its own systemd unit. |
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
| [`contract.options`](https://korczis.github.io/masscan/operations/contract.options/) | `GET /api/v1/contract/options` | `masscan_contract_options` | `query contractOptions` | `masscand contract options` |
| [`contract.operations`](https://korczis.github.io/masscan/operations/contract.operations/) | `GET /api/v1/contract/operations` | `masscan_contract_operations` | `query contractOperations` | `masscand contract operations` |
<!-- end operations -->

</details>

[Options](docs/generated/options.md) · [Switches](docs/generated/switches.md) ·
[OpenAPI](docs/generated/openapi.json) · [Jobs, events and errors](docs/surfaces/jobs.md)

## Build on it

Seven examples, from one request to a streamed scan. Each is a file in
[`examples/surfaces/`](examples/surfaces/README.md), and a test runs it as it stands.

| | Example | How it waits |
|---|---|---|
| 1 | [Plan a scan with curl](examples/surfaces/01-plan.sh) | one synchronous request |
| 2 | [The command line](examples/surfaces/02-command-line.sh) | one synchronous command, no server |
| 3 | [A job in Python](examples/surfaces/03-job.py) | asynchronous, asks now and then |
| 4 | [Events with a cursor](examples/surfaces/04-events.mjs) | asynchronous, long polling |
| 5 | [A stream](examples/surfaces/05-stream.mjs) | streamed and asynchronous, can be cancelled |
| 6 | [An MCP client](examples/surfaces/06-mcp.mjs) | a tool call with live progress |
| 7 | [WebMCP](examples/surfaces/07-webmcp.mjs) | the browser's agent calls the open page |

[Integrate it](docs/surfaces/integrate.md) explains all seven, and [Use it from an
agent](docs/surfaces/agents.md) has the clients, the prompts and what goes over the wire.

## Proof

Every change runs these, a real scan of a network of its own among them, and the website is built from
their results or not at all:

<!-- begin figure proof -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/proof-dark.svg">
  <img alt="Bar chart: the tests of each suite, 253 in all, and the lines of code they ran" src="docs/figures/proof-light.svg">
</picture>
<!-- end figure proof -->

<!-- begin figure latency -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/latency-dark.svg">
  <img alt="Bar chart: median time of one operation on each surface; the table has the numbers" src="docs/figures/latency-light.svg">
</picture>
<!-- end figure latency -->

<details>
<summary><b>The other measurements</b></summary>

<!-- begin scans -->
- An offline scan of 32,768 probes at 100,000 per second takes 2,870 ms in masscan and 2,870 ms as a job.
- A stream carried 50,000 of 50,000 records at 83,056 per second. A stand-in printed them, so this is the server's pace and not a scan's.
- The first event of that stream arrived after 3.21 ms.
- The service answers 112 ms after it was started. It ends 7.4 ms after SIGTERM, and 1,250 ms when a scan has to write down its place first.
- `--check-server-config` takes 12.1 ms and `--systemd-unit` 9.38 ms.
- The install command takes 88 s, from `curl` to both programs in place: the median of 3 builds from source on 4 cores, Linux x64.
- masscand is 14.1 MB and held 114 MB of memory after the run; the page loads 560 KB.
- The full tool list is 178 KB of JSON, which an agent pays for in its context.
<!-- end scans -->

<!-- begin machine -->
Measured on 2026-12-18: INTEL(R) XEON(R) PLATINUM 8573C, 4 cores, 16 GiB, Linux x64, Node v22.20.0, Chrome 159. The machine was shared: its load average was 1.39 before and 0.32 after, so read the figures as an upper bound.
<!-- end machine -->

</details>

[What is tested](docs/surfaces/verification.md) says with which denominator, and what is not tested.

## Limits

- The tool list is large for an agent's context; let the client load tools on demand if it can.
- One token, no user accounts, no TLS of its own.
- WebMCP works today in Chrome with a feature flag. Elsewhere the page says so and works without it.
- masscand drives masscan as a process. It is not a library binding.
- masscand does not run on Windows.

## Build from source

```sh
make -j4 && make surfaces      # the second needs Rust; masscan alone still needs only a C compiler
bin/masscand --api --mcp --webmcp   # then open http://127.0.0.1:8642
```

## AI agents

This repository is supervised by Majordomus. An agent starts at [AGENTS.md](AGENTS.md). `make hooks` turns
on the checks of every commit and push, and [What is
tested](docs/surfaces/verification.md#the-public-site-is-enforced) lists what enforces the public site.

## Credits and licence

The scanner is [masscan](https://github.com/robertdavidgraham/masscan) by Robert Graham, and
[its manual](docs/masscan.md) is here. This fork is under the same licence, the [GNU Affero General Public
License, version 3](LICENSE).
