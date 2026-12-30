---
# Derived by web/docs.mjs from this text and web/site/features.yaml.
title: "What is tested, and what it costs"
description: "Each line has its own denominator, because \"everything\" means something else in each."
features: [proof]
operations: [scan.run, scan.start, scan.stream, scan.plan, scan.resume, targets.list, targets.ranges, targets.cidr, config.echo, config.parse, results.convert, jobs.list, jobs.get, jobs.results, jobs.events, jobs.stream, jobs.artifact, jobs.cancel, jobs.delete, system.status, system.adapters, system.adapter_check, system.version, system.selftest, system.benchmark, system.help, system.capture_parse, contract.options, contract.operations]
---

# What is tested, and what it costs

## Coverage

Each line has its own denominator, because "everything" means something else in each.

<!-- begin coverage -->
| What | How much | Shown by |
|---|---|---|
| Names masscan's parser knows that are in the contract | all; a new one fails the build | `masscand closure`, `rust/masscand/tests/closure.rs` |
| Options a caller can set | 88 of 149 | [options.md](../generated/options.md) names the place of each |
| Options that are an operation | 17 of 149 | the same |
| Options the operator or the server sets | 18 of 149 | the same |
| Options refused or without effect in masscan | 26 of 149 | the same, each with its reason |
| Operations called through a running HTTP | 29 of 29 | `tests/surfaces/parity.test.mjs` |
| Operations called through a running MCP | 29 of 29 | `tests/surfaces/parity.test.mjs` |
| Operations called through a running WebMCP | 29 of 29 | `tests/surfaces/parity.test.mjs` |
| Operations called through a running GraphQL | 29 of 29 | `tests/surfaces/parity.test.mjs` |
| Operations called through a running Command line | 29 of 29 | `tests/surfaces/parity.test.mjs` |
| Options sent through all 5 surfaces with one result | 87 of 88 | the same; not possible on that machine: --script: no Lua 5.3 library on this host; CI has it |
| Tools a native WebMCP browser registered | 29 of 29 | `tests/web/page.test.mjs`, Chrome 159 |
| Lines of `rust/masscand/src` that a test ran | 3,714 of 3,714 | cargo llvm-cov, 115 tests |
| Lines of the server's page that a test ran | 444 of 444 | `tests/web/page.test.mjs`, 21 tests |
| Lines of the public site that a test ran | 674 of 674 | `tests/web/site.test.mjs`, 33 tests |
| Public functions of the C code that the command line reaches | 339 of 367; the others are listed with a reason | `tests/surfaces/functions.test.mjs` |
| Examples run as written | 6 of 7 | `tests/surfaces/examples.test.mjs` |
| Open ports that a real scan of two network namespaces of one Linux machine found | 2 of 2, with 120 probes | `tests/lan/lan.test.mjs`, against ordinary TCP connections |
| As a systemd service, for the machine and for a user | installed, started, stopped during a scan, killed, restarted and removed under systemd 259; ready in 311 ms, stopped in 1,996 ms; a real scan through it | `tests/service/systemd.test.mjs` |
| The install command of every page, with a real build | fetched, built, installed, used, registered with Claude Code and removed; 88 s on 4 cores | `tests/service/install.test.mjs` |
<!-- end coverage -->

<!-- begin verified -->
Measured on 2026-12-18. Answered with a refusal, the same on every surface: `scan.resume: conflict`, `system.adapter_check: scope_denied`.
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
| The examples | Each example of the documentation runs as it is printed. | `tests/surfaces/examples.test.mjs` |
| Types for a client | The generated TypeScript types describe the running HTTP API, and the compiler refuses a wrong use of them. | `tests/surfaces/types.test.mjs` |
| Public functions of the C code | Each public function is reached by masscan's command line, and so by every surface, or is listed with the reason it is not. | `tests/surfaces/functions.test.mjs` |
| A checkout to work in | Entering the checkout puts its own masscan first, and make doctor says what is missing or stale and what to run next. | `tests/surfaces/checkout.test.mjs` |
| No wait without an end | Every job of CI has a time limit, and every loop that pauses in a test, a benchmark, an example, a script or a workflow ends. | `tests/surfaces/waits.test.mjs` |
| This site | Every kind of page works in a real Chrome, nothing is missing or leaked, and the order of probes is masscan's own. | `tests/web/site.test.mjs` |
| The first hour | The install script installs, connects and removes what it says and refuses the rest, each step of the tutorial answers as printed, and every command, call and answer of the example session is what the programs say. | `tests/web/guide.test.mjs` |
| The results themselves | What this site says of tests and coverage is what the tools said: a failed or skipped test stays one, and a line counts once. | `tests/web/evidence.test.mjs` |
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
node --test tests/surfaces/*.test.mjs                   # one answer everywhere, examples, types, C functions, waits
node web/site/build.mjs && node --test tests/web/site.test.mjs   # the public site
LAN=192.0.2.0/24 node --test tests/lan/lan.test.mjs     # a real scan of the network you name
INSTALL=1 node --test tests/service/install.test.mjs    # the install command, with a real build, in a temporary directory
SYSTEMD=1 node --test tests/service/systemd.test.mjs    # installs, runs and removes real services
```

The last one needs sudo and a machine made for it, so CI runs it and nobody's own machine should.

The one for the install command compiles for minutes and transmits nothing. With an address instead
of `1` it installs what that site publishes: `INSTALL=https://korczis.github.io/masscan/`.

The one with `LAN` transmits, and only when you name a network you are authorised to scan. It asks every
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
Measured on 2026-12-18: INTEL(R) XEON(R) PLATINUM 8573C, 4 cores, 16 GiB, Linux x64, Node v22.20.0, Chrome 159. The machine was shared: its load average was 1.39 before and 0.32 after, so read the figures as an upper bound.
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
| HTTP | 0.482 | 0.688 | 2.05 | 2.2 |
| GraphQL | 0.626 | 0.885 | 2.17 | 2.31 |
| MCP over HTTP | 0.375 | 0.601 | 2.07 | 2.15 |
| MCP over stdio | 0.189 | 0.287 | 1.89 | 1.99 |
| WebMCP, in the page | 1.7 | 1.9 | 3.3 | 3.6 |
| Command line, server | 9.35 | 10.1 | 14.9 | 15.7 |
| Command line, alone | 88.9 | 91.9 | 94.6 | 97 |
| an empty HTTP request | 0.101 | 0.143 |  |  |
| `masscan --echo-cidr`, started by the benchmark |  |  | 2.49 | 2.65 |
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
- An offline scan of 32,768 probes at 100,000 per second takes 2,870 ms in masscan and 2,870 ms as a job.
- A stream carried 50,000 of 50,000 records at 83,056 per second. A stand-in printed them, so this is the server's pace and not a scan's.
- The first event of that stream arrived after 3.21 ms.
- The service answers 112 ms after it was started. It ends 7.4 ms after SIGTERM, and 1,250 ms when a scan has to write down its place first.
- `--check-server-config` takes 12.1 ms and `--systemd-unit` 9.38 ms.
- The install command takes 88 s, from `curl` to both programs in place: the median of 3 builds from source on 4 cores, Linux x64.
- masscand is 14.1 MB and held 114 MB of memory after the run; the page loads 560 KB.
- The full tool list is 178 KB of JSON, which an agent pays for in its context.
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
| `scan.run` | 2870 | 2870 | 2870 | 2870 | 10 |
| `scan.start` | 2.92 | 3.08 | 4.5 | 3.13 | 10 |
| `scan.stream` | 2870 | 2870 | 2880 | 2870 | 10 |
| `scan.plan` | 2.11 | 2.13 | 3.5 | 2.23 | 50 |
| `scan.resume` | 3.91 | 3.92 | 5.5 | 3.95 | 3 |
| `targets.list` | 3.47 | 3.48 | 4.8 | 3.65 | 50 |
| `targets.ranges` | 2.02 | 2.04 | 3.3 | 2.12 | 50 |
| `targets.cidr` | 2.03 | 2.05 | 3.4 | 2.16 | 50 |
| `config.echo` | 2.02 | 2.05 | 3.4 | 2.13 | 50 |
| `config.parse` | 0.225 | 0.229 | 1.7 | 0.258 | 50 |
| `results.convert` | 1.99 | 2.02 | 3.4 | 2.13 | 50 |
| `jobs.list` | 1.74 | 2.17 | 3.4 | 3.66 | 50 |
| `jobs.get` | 0.0941 | 0.112 | 1.7 | 0.211 | 50 |
| `jobs.results` | 0.0894 | 0.16 | 1.6 | 0.307 | 50 |
| `jobs.events` | 0.0993 | 0.145 | 1.6 | 0.225 | 50 |
| `jobs.stream` | 0.133 | 0.138 | 1.7 | 0.416 | 50 |
| `jobs.artifact` | 0.103 | 0.132 | 1.5 | 0.128 | 50 |
| `jobs.cancel` | 1510 | 1510 | 1500 | 1510 | 5 |
| `jobs.delete` | 0.279 | 0.53 | 1.9 | 0.586 | 10 |
| `system.status` | 0.112 | 0.144 | 1.7 | 0.24 | 50 |
| `system.adapters` | 2.86 | 2.88 | 4.2 | 2.94 | 50 |
| `system.adapter_check`, refused: `scope_denied` | 0.111 | 0.117 | 1.5 | 0.112 | 50 |
| `system.version` | 1.02 | 1.08 | 2.4 | 1.08 | 50 |
| `system.selftest` | 704 | 702 | 705 | 705 | 1 |
| `system.benchmark` | 1450 | 1450 | 1460 | 1450 | 1 |
| `system.help` | 1.05 | 1.08 | 2.5 | 1.13 | 50 |
| `system.capture_parse` | 1.1 | 1.14 | 2.5 | 1.18 | 50 |
| `contract.options` | 0.105 | 0.139 | 1.6 | 0.151 | 50 |
| `contract.operations` | 0.276 | 0.483 | 1.9 | 0.548 | 50 |
<!-- end costs -->

Measure again with `node tests/bench/bench.mjs` on a quiet machine, then `node web/docs.mjs`.
