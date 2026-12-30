---
# Derived by web/docs.mjs from this text and web/site/features.yaml.
title: "What is tested, and what it costs"
description: "Each line has its own denominator, because \"everything\" means something else in each."
tags: [feature/proof, operation/scan.run, operation/scan.start, operation/scan.stream, operation/scan.plan, operation/scan.resume, operation/targets.list, operation/targets.ranges, operation/targets.cidr, operation/config.echo, operation/config.parse, operation/results.convert, operation/jobs.list, operation/jobs.get, operation/jobs.results, operation/jobs.events, operation/jobs.stream, operation/jobs.artifact, operation/jobs.cancel, operation/jobs.delete, operation/system.status, operation/system.adapters, operation/system.adapter_check, operation/system.version, operation/system.selftest, operation/system.benchmark, operation/system.help, operation/system.capture_parse, operation/bpf.compile, operation/bpf.run, operation/bpf.derive, operation/bpf.language, operation/script.run, operation/script.stream, operation/script.check, operation/script.functions, operation/script.library, operation/contract.options, operation/contract.operations]
---

# What is tested, and what it costs

## Coverage

Each line has its own denominator, because "everything" means something else in each.

<!-- begin coverage -->
| What | How much | Shown by |
|---|---|---|
| Names masscan's parser knows that are in the contract | all; a new one fails the build | `masscand closure`, `rust/masscand/tests/closure.rs` |
| Options of masscan that every surface answers for | 149 of 149: 84 a typed option of an operation, 17 an operation of its own, 18 set by the operator or the server, 30 refused or without effect, with the reason | `tests/surfaces/parity.test.mjs`; [options.md](../generated/options.md) names the place of each |
| Operations called through a running HTTP | 38 of 38 | `tests/surfaces/parity.test.mjs` |
| Operations called through a running MCP | 38 of 38 | `tests/surfaces/parity.test.mjs` |
| Operations called through a running WebMCP | 38 of 38 | `tests/surfaces/parity.test.mjs` |
| Operations called through a running GraphQL | 38 of 38 | `tests/surfaces/parity.test.mjs` |
| Operations called through a running Command line | 38 of 38 | `tests/surfaces/parity.test.mjs` |
| Options sent through all 5 surfaces with one result | 84 of 84 | the same |
| Tools a native WebMCP browser registered | 38 of 38 | `tests/web/page.test.mjs`, Chrome 159 |
| Lines of `rust/masscand/src` that a test ran | 5,128 of 5,128 | cargo llvm-cov, 145 tests |
| Lines of the server's page that a test ran | 1,231 of 1,231 | `tests/web/page.test.mjs`, 36 tests |
| Lines of its editor that a test ran | 257 of 257 | `tests/web/ide.test.mjs`, 12 tests |
| Lines of the public site that a test ran | 702 of 702 | `tests/web/site.test.mjs`, 40 tests |
| Tools that did their real work in a successful call over HTTP, MCP on both transports, WebMCP, GraphQL and the command line | 38 of 38 | `tests/lan/endpoints.test.mjs`, against the lists the running server gives |
| Parameters of the OpenAPI document that did their work in a real request, over HTTP, MCP and WebMCP alike | 820 of 820 | `tests/lan/endpoints.test.mjs`, where a refusal is a failure |
| Options of a scan whose effect was seen on the wire or in the answer | 82 of 84; only accepted: `pfring`, `sendq` | the same |
| Public functions of the C code that the command line reaches | 340 of 368; the others are listed with a reason | `tests/surfaces/functions.test.mjs` |
| Examples run as written | 7 of 7 | `tests/surfaces/examples.test.mjs` |
| Open ports that a real scan of two network namespaces of one Linux machine found | 4 of 4, with 120 probes | `tests/lan/lan.test.mjs`, against ordinary TCP connections |
| As a systemd service, for the machine and for a user | installed, started, stopped during a scan, killed, restarted and removed under systemd 259; ready in 235 ms, stopped in 1,996 ms; a real scan through it | `tests/service/systemd.test.mjs` |
| The install command of every page, with a real build | fetched, built, installed, used, registered with Claude Code and removed; 102 s on 4 cores | `tests/service/install.test.mjs` |
<!-- end coverage -->

<!-- begin verified -->
Measured on 2026-12-30. Answered with a refusal, the same on every surface: `scan.resume: conflict`, `system.adapter_check: scope_denied`.
<!-- end verified -->

<!-- begin figure options -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../figures/options-dark.svg">
  <img alt="Bar chart: how the 149 options of masscan are reached, by group" src="../figures/options-light.svg" width="100%">
</picture>
<!-- end figure options -->

## Every suite

Each has a page of its own with what every one of its tests did.

<!-- begin suites -->
| Suite | It proves | Run it |
|---|---|---|
| Server, contract and protocols | The contract closes over masscan's C source, and the engine, HTTP, MCP, GraphQL and the command line behave, refusals included. | `cargo llvm-cov --manifest-path rust/Cargo.toml --locked --fail-uncovered-lines 0` |
| One answer on every surface | Every operation and every option, sent through HTTP, the official MCP client, native WebMCP, GraphQL and the command line, gives one answer. | `tests/surfaces/parity.test.mjs` |
| The web page and native WebMCP | The server's page works in a real Chrome, by mouse, keyboard and phone, and registers every tool with the browser itself. | `tests/web/page.test.mjs` |
| The tree of what was found | The page's code answers like the model Lean proves things of: each open port once, none lost, every address on its page, and no port called gone that was not asked. | `tests/web/tree.test.mjs` |
| The editor | Scripts and packet filters are written, checked, run and followed in a real Chrome, by mouse, keyboard and phone. | `tests/web/ide.test.mjs` |
| The proofs | Lean accepts every proof about the tree of what was found, none leaves a gap, and the answers the page's code is held to are the proved model's. | `tests/surfaces/proofs.test.mjs` |
| The examples | Each example of the documentation runs as it is printed. | `tests/surfaces/examples.test.mjs` |
| Types for a client | The generated TypeScript types describe the running HTTP API, and the compiler refuses a wrong use of them. | `tests/surfaces/types.test.mjs` |
| Public functions of the C code | Each public function is reached by masscan's command line, and so by every surface, or is listed with the reason it is not. | `tests/surfaces/functions.test.mjs` |
| A checkout to work in | Entering the checkout puts its own masscan first, and make doctor says what is missing or stale and what to run next. | `tests/surfaces/checkout.test.mjs` |
| No wait without an end | Every job of CI has a time limit, and every loop that pauses in a test, a benchmark, an example, a script or a workflow ends. | `tests/surfaces/waits.test.mjs` |
| This site | Every kind of page works in a real Chrome, nothing is missing or leaked, and the order of probes is masscan's own. | `tests/web/site.test.mjs` |
| Every endpoint and every parameter | Each operation does its real work over HTTP, MCP, WebMCP, GraphQL and the command line, and each parameter of the OpenAPI document changes a real scan as it says, seen on the wire. | `tests/lan/endpoints.test.mjs` |
| The first hour | The install script installs, connects and removes what it says and refuses the rest, each step of the tutorial answers as printed, and every command, call and answer of the example session is what the programs say. | `tests/web/guide.test.mjs` |
| The results themselves | What this site says of tests and coverage is what the tools said: a failed or skipped test stays one, and a line counts once. | `tests/web/evidence.test.mjs` |
| The site in other languages | A page exists in another language only when every text of it is translated, and a missing, an unused or a stale translation stops the build. | `tests/web/languages.test.mjs` |
| The README and the wiki | The banner, the terminal and the map lose nothing of the data they are drawn from, move in a real Chrome and stand still for whoever asked for less motion, and every link of the wiki leads somewhere. | `tests/web/readme.test.mjs` |
| A real network | A real scan finds the open ports that ordinary TCP connections find, and no other. | `tests/lan/lan.test.mjs` |
| A real systemd service | The service installs, starts, scans, stops in the middle of a scan, recovers from a kill and is removed, under a real systemd, for the machine and for a user. | `tests/service/systemd.test.mjs` |
| The install command, for real | The command every page shows fetches the script, builds both programs from source and installs them; they run, the server registered with Claude Code offers its tools, and it all comes off again. | `tests/service/install.test.mjs` |
<!-- end suites -->

## Run it

```sh
make test                                               # masscan's own self-test
make surfaces
cargo test --manifest-path rust/Cargo.toml              # contract, engine, HTTP, MCP, GraphQL, command line
yarn --cwd web install --frozen-lockfile
node --test tests/web/page.test.mjs                     # the page and native WebMCP, in Chrome
node --test tests/web/ide.test.mjs                      # the editor: scripts, filters, the graph
node --test tests/surfaces/*.test.mjs                   # one answer everywhere, examples, types, C functions, waits
node web/site/build.mjs && node --test tests/web/site.test.mjs   # the public site
LAN=192.0.2.0/24 node --test tests/lan/lan.test.mjs     # a real scan of the network you name
INSTALL=1 node --test tests/service/install.test.mjs    # the install command, with a real build, in a temporary directory
sh tests/net/namespaces.sh && . tests/net/env.sh && node --test tests/lan/endpoints.test.mjs   # Linux: every endpoint and parameter
SYSTEMD=1 node --test tests/service/systemd.test.mjs    # installs, runs and removes real services
```

The last one needs sudo and a machine made for it, so CI runs it and nobody's own machine should.

The one for the install command compiles for minutes and transmits nothing. With an address instead
of `1` it installs what that site publishes: `INSTALL=https://korczis.github.io/masscan/`.

The two with a network transmit, and only where you name a network you are authorised to scan. The one with `LAN` asks every
address and port with an ordinary TCP connection before and after, and expects the scan to agree. CI
runs it between two network namespaces of one machine. What it saves has counts and no addresses.

The public site shows [each test](https://korczis.github.io/masscan/tests/), [the coverage of each
file](https://korczis.github.io/masscan/coverage/) and [what exists
where](https://korczis.github.io/masscan/matrix/): every operation needs an OpenAPI entry with an
example, an MCP and a WebMCP tool, a GraphQL field, a command, a reference, tests of its own, a call on
every surface, a benchmark on every surface and a page. The build refuses a gap, a failed test, results
of another contract and old figures.

Nothing private is published: no address but those of examples and of the networks the tests make, no
hardware address, private host or home directory. A suite is refused the moment it saves such a thing,
and the site is searched once more before it goes out.

What must fail does fail, and tests prove it: a name added to masscan's source or missing from the
contract, a contract that contradicts itself (`closure.rs`), and a derived document that is missing or
altered, which is how a removed operation or a changed schema shows (`cli.rs`).

### Every endpoint and every parameter

`tests/lan/endpoints.test.mjs` scans a host that the test itself starts, so it knows what has to come out:

- each operation does its real work over HTTP, MCP on both transports, native WebMCP, GraphQL and the
  command line: a scan is started, followed, cancelled in the middle, resumed, read, converted and deleted;
- each option of a scan is set in a real scan over HTTP, MCP and WebMCP, and `tcpdump` or the answer shows
  that it did what it says: a TTL in the packet, a header in the request, a port that was left out;
- each option also reaches every other operation that takes it, and gives the same configuration there;
- at the end, the calls are compared with what the running server offers: `/openapi.json`, the tool list of
  both MCP transports and the tools registered in the browser. A tool without a successful call on any one
  surface fails the build, and so does a parameter that HTTP, MCP or WebMCP never carried. A refusal counts
  as a failure.

`pfring` and `sendq` choose drivers the test machine does not have, so for them only the request is tested.

### Every window

`misfits()` in `tests/web/harness.mjs` looks at every page of the server, and at the editor with its answers on
it, at seven widths from 360 to 1920 px. It refuses a page wider than the window, a box that scrolls sideways,
a scroll bar for a pixel or two, and a button that lies over text. One test puts each of these faults on a page
to show that the check finds it. `axe` checks the same pages for accessibility, light and dark.

### Dependencies

The versions of the crates, the packages of `web/`, Rust and Node are pinned, and every job reads the same
pins. Dependabot proposes the next versions of everything but Node once a month, one pull request for each kind,
and the suites decide. What is held back on purpose has its reason in `.github/dependabot.yml`.

### Packet filters

Packet filters are compared with libpcap: `node tests/fixtures/filters.mjs` writes what `tcpdump -ddd` makes of
each expression, and `rust/masscand/tests/bpf.rs` runs both programs over the same packets. CI applies a
derived filter to the real scan between two namespaces, and then one that fits nothing.

## The public site is enforced

<https://korczis.github.io/masscan/> is part of the product, so the rule
`project.the-public-site-is-live` holds this fork to publishing it:

| When | What has to hold |
|---|---|
| Every commit | A change to the contract or a document takes along everything derived from it |
| Every push | The site builds and passes the site audit, when the push changes it |
| Every pull request | The whole site is built from that run's own results and used in Chrome |
| Every push to `master` | The site goes to the branch `gh-pages` only after the real scan, the real installation, the benchmark and all tests passed, then it is tested again on production, its install command included |
| Every day | GitHub Pages are on, production serves the trunk, the audit passes there, and its install command installs on Linux and macOS |
| Finishing a task | Production serves its commit. Nothing less counts as done |

```sh
make hooks                                # the first two, on this checkout
node web/site/published.mjs --wired       # does this repository still publish its site?
node web/site/published.mjs --pages       # are GitHub Pages on, and do they serve gh-pages?
node web/site/published.mjs               # does production serve this commit?
node web/site/audit.mjs web/public        # the audit, on a built site or on an address
sh web/site/deploy.sh web/public          # what the workflow runs to publish; by hand only with its own artifact
```

Taking any part away, such as the deployment, the daily check or the link in the README, fails a test
that names it. The audit has a short list of findings it accepts, each with its reason, all inside the
markup of Swagger UI and GraphiQL. An entry that no longer fails has to leave the list.

## Not tested

- The Visual Studio and Xcode projects list the new C file, but nobody has built them since.
- WebMCP in any browser but Chrome.
- IPv6 scans, rates near a network card's limit, PF_RING.
- Banners on a real network: they need an address nobody uses there. CI tests them between namespaces.

## Benchmarks

<!-- begin machine -->
Measured on 2026-12-30: `Apple M5 Pro`, 18 cores, 64 GiB, `Darwin arm64`, Node `v22.20.0`, Chrome 159. The machine was shared: its load average was 119 before and 166 after, so read the figures as an upper bound.
<!-- end machine -->

Loopback only, so there is no network latency in any figure. `masscan --echo-cidr` is the same
question put to masscan without a server. The benchmark starts it from Node, which is slower than the
server's own start, so the two times stand side by side and neither is subtracted from the other.

<!-- begin figure latency -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../figures/latency-dark.svg">
  <img alt="Bar chart: median time of one operation on each surface; the table has the numbers" src="../figures/latency-light.svg" width="100%">
</picture>
<!-- end figure latency -->

<!-- begin latency -->
| Asked through | `system.status` p50 | p95 | `targets.cidr` p50 | p95 |
|---|---|---|---|---|
| HTTP | 0.506 | 1.73 | 7.85 | 12.5 |
| GraphQL | 0.778 | 3.76 | 9.03 | 17.2 |
| MCP over HTTP | 0.554 | 1.78 | 8.58 | 13.5 |
| MCP over stdio | 0.813 | 9.67 | 8.23 | 15.9 |
| WebMCP, in the page | 1.9 | 9.6 | 10.1 | 21.2 |
| Command line, server | 13.6 | 22.3 | 21.6 | 35.2 |
| Command line, alone | 48.6 | 62.7 | 64.6 | 108 |
| an empty HTTP request | 0.141 | 0.303 |  |  |
| `masscan --echo-cidr`, started by the benchmark |  |  | 9.24 | 36.1 |
<!-- end latency -->

The command line alone is slower because each call starts its own engine. With `--server` it only
sends a request.

<!-- begin figure throughput -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../figures/throughput-dark.svg">
  <img alt="Two line charts: requests per second by number of clients, for an answer of the server and for one of masscan" src="../figures/throughput-light.svg" width="100%">
</picture>
<!-- end figure throughput -->

At most four short masscan processes run at once, which is the ceiling of the right panel.

<!-- begin scans -->
- An offline scan of 32,768 probes at 100,000 per second takes 2,890 ms in masscan and 2,930 ms as a job.
- A stream carried 50,000 of 50,000 records at 7,267 per second. A stand-in printed them, so this is the server's pace and not a scan's.
- The first event of that stream arrived after 13.5 ms.
- The service answers 153 ms after it was started. It ends 42.7 ms after SIGTERM, and 1,270 ms when a scan has to write down its place first.
- `--check-server-config` takes 26.6 ms and `--systemd-unit` 15 ms.
- The install command takes 102 s, from `curl` to both programs in place: the median of 3 builds from source on 4 cores, Linux x64.
- The page takes over 100,000 records of 10,000 addresses in 611 ms, counts their ports in 47 ms, finds a page of them in 1.79 ms and compares two such scans in 919 ms; a browser's drawing is not in it.
- masscand is 18.5 MB and held 43 MB of memory after the run; the page loads 702 KB.
- The full tool list is 210 KB of JSON, which an agent pays for in its context.
<!-- end scans -->

### Each operation

An operation that would transmit is refused here, because the server of the benchmark allows no network.
Its figure is the time of the refusal.

<!-- begin figure operations -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../figures/operations-dark.svg">
  <img alt="Dot chart: median time of every operation over HTTP, MCP, WebMCP and GraphQL; the table has the numbers" src="../figures/operations-light.svg" width="100%">
</picture>
<!-- end figure operations -->

<!-- begin costs -->
| Operation | HTTP p50 | MCP p50 | WebMCP p50 | GraphQL p50 | Runs |
|---|---|---|---|---|---|
| `scan.run` | 2930 | 2920 | 2920 | 2930 | 10 |
| `scan.start` | 8.39 | 9.19 | 10.7 | 10.3 | 10 |
| `scan.stream` | 2920 | 2910 | 2910 | 2920 | 10 |
| `scan.plan` | 8.1 | 8.32 | 9.2 | 7.78 | 50 |
| `scan.resume` | 7.89 | 11.3 | 12.7 | 9.74 | 3 |
| `targets.list` | 12.3 | 12 | 13.6 | 12.2 | 50 |
| `targets.ranges` | 7.97 | 8.34 | 8.6 | 8.28 | 50 |
| `targets.cidr` | 8.06 | 8.06 | 10.4 | 7.78 | 50 |
| `config.echo` | 9.34 | 9.01 | 9 | 8.6 | 50 |
| `config.parse` | 0.487 | 0.543 | 1.3 | 0.81 | 50 |
| `results.convert` | 10.6 | 9.59 | 9.3 | 8.39 | 50 |
| `jobs.list` | 8.16 | 12.3 | 9.1 | 10.9 | 50 |
| `jobs.get` | 0.338 | 0.362 | 1.3 | 0.641 | 50 |
| `jobs.results` | 0.264 | 0.392 | 1.7 | 0.757 | 50 |
| `jobs.events` | 0.26 | 0.219 | 1.3 | 0.495 | 50 |
| `jobs.stream` | 0.543 | 0.779 | 1.6 | 1.64 | 50 |
| `jobs.artifact` | 0.658 | 0.455 | 1.6 | 0.357 | 50 |
| `jobs.cancel` | 1610 | 1700 | 1620 | 1610 | 5 |
| `jobs.delete` | 1.27 | 1.64 | 3.7 | 1.66 | 10 |
| `system.status` | 0.382 | 0.588 | 1.3 | 0.737 | 50 |
| `system.adapters` | 12.6 | 11.6 | 13.6 | 11.9 | 50 |
| `system.adapter_check`, refused: `scope_denied` | 0.437 | 0.282 | 1.6 | 0.187 | 50 |
| `system.version` | 6.86 | 6.48 | 8.4 | 6.74 | 50 |
| `system.selftest` | 1970 | 1830 | 1710 | 1660 | 1 |
| `system.benchmark` | 3370 | 7100 | 4330 | 5060 | 1 |
| `system.help` | 6.32 | 6.35 | 7.9 | 6.57 | 50 |
| `system.capture_parse` | 6.91 | 6.86 | 8.2 | 7.32 | 50 |
| `bpf.compile` | 0.461 | 0.579 | 1.8 | 1.53 | 50 |
| `bpf.run` | 0.595 | 0.651 | 1.8 | 1.13 | 50 |
| `bpf.derive` | 17.8 | 16.1 | 18.5 | 17.1 | 50 |
| `bpf.language` | 0.677 | 0.543 | 1.1 | 0.826 | 50 |
| `script.run` | 9.26 | 9.01 | 10.9 | 9.09 | 50 |
| `script.stream` | 17.6 | 17.5 | 18.2 | 16.4 | 50 |
| `script.check` | 1.63 | 1.74 | 3.4 | 2.17 | 50 |
| `script.functions` | 5.6 | 7.33 | 8.9 | 15.6 | 50 |
| `script.library` | 0.388 | 0.505 | 1.7 | 0.603 | 50 |
| `contract.options` | 0.481 | 0.452 | 1.9 | 0.584 | 50 |
| `contract.operations` | 0.686 | 1.3 | 1.7 | 1.06 | 50 |
<!-- end costs -->

Measure again with `node tests/bench/bench.mjs` on a quiet machine, then `node web/docs.mjs`.
