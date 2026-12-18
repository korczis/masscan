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
| Options sent through all 5 surfaces with one result | 88 of 88 | the same |
| Tools a native WebMCP browser registered | 29 of 29 | `tests/web/page.test.mjs`, Chrome 159 |
| Lines of `rust/masscand/src` that a test ran | 3,711 of 3,711 | cargo llvm-cov, 115 tests |
| Lines of the server's page that a test ran | 444 of 444 | `tests/web/page.test.mjs`, 21 tests |
| Lines of the public site that a test ran | 674 of 674 | `tests/web/site.test.mjs`, 32 tests |
| Public functions of the C code that the command line reaches | 339 of 367; the others are listed with a reason | `tests/surfaces/functions.test.mjs` |
| Examples run as written | 6 of 7 | `tests/surfaces/examples.test.mjs` |
| Open ports that a real scan of two network namespaces of one Linux machine found | 2 of 2, with 120 probes | `tests/lan/lan.test.mjs`, against ordinary TCP connections |
| As a systemd service, for the machine and for a user | installed, started, stopped during a scan, killed, restarted and removed under systemd 259; ready in 512 ms, stopped in 1,997 ms; a real scan through it | `tests/service/systemd.test.mjs` |
<!-- end coverage -->

<!-- begin verified -->
Measured on 2026-12-18. Answered with a refusal, the same on every surface: `scan.resume: conflict`, `system.adapter_check: scope_denied`.
<!-- end verified -->

<!-- begin figure options -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../figures/options-dark.svg">
  <img alt="Bar chart: how the 149 options of masscan are reached, by group" src="../figures/options-light.svg">
</picture>
<!-- end figure options -->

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
sh tests/net/namespaces.sh && . tests/net/env.sh && node --test tests/lan/endpoints.test.mjs   # Linux: every endpoint and parameter
SYSTEMD=1 node --test tests/service/systemd.test.mjs    # installs, runs and removes real services
```

The last one needs sudo and a machine made for it, so CI runs it and nobody's own machine should.

The two before it transmit, and only where you name a network you are authorised to scan. The first of them asks every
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
| Every push to `master` | The site goes to the branch `gh-pages` only after the real scan, the benchmark and all tests passed, then it is tested again on production |
| Every day | GitHub Pages are on, production serves the trunk, and the audit passes there |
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
Measured on 2026-12-18: AMD EPYC 9V74 80-Core Processor, 4 cores, 16 GiB, Linux x64, Node v22.20.0, Chrome 159. The machine was shared: its load average was 2.35 before and 0.3 after, so read the figures as an upper bound.
<!-- end machine -->

Loopback only, so there is no network latency in any figure. `masscan --echo-cidr` is the same
question put to masscan without a server, so the difference is what a surface adds.

<!-- begin figure latency -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../figures/latency-dark.svg">
  <img alt="Bar chart: median time of one operation on each surface, with masscan's own share; the table has the numbers" src="../figures/latency-light.svg">
</picture>
<!-- end figure latency -->

<!-- begin latency -->
| Asked through | `system.status` p50 | p95 | `targets.cidr` p50 | p95 |
|---|---|---|---|---|
| HTTP | 0.34 | 0.543 | 2.22 | 2.29 |
| GraphQL | 0.455 | 0.603 | 2.29 | 2.36 |
| MCP over HTTP | 0.333 | 0.47 | 2.24 | 2.36 |
| MCP over stdio | 0.171 | 0.218 | 2.12 | 2.19 |
| WebMCP, in the page | 1.2 | 1.4 | 3.3 | 5.5 |
| Command line, server | 9.17 | 9.47 | 15.2 | 16.4 |
| Command line, alone | 83.7 | 90.3 | 89.6 | 93 |
| an empty HTTP request | 0.134 | 0.21 |  |  |
| `masscan --echo-cidr`, no server |  |  | 2.96 | 3.27 |
<!-- end latency -->

The command line alone is slower because each call starts its own engine. With `--server` it only
sends a request.

<!-- begin figure throughput -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../figures/throughput-dark.svg">
  <img alt="Two line charts: requests per second by number of clients, for an answer of the server and for one of masscan" src="../figures/throughput-light.svg">
</picture>
<!-- end figure throughput -->

At most four short masscan processes run at once, which is the ceiling of the right panel.

<!-- begin scans -->
- An offline scan of 32,768 probes at 100,000 per second takes 2,870 ms in masscan and 2,870 ms as a job.
- A stream carried 50,000 of 50,000 records at 71,839 per second. A stand-in printed them, so this is the server's pace and not a scan's.
- The first event of that stream arrived after 2.84 ms.
- The service answers 99.8 ms after it was started. It ends 9.82 ms after SIGTERM, and 1,260 ms when a scan has to write down its place first.
- `--check-server-config` takes 12.4 ms and `--systemd-unit` 9.53 ms.
- masscand is 14.1 MB and held 113 MB of memory after the run; the page loads 560 KB.
- The full tool list is 178 KB of JSON, which an agent pays for in its context.
<!-- end scans -->

### Each operation

An operation that would transmit is refused here, because the server of the benchmark allows no network.
Its figure is the time of the refusal.

<!-- begin figure operations -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../figures/operations-dark.svg">
  <img alt="Dot chart: median time of every operation over HTTP, MCP, WebMCP and GraphQL; the table has the numbers" src="../figures/operations-light.svg">
</picture>
<!-- end figure operations -->

<!-- begin costs -->
| Operation | HTTP p50 | MCP p50 | WebMCP p50 | GraphQL p50 | Runs |
|---|---|---|---|---|---|
| `scan.run` | 2870 | 2880 | 2880 | 2880 | 10 |
| `scan.start` | 2.96 | 2.98 | 4.4 | 3.22 | 10 |
| `scan.stream` | 2880 | 2880 | 2880 | 2880 | 10 |
| `scan.plan` | 2.25 | 2.29 | 3.3 | 2.34 | 50 |
| `scan.resume` | 3.56 | 3.16 | 4.7 | 3.46 | 3 |
| `targets.list` | 3.7 | 3.72 | 4.7 | 3.82 | 50 |
| `targets.ranges` | 2.18 | 2.21 | 3.1 | 2.24 | 50 |
| `targets.cidr` | 2.19 | 2.2 | 3.2 | 2.25 | 50 |
| `config.echo` | 2.19 | 2.21 | 3.2 | 2.26 | 50 |
| `config.parse` | 0.301 | 0.315 | 1.2 | 0.306 | 50 |
| `results.convert` | 2.18 | 2.19 | 3.2 | 2.29 | 50 |
| `jobs.list` | 1.8 | 2.32 | 3.1 | 3.65 | 50 |
| `jobs.get` | 0.134 | 0.17 | 1.2 | 0.272 | 50 |
| `jobs.results` | 0.123 | 0.143 | 1.2 | 0.208 | 50 |
| `jobs.events` | 0.185 | 0.217 | 1.2 | 0.33 | 50 |
| `jobs.stream` | 0.193 | 0.231 | 1.3 | 0.477 | 50 |
| `jobs.artifact` | 0.175 | 0.192 | 1.2 | 0.246 | 50 |
| `jobs.cancel` | 1520 | 1610 | 1610 | 1510 | 5 |
| `jobs.delete` | 0.368 | 0.406 | 1.4 | 0.452 | 10 |
| `system.status` | 0.175 | 0.209 | 1.2 | 0.301 | 50 |
| `system.adapters` | 3.55 | 3.39 | 4.4 | 3.43 | 50 |
| `system.adapter_check`, refused: `scope_denied` | 0.142 | 0.152 | 1.1 | 0.153 | 50 |
| `system.version` | 0.949 | 0.988 | 2 | 1 | 50 |
| `system.selftest` | 683 | 682 | 685 | 682 | 1 |
| `system.benchmark` | 1210 | 1210 | 1220 | 1210 | 1 |
| `system.help` | 0.988 | 1.01 | 2 | 1.02 | 50 |
| `system.capture_parse` | 1.05 | 1.07 | 2.1 | 1.09 | 50 |
| `contract.options` | 0.173 | 0.156 | 1.2 | 0.186 | 50 |
| `contract.operations` | 0.266 | 0.481 | 1.4 | 0.49 | 50 |
<!-- end costs -->

Measure again with `node tests/bench/bench.mjs` on a quiet machine, then `node web/docs.mjs`.
