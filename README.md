[![unittests](https://github.com/korczis/masscan/actions/workflows/unittests.yml/badge.svg?branch=master)](https://github.com/korczis/masscan/actions/workflows/unittests.yml/?branch=master)
[![surfaces](https://github.com/korczis/masscan/actions/workflows/surfaces.yml/badge.svg?branch=master)](https://github.com/korczis/masscan/actions/workflows/surfaces.yml/?branch=master)
[![production](https://github.com/korczis/masscan/actions/workflows/production.yml/badge.svg)](https://github.com/korczis/masscan/actions/workflows/production.yml)
[![site](https://img.shields.io/website?url=https%3A%2F%2Fkorczis.github.io%2Fmasscan%2F&label=site)](https://korczis.github.io/masscan/)

# MASSCAN: Mass IP port scanner

> **This is a fork** of [robertdavidgraham/masscan](https://github.com/robertdavidgraham/masscan). The
> scanner is the original. The fork adds a server that gives every function of the command line an
> HTTP API, MCP tools for agents, WebMCP tools for the browser's agent, and a web page, all derived
> from one contract. Scripts can use all of it, packet filters are written to fit a scan, and an editor in
> the page does both. Start with [This fork](#this-fork-http-mcp-webmcp-graphql-and-a-web-page); the
> original documentation follows it unchanged.

This is an Internet-scale port scanner. It can scan the entire Internet
in under 5 minutes, transmitting 10 million packets per second,
from a single machine.

Its usage (parameters, output) is similar to `nmap`, the most famous port scanner.
When in doubt, try one of those features -- features that support widespread
scanning of many machines are supported, while in-depth scanning of single
machines aren't.

Internally, it uses asynchronous transmission, similar to port scanners
like  `scanrand`, `unicornscan`, and `ZMap`. It's more flexible, allowing
arbitrary port and address ranges.

NOTE: masscan uses its own **ad hoc TCP/IP stack**. Anything other than
simple port scans may cause conflict with the local TCP/IP stack. This means you 
need to use either the `--src-ip` option to run from a different IP address, or
use `--src-port` to configure which source ports masscan uses, then also
configure the internal firewall (like `pf` or `iptables`) to firewall those ports
from the rest of the operating system.

This tool is free, but consider contributing money to its development:
Bitcoin wallet address: 1MASSCANaHUiyTtR3bJ2sLGuMw5kDBaj4T


# This fork: HTTP, MCP, WebMCP, GraphQL and a web page

```sh
make -j4 && make surfaces      # the second needs Rust; masscan alone still needs only a C compiler
bin/masscand --api --mcp --webmcp   # then open http://127.0.0.1:8642
```

Nothing is transmitted until the operator names a network with `--allow`.

Or let the script build both programs into your home directory and connect Claude Code to them, allowed
to scan the one network you name:

```sh
curl -fsSL https://korczis.github.io/masscan/install.sh | sh -s -- --claude --allow 10.20.0.0/24
```

[Read it first](scripts/install.sh). Other clients have their configuration in
[`examples/clients/`](examples/clients/README.md).

**[korczis.github.io/masscan](https://korczis.github.io/masscan/)** shows it working: a
[tutorial](https://korczis.github.io/masscan/tutorial/), a
[example session in Claude Code](https://korczis.github.io/masscan/claude/), a
[planner](https://korczis.github.io/masscan/plan/) that gives the server's own verdict, a page for every
feature, operation and option, Swagger UI, GraphiQL, the results of every test and the coverage of
every file.

<!-- begin summary -->
**29 operations**, each on **5 surfaces**; **88** of masscan's **149 options** are typed inputs, 17 became operations, 18 belong to the operator, and 26 are refused or have no effect in masscan itself, each with its reason.
<!-- end summary -->

<!-- begin figure options -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/options-dark.svg">
  <img alt="Bar chart: how the 149 options of masscan are reached, by group" src="docs/figures/options-light.svg">
</picture>
<!-- end figure options -->

## Why it exists, and what is different

masscan does what its command line says, for whoever may start it. A program or an agent has to build
that line from text, guess what went wrong from text, and hold the right to send raw packets. This fork
puts a typed server in front: requests are checked before anything starts, the operator decides which
network may be scanned and how fast, and only masscan itself sends packets.
[The fork](docs/surfaces/fork.md) has the reasons, the features and the comparison with masscan.

| | masscan | This fork |
|---|---|---|
| Ways in | command line, configuration file | the same, and HTTP, MCP, WebMCP, GraphQL and a web page |
| Options | text | typed, with ranges and examples, refused before anything starts |
| Who may scan what | whoever can start it | a network, a rate and a budget set by the operator |
| A long scan | a process in a terminal | a job with events, cancelling and resuming |
| Work of several steps | a shell script around it | a [script](docs/surfaces/scripting.md) in one request, with its caller's rights |
| `--bpf` | ignored without PF_RING | applied with libpcap, and the server [writes the filter](docs/surfaces/bpf.md) |

### Features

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

## What the fork adds

| Added | Where |
|---|---|
| `masscan --api`, `--mcp`, `--webmcp` and `--call`, which hand over to the server program | `src/main-surfaces.c` |
| One service in the foreground for any of them, its settings file and its systemd unit | `rust/masscand/src/service.rs`, `scripts/service.sh` |
| The server `masscand`, in Rust: HTTP API, MCP, GraphQL, command line, jobs, policy | `rust/masscand/` |
| The web page, on Flowbite, which is also the WebMCP provider, with Swagger UI at `/swagger` and GraphiQL at `/graphiql` | `web/src/` |
| Scripts in Rhai whose functions are the operations | `rust/masscand/src/script.rs`, `examples/scripts/` |
| A compiler and a machine for packet filters, and filters derived from a scan | `rust/masscand/src/bpf/` |
| An editor for both, at `#/ide` of the page | `web/src/ide.js`, `web/src/editor.mjs` |
| The public site, built from the same generated documents | `web/site/` |
| The contract everything above is derived from | `.ai/repo/surface/` |
| Documents, figures, schemas and benchmarks derived from it | `docs/` |
| Examples, parity tests, browser tests and a test that scans a network you name | `examples/surfaces/`, `tests/` |

How masscan scans is unchanged, and `make` without Rust builds it as before. Defects the tests found in
its C code are fixed here: offline scans on Linux, the banner parsers of IMAP4, SMTP, SSH, memcached and
VNC, an HTTP request that two adapters shared, `--badsum`, `--banner-types` and `--oprotos` among them.
`--bpf` is now applied.

```mermaid
flowchart LR
  U["program"] -->|"HTTP, GraphQL"| S
  A["agent"] -->|MCP| S
  B["browser and its agent"] -->|"page, WebMCP"| S
  T["terminal"] -->|"masscan --call"| S
  S["masscand<br>one contract, one policy<br>no privilege"] -->|"checked plan"| M["masscan<br>sends the packets"]
  M -->|"records, progress"| S
```

## Use it

Ask what a scan would do, then run it. Any of the surfaces can do both:

```sh
bin/masscand --api --mcp --webmcp --allow 10.20.0.0/24 --max-rate 1000

curl -sS http://127.0.0.1:8642/api/v1/scans/plan -H 'content-type: application/json' \
  -d '{"range": ["10.20.0.0/24"], "ports": "80,443", "rate": 500}'

bin/masscand scan stream 10.20.0.0/24 -p80,443 --rate 500 --server http://127.0.0.1:8642

curl -sS http://127.0.0.1:8642/graphql -H 'content-type: application/json' \
  -d '{"query": "{ scanPlan(input: {range: \"10.20.0.0/24\", ports: \"80\"}) { probes admitted } }"}'

claude mcp add masscan -- $PWD/bin/masscan --mcp --mcp-transport=stdio --allow 10.20.0.0/24
```

Scan only networks you are authorised to scan. An address outside `--allow` is refused on every
surface, the rate limit is shared by all jobs, and no request can change either.
[operate.md](docs/surfaces/operate.md) has tokens, limits and the rights masscan needs, and
[service.md](docs/surfaces/service.md) keeps it running with systemd.

## Script it

Several steps in one request, with every operation as a function and no right the caller has not:

<!-- begin example two-steps.rhai -->
<!-- end example two-steps.rhai -->

<!-- begin scripts -->
<!-- end scripts -->

### The editor

The server's page has an editor at `#/ide`. It completes functions and their inputs, marks mistakes while
you type, and shows the calls of a running script over time.

<!-- begin screen script -->
<!-- end screen script -->

Packet filters are drawn as a graph while you write them, and a slider takes one packet through the program
step by step. The server can also write the filter that fits a scan.

<!-- begin screen filter -->
<!-- end screen filter -->

[scripting.md](docs/surfaces/scripting.md) and [bpf.md](docs/surfaces/bpf.md) explain both.

## Integrate it

[Use it from an agent](docs/surfaces/agents.md) is for MCP and WebMCP: the configuration of each client,
what an agent may do without asking, prompts, an example session and what goes over the wire.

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

The simplest:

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

And the streamed one, where leaving the loop cancels the scan:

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

[integrate.md](docs/surfaces/integrate.md) explains all seven and the MCP and WebMCP setup.

## Every operation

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

[Options](docs/generated/options.md), [switches](docs/generated/switches.md),
[OpenAPI](docs/generated/openapi.json), [jobs, events and errors](docs/surfaces/jobs.md).

## What is tested

Every operation does its real work in a test, over HTTP, MCP, WebMCP, GraphQL and the command line. Every
parameter in the OpenAPI document is sent in a successful request over HTTP, MCP and WebMCP, and what a scan
option does is read from the packets on the wire. A new parameter without such a test stops the build.

<!-- begin coverage -->
<!-- end coverage -->

[verification.md](docs/surfaces/verification.md) says how, and what is not tested.

## What it costs

<!-- begin figure latency -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/figures/latency-dark.svg">
  <img alt="Bar chart: median time of one operation on each surface; the table has the numbers" src="docs/figures/latency-light.svg">
</picture>
<!-- end figure latency -->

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

[verification.md](docs/surfaces/verification.md) has the other figures, what is tested with which
denominator, and what is not tested.

## Limits

- The tool list is large for an agent's context; let the client load tools on demand if it can.
- One token, no user accounts, no TLS of its own.
- WebMCP works today in Chrome with a feature flag. Elsewhere the page says so and works without it.
- masscand drives masscan as a process. It is not a library binding.
- masscand does not run on Windows.
- Packet filters know a [stated part](docs/surfaces/bpf.md#the-language) of tcpdump's language.


# Building

On Debian/Ubuntu, it goes something like the following. It doesn't
really have any dependencies other than a C compiler (such as `gcc`
or `clang`).

	sudo apt-get --assume-yes install git make gcc
	git clone https://github.com/robertdavidgraham/masscan
	cd masscan
	make

This puts the program in the `masscan/bin` subdirectory. 
To install it (on Linux) run:

    make install

The source consists of a lot of small files, so building goes a lot faster
by using the multi-threaded build. This requires more than 2gigs on a 
Raspberry Pi (and breaks), so you might use a smaller number, like `-j4` rather than
all possible threads.

	make -j

While Linux is the primary target platform, the code runs well on many other
systems (Windows, macOS, etc.). Here's some additional build info:

  * Windows w/ Visual Studio: use the VS10 project
  * Windows w/ MinGW: just type `make`
  * Windows w/ cygwin: won't work
  * Mac OS X /w XCode: use the XCode4 project
  * Mac OS X /w cmdline: just type `make`
  * FreeBSD: type `gmake`
  * other: try just compiling all the files together, `cc src/*.c -o bin/masscan`

On macOS, the x86 binaries seem to work just as fast under ARM emulation.

# Usage

Usage is similar to `nmap`. To scan a network segment for some ports:

	# masscan -p80,8000-8100 10.0.0.0/8 2603:3001:2d00:da00::/112

This will:
* scan the `10.x.x.x` subnet, and `2603:3001:2d00:da00::x` subnets
* scans port 80 and the range 8000 to 8100, or 102 ports total, on both subnets
* print output to `<stdout>` that can be redirected to a file

To see the complete list of options, use the `--echo` feature. This
dumps the current configuration and exits. This output can be used as input back
into the program:

	# masscan -p80,8000-8100 10.0.0.0/8 2603:3001:2d00:da00::/112 --echo > xxx.conf
	# masscan -c xxx.conf --rate 1000


## Banner checking

Masscan can do more than just detect whether ports are open. It can also
complete the TCP connection and interaction with the application at that
port in order to grab simple "banner" information.

Masscan supports banner checking on the following protocols:
  * FTP
  * HTTP
  * IMAP4
  * memcached
  * POP3
  * SMTP
  * SSH
  * SSL
  * SMBv1
  * SMBv2
  * Telnet
  * RDP
  * VNC

The problem with this is that masscan contains its own TCP/IP stack
separate from the system you run it on. When the local system receives
a SYN-ACK from the probed target, it responds with a RST packet that kills
the connection before masscan can grab the banner.

The easiest way to prevent this is to assign masscan a separate IP
address. This would look like one of the following examples:

	# masscan 10.0.0.0/8 -p80 --banners --source-ip 192.168.1.200
      # masscan 2a00:1450:4007:810::/112 -p80 --banners --source-ip 2603:3001:2d00:da00:91d7:b54:b498:859d

The address you choose has to be on the local subnet and not otherwise
be used by another system. Masscan will warn you that you've made a
mistake, but you might've messed up the other machine's communications
for several minutes, so be careful.

In some cases, such as WiFi, this isn't possible. In those cases, you can
firewall the port that masscan uses. This prevents the local TCP/IP stack
from seeing the packet, but masscan still sees it since it bypasses the
local stack. For Linux, this would look like:

	# iptables -A INPUT -p tcp --dport 61000 -j DROP
	# masscan 10.0.0.0/8 -p80 --banners --source-port 61000

You probably want to pick ports that don't conflict with ports Linux might otherwise
choose for source-ports. You can see the range Linux uses, and reconfigure
that range, by looking in the file:

    /proc/sys/net/ipv4/ip_local_port_range

On the latest version of Kali Linux (2018-August), that range is  32768  to  60999, so
you should choose ports either below 32768 or 61000 and above.

Setting an `iptables` rule only lasts until the next reboot. You need to lookup how to
save the configuration depending upon your distro, such as using `iptables-save` 
and/or `iptables-persistent`.

On Mac OS X and BSD, there are similar steps. To find out the ranges to avoid,
use a command like the following:

    # sysctl net.inet.ip.portrange.first net.inet.ip.portrange.last

On FreeBSD and older MacOS, use an `ipfw` command: 

	# sudo ipfw add 1 deny tcp from any to any 40000 in
	# masscan 10.0.0.0/8 -p80 --banners --source-port 40000

On newer MacOS and OpenBSD, use the `pf` packet-filter utility. 
Edit the file `/etc/pf.conf` to add a line like the following:

    block in proto tcp from any to any port 40000:40015
    
Then to enable the firewall, run the command:
    
    # pfctl -E    

If the firewall is already running, then either reboot or reload the rules
with the following command:

    # pfctl -f /etc/pf.conf

Windows doesn't respond with RST packets, so neither of these techniques
are necessary. However, masscan is still designed to work best using its
own IP address, so you should run that way when possible, even when it is
not strictly necessary.

The same thing is needed for other checks, such as the `--heartbleed` check,
which is just a form of banner checking.


## How to scan the entire Internet

While useful for smaller, internal networks, the program is really designed
with the entire Internet in mind. It might look something like this:

	# masscan 0.0.0.0/0 -p0-65535

Scanning the entire Internet is bad. For one thing, parts of the Internet react
badly to being scanned. For another thing, some sites track scans and add you
to a ban list, which will get you firewalled from useful parts of the Internet.
Therefore, you want to exclude a lot of ranges. To blacklist or exclude ranges,
you want to use the following syntax:

	# masscan 0.0.0.0/0 -p0-65535 --excludefile exclude.txt

This just prints the results to the command-line. You probably want them
saved to a file instead. Therefore, you want something like:

	# masscan 0.0.0.0/0 -p0-65535 -oX scan.xml

This saves the results in an XML file, allowing you to easily dump the
results in a database or something.

But, this only goes at the default rate of 100 packets/second, which will
take forever to scan the Internet. You need to speed it up as so:

	# masscan 0.0.0.0/0 -p0-65535 --max-rate 100000

This increases the rate to 100,000 packets/second, which will scan the
entire Internet (minus excludes) in about 10 hours per port (or 655,360 hours
if scanning all ports).

The thing to notice about this command-line is that these are all `nmap`
compatible options. In addition, "invisible" options compatible with `nmap`
are also set for you: `-sS -Pn -n --randomize-hosts --send-eth`. Likewise,
the format of the XML file is inspired by `nmap`. There are, of course, a
lot of differences, because the *asynchronous* nature of the program
leads to a fundamentally different approach to the problem.

The above command-line is a bit cumbersome. Instead of putting everything
on the command-line, it can be stored in a file instead. The above settings
would look like this:

	# My Scan
	rate =  100000.00
	output-format = xml
	output-status = all
	output-filename = scan.xml
	ports = 0-65535
	range = 0.0.0.0-255.255.255.255
	excludefile = exclude.txt

To use this configuration file, use the `-c`:

	# masscan -c myscan.conf

This also makes things easier when you repeat a scan.

By default, masscan first loads the configuration file 
`/etc/masscan/masscan.conf`. Any later configuration parameters override what's
in this default configuration file. That's where I put my "excludefile" 
parameter so that I don't ever forget it. It just works automatically.


## Getting output

By default, masscan produces fairly large text files, but it's easy 
to convert them into any other format. There are five supported output formats:

1. xml:  Just use the parameter `-oX <filename>`. 
	Or, use the parameters `--output-format xml` and `--output-filename <filename>`.

2. binary: This is the masscan builtin format. It produces much smaller files so that
when I scan the Internet my disk doesn't fill up. They need to be parsed,
though. The command-line option `--readscan` will read binary scan files.
Using `--readscan` with the `-oX` option will produce an XML version of the 
results file.

3. grepable: This is an implementation of the Nmap -oG
output that can be easily parsed by command-line tools. Just use the
parameter `-oG <filename>`. Or, use the parameters `--output-format grepable` and
`--output-filename <filename>`.

4. json: This saves the results in JSON format. Just use the
parameter `-oJ <filename>`. Or, use the parameters `--output-format json` and
`--output-filename <filename>`.

5. list: This is a simple list with one host and port pair 
per line. Just use the parameter `-oL <filename>`. Or, use the parameters 
`--output-format list` and `--output-filename <filename>`. The format is:

	```
	<port state> <protocol> <port number> <IP address> <POSIX timestamp>  
	open tcp 80 XXX.XXX.XXX.XXX 1390380064
	```	


## Comparison with Nmap

Where reasonable, every effort has been taken to make the program familiar
to `nmap` users, even though it's fundamentally different. Masscan is tuned
for wide range scanning of a lot of machines, whereas nmap is designed for
intensive scanning of a single machine or a small range.

Two important differences are:

* no default ports to scan, you must specify `-p <ports>`
* target hosts are IP addresses or simple ranges, not DNS names, nor 
  the funky subnet ranges `nmap` can use (like `10.0.0-255.0-255`).

You can think of `masscan` as having the following settings permanently
enabled:
* `-sS`: this does SYN scan only (currently, will change in the future)
* `-Pn`: doesn't ping hosts first, which is fundamental to the async operation
* `-n`: no DNS resolution happens
* `--randomize-hosts`: scan completely randomized, always, you can't change this
* `--send-eth`: sends using raw `libpcap`

If you want a list of additional `nmap` compatible settings, use the following
command:

	# masscan --nmap


## Transmit rate (IMPORTANT!!)

This program spews out packets very fast. On Windows, or from VMs,
it can do 300,000 packets/second. On Linux (no virtualization) it'll
do 1.6 million packets-per-second. That's fast enough to melt most networks.

Note that it'll only melt your own network. It randomizes the target
IP addresses so that it shouldn't overwhelm any distant network.

By default, the rate is set to 100 packets/second. To increase the rate to
a million use something like `--rate 1000000`.

When scanning the IPv4 Internet, you'll be scanning lots of subnets,
so even though there's a high rate of packets going out, each
target subnet will receive a small rate of incoming packets.

However, with IPv6 scanning, you'll tend to focus on a single
target subnet with billions of addresses. Thus, your default
behavior will overwhelm the target network. Networks often
crash under the load that masscan can generate.


# Design

This section describes the major design issues of the program.


## Code Layout

The file `main.c` contains the `main()` function, as you'd expect. It also
contains the `transmit_thread()` and `receive_thread()` functions. These
functions have been deliberately flattened and heavily commented so that you
can read the design of the program simply by stepping line-by-line through
each of these.


## Asynchronous

This is an *asynchronous* design. In other words, it is to `nmap` what
the `nginx` web-server is to `Apache`. It has separate transmit and receive
threads that are largely independent from each other. It's the same sort of
design found in `scanrand`, `unicornscan`, and `ZMap`.

Because it's asynchronous, it runs as fast as the underlying packet transmit
allows.


## Randomization

A key difference between Masscan and other scanners is the way it randomizes
targets.

The fundamental principle is to have a single index variable that starts at
zero and is incremented by one for every probe. In C code, this is expressed
as:

    for (i = 0; i < range; i++) {
        scan(i);
    }

We have to translate the index into an IP address. Let's say that you want to
scan all "private" IP addresses. That would be the table of ranges like:
    
    192.168.0.0/16
    10.0.0.0/8
    172.16.0.0/12

In this example, the first 64k indexes are appended to 192.168.x.x to form
the target address. Then, the next 16-million are appended to 10.x.x.x.
The remaining indexes in the range are applied to 172.16.x.x.

In this example, we only have three ranges. When scanning the entire Internet,
we have in practice more than 100 ranges. That's because you have to blacklist
or exclude a lot of sub-ranges. This chops up the desired range into hundreds
of smaller ranges.

This leads to one of the slowest parts of the code. We transmit 10 million
packets per second and have to convert an index variable to an IP address
for each and every probe. We solve this by doing a "binary search" in a small
amount of memory. At this packet rate, cache efficiencies start to dominate
over algorithm efficiencies. There are a lot of more efficient techniques in
theory, but they all require so much memory as to be slower in practice.

We call the function that translates from an index into an IP address
the `pick()` function. In use, it looks like:

    for (i = 0; i < range; i++) {
        ip = pick(addresses, i);
        scan(ip);
    }

Masscan supports not only IP address ranges, but also port ranges. This means
we need to pick from the index variable both an IP address and a port. This
is fairly straightforward:

    range = ip_count * port_count;
    for (i = 0; i < range; i++) {
        ip   = pick(addresses, i / port_count);
        port = pick(ports,     i % port_count);
        scan(ip, port);
    }

This leads to another expensive part of the code. The division/modulus
instructions are around 90 clock cycles, or 30 nanoseconds, on x86 CPUs. When
transmitting at a rate of 10 million packets/second, we have only
100 nanoseconds per packet. I see no way to optimize this any better. Luckily,
though, two such operations can be executed simultaneously, so doing two 
of these, as shown above, is no more expensive than doing one.

There are actually some easy optimizations for the above performance problems,
but they all rely upon `i++`, the fact that the index variable increases one
by one through the scan. Actually, we need to randomize this variable. We
need to randomize the order of IP addresses that we scan or we'll blast the
heck out of target networks that aren't built for this level of speed. We 
need to spread our traffic evenly over the target.

The way we randomize is simply by encrypting the index variable. By definition,
encryption is random and creates a 1-to-1 mapping between the original index
variable and the output. This means that while we linearly go through the
range, the output IP addresses are completely random. In code, this looks like:

    range = ip_count * port_count;
    for (i = 0; i < range; i++) {
        x = encrypt(i);
        ip   = pick(addresses, x / port_count);
        port = pick(ports,     x % port_count);
        scan(ip, port);
    }

This also has a major cost. Since the range is an unpredictable size instead
of a nice even power of 2, we can't use cheap binary techniques like
AND (&) and XOR (^). Instead, we have to use expensive operations like 
MODULUS (%). In my current benchmarks, it's taking 40 nanoseconds to
encrypt the variable.

This architecture allows for lots of cool features. For example, it supports
"shards". You can set up 5 machines each doing a fifth of the scan or
`range / shard_count`. Shards can be multiple machines, or simply multiple
network adapters on the same machine, or even (if you want) multiple IP
source addresses on the same network adapter.

Or, you can use a 'seed' or 'key' to the encryption function, so that you get
a different order each time you scan, like `x = encrypt(seed, i)`.

We can also pause the scan by exiting out of the program, and simply
remembering the current value of `i`, and restart it later. I do that a lot
during development. I see something going wrong with my Internet scan, so
I hit <ctrl-c> to stop the scan, then restart it after I've fixed the bug.

Another feature is retransmits/retries. Packets sometimes get dropped on the
Internet, so you can send two packets back-to-back. However, something that
drops one packet may drop the immediately following packet. Therefore, you
want to send the copy about 1 second apart. This is simple. We already have
a 'rate' variable, which is the number of packets-per-second rate we are
transmitting at, so the retransmit function is simply to use `i + rate`
as the index. With `--retries 2` every port gets three probes: the first and two
copies. One of these days I'm going to do a study of the Internet,
and differentiate "back-to-back", "1 second", "10 second", and "1 minute"
retransmits this way in order to see if there is any difference in what
gets dropped.


## C10 Scalability

The asynchronous technique is known as a solution to the "c10k problem".
Masscan is designed for the next level of scalability, the "C10M problem".

The C10M solution is to bypass the kernel. There are three primary kernel
bypasses in Masscan:
* custom network driver
* user-mode TCP stack
* user-mode synchronization

Masscan can use the PF_RING DNA driver. This driver DMAs packets directly
from user-mode memory to the network driver with zero kernel involvement.
That allows software, even with a slow CPU, to transmit packets at the maximum
rate the hardware allows. If you put 8 10-gbps network cards in a computer,
this means it could transmit at 100-million packets/second.

Masscan has its own built-in TCP stack for grabbing banners from TCP
connections. This means it can easily support 10 million concurrent TCP
connections, assuming of course that the computer has enough memory.

Masscan has no "mutex". Modern mutexes (aka. futexes) are mostly user-mode,
but they have two problems. The first problem is that they cause cache-lines
to bounce quickly back-and-forth between CPUs. The second is that when there
is contention, they'll do a system call into the kernel, which kills
performance. A mutex on the fast path of a program severely limits scalability.
Instead, Masscan uses "rings" to synchronize things, such as when the
user-mode TCP stack in the receive thread needs to transmit a packet without
interfering with the transmit thread.


## Portability

The code runs well on Linux, Windows, and Mac OS X. All the important bits are
in standard C (C90). Therefore, it compiles on Visual Studio with Microsoft's
compiler, the Clang/LLVM compiler on Mac OS X, and GCC on Linux.

Windows and Macs aren't tuned for packet transmit, and get only about 300,000
packets-per-second, whereas Linux can do 1,500,000 packets/second. That's
probably faster than you want anyway.


## Safe code

A bounty is offered for vulnerabilities, see the VULNINFO.md file for more
information.

This project uses safe functions like `safe_strcpy()` instead of unsafe functions
like `strcpy()`.

This project has automated unit regression tests (`make regress`).


## Compatibility

A lot of effort has gone into making the input/output look like `nmap`, which
everyone who does port scans is (or should be) familiar with.


## IPv6 and IPv4 coexistence

Masscan supports IPv6, but there is no special mode, both are supported
at the same time. (There is no `-6` option -- it's always available).

In any example you see of masscan usage,
simply put an IPv6 address where you see an IPv4 address. You can include
IPv4 and IPv6 addresses simultaneously in the same scan. Output includes
the appropriate address at the same location, with no special marking.

Just remember that IPv6 address space is really big. You probably don't want to scan
for big ranges, except maybe the first 64k addresses of a subnet that were assigned
via DHCPv6.

Instead, you'll probably want to scan large lists of addresses stored
in a file (`--include-file filename.txt`) that you got from other sources.
Like everywhere else, this file can contain lists of both IPv4 and IPv6 addresses.
The test file I use contains 8 million addresses. Files of that size need a couple
extra seconds to be read on startup (masscan sorts the addresses and removes
duplicates before scanning).

Remember that masscan contains its own network stack. Thus, the local machine
you run masscan from does not need to be IPv6 enabled -- though the local
network needs to be able to route IPv6 packets.


## PF_RING

To get beyond 2 million packets/second, you need an Intel 10-gbps Ethernet
adapter and a special driver known as ["PF_RING ZC" from ntop](https://www.ntop.org/installation-guide-for-pf_ring/). Masscan doesn't need to be rebuilt in order to use PF_RING. To use PF_RING,
you need to build the following components:

  * `libpfring.so` (installed in /usr/lib/libpfring.so)
  * `pf_ring.ko` (their kernel driver)
  * `ixgbe.ko` (their version of the Intel 10-gbps Ethernet driver)

You don't need to build their version of `libpcap.so`.

When Masscan detects that an adapter is named something like `zc:enp1s0` instead
of something like `enp1s0`, it'll automatically switch to PF_RING ZC mode.

A more detail discussion can be found in **PoC||GTFO 0x15**.


## Regression testing

The project contains a built-in unit test:

    $ make test
    bin/masscan --selftest
    selftest: success!

This tests a lot of tricky bits of the code. You should do this after building.


## Performance testing

To test performance, run something like the following to a throw-away address,
to avoid overloading your local router:

    $ bin/masscan 0.0.0.0/4 -p80 --rate 100000000 --router-mac 66-55-44-33-22-11

The bogus `--router-mac` keeps packets on the local network segments so that
they won't go out to the Internet.

You can also test in "offline" mode, which is how fast the program runs
without the transmit overhead:

    $ bin/masscan 0.0.0.0/4 -p80 --rate 100000000 --offline
    
This second benchmark shows roughly how fast the program would run if it were
using PF_RING, which has near zero overhead.

By the way, the randomization algorithm makes heavy use of "integer arithmetic",
a chronically slow operation on CPUs. Modern CPUs have doubled the speed
at which they perform this calculation, making `masscan` much faster.


# Authors

This tool created by Robert Graham:
email: robert_david_graham@yahoo.com
twitter: @ErrataRob

# License

Copyright (c) 2013 Robert David Graham

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, version 3 of the License.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>.

## AI agents

This repository is supervised by Majordomus. An agent starts at [AGENTS.md](AGENTS.md). `make hooks` turns
on the checks of every commit and push, and [What is
tested](docs/surfaces/verification.md#the-public-site-is-enforced) lists what enforces the public site.
