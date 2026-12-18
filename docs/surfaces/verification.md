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
<!-- end coverage -->

<!-- begin verified -->
<!-- end verified -->

<!-- begin figure options -->
<!-- end figure options -->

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
SYSTEMD=1 node --test tests/service/systemd.test.mjs    # installs, runs and removes real services
```

The last one needs sudo and a machine made for it, so CI runs it and nobody's own machine should.

The one before it transmits, and only when you name a network you are authorised to scan. It asks every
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
<!-- end machine -->

Loopback only, so there is no network latency in any figure. `masscan --echo-cidr` is the same
question put to masscan without a server, so the difference is what a surface adds.

<!-- begin figure latency -->
<!-- end figure latency -->

<!-- begin latency -->
<!-- end latency -->

The command line alone is slower because each call starts its own engine. With `--server` it only
sends a request.

<!-- begin figure throughput -->
<!-- end figure throughput -->

At most four short masscan processes run at once, which is the ceiling of the right panel.

<!-- begin scans -->
<!-- end scans -->

### Each operation

An operation that would transmit is refused here, because the server of the benchmark allows no network.
Its figure is the time of the refusal.

<!-- begin figure operations -->
<!-- end figure operations -->

<!-- begin costs -->
<!-- end costs -->

Measure again with `node tests/bench/bench.mjs` on a quiet machine, then `node web/docs.mjs`.
