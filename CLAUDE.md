# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

masscan is an asynchronous TCP/UDP port scanner in C with its own TCP/IP stack. This repository is a
public fork of `robertdavidgraham/masscan` (remote `upstream`; trunk `master`).

**Never start a transmitting scan unless the user named the target, ports and rate.** The modes that
send nothing are in `.ai/repo/knowledge/curated/running-without-sending-packets.md`.

## Commands

```sh
make -j4                  # builds bin/masscan; needs only a C compiler
make test                 # bin/masscan --selftest, the whole test suite of the C code
make doctor               # what is built, what is stale and what to run next; .envrc runs it on entry
make clean                # needed after changing CFLAGS, which make does not track
bin/masscan -p80 10.0.0.0/30 --echo       # parse options and print them as a config file
bin/masscan -sL 10.0.0.0/29 --seed 1      # list targets in scan order, sends nothing

make surfaces             # bin/masscand, the HTTP/MCP/WebMCP/GraphQL server; needs Rust
bin/masscand --api --mcp --webmcp    # run it; sends nothing without --allow
cargo test --manifest-path rust/Cargo.toml --test engine some_name    # one Rust test
node --test tests/surfaces/parity.test.mjs    # all surfaces agree; needs yarn --cwd web install
node --test tests/web/tree.test.mjs tests/surfaces/proofs.test.mjs    # the tree of results; needs Lean
node web/site/build.mjs && node --test tests/web/site.test.mjs    # the public site, into web/public
bin/masscand generate && node web/docs.mjs    # after a contract or docs change; --check in CI
```

- The C code has no linter and no way to run a single test: `--selftest` runs the list under
  `case Operation_Selftest` in `src/main.c`. While debugging, reorder that list or set a breakpoint on
  one `*_selftest()`.
- A green run does not cover every parser; see `.ai/repo/knowledge/curated/selftest-coverage.md`.
- `make sanitize` runs the selftests and offline scans under ASan and UBSan; CI does too. The rest
  of the checks are in `.ai/repo/workflows/verify-a-change.md`.

## Architecture

Start with `src/main.c`, which is deliberately flat and heavily commented: `main()` parses the
configuration and dispatches on `masscan->op`; `main_scan()` starts one `transmit_thread()` and one
`receive_thread()` per adapter. File prefixes are the module structure.

**Configuration.** `main-conf.c` turns command line and config files into one `struct Masscan`
(`masscan.h`), read-only once the threads run. The same setters parse a value and print it for
`--echo` and for the `paused.conf` that `--resume` uses.

**Transmit.** One index counts through addresses times ports. `crypto-blackrock.c` permutes it,
`massip*.c` turns the result into an address and port, `templ-*.c` patches a prebuilt packet and
`rawsock.c` sends it. Resume, shards and retries are arithmetic on that index. Ports are wider than
16 bits: UDP, SCTP, ICMP and others are offsets in the same number space (`massip-port.h`).

**Receive.** `proto-preprocess.c` locates the headers. The receiver shares no probe state with the
transmitter: it recomputes the SYN cookie (`syn-cookie.c`) to decide whether a reply is genuine, drops
duplicates (`main-dedup.c`) and reports through `output.c`.

**Banners (`--banners`).** The receive thread also keeps TCP connections: `stack-tcp-core.c` (control
blocks), `stack-tcp-app.c` (who speaks first), `proto-banner1.c` (protocol detection), `proto-*.c`
(parsers). The destination port selects the hello to send; the first bytes of the reply, matched by
the `smack1.c` pattern matcher, select the parser. Parsers are resumable state machines because a
message can be split anywhere. UDP replies are dispatched by port in `proto-udp.c`.

**Between the threads.** Packets the receive thread wants to send go through the lock-free rings in
`stack-queue.c` and are sent, rate-limited, by the transmit thread. There are no mutexes.

**Platform layers.** `pixie-*` (threads, time), `rawsock-*` (adapters, routes) and `stub-*` (libpcap,
PF_RING and Lua, loaded at run time, never linked).

**Surfaces (`rust/masscand`, `web/`).** `.ai/repo/surface/` is the contract: every option, operation and
operator switch. `contract.rs` reads it and derives the HTTP routes and OpenAPI (`http.rs`), MCP tools
(`mcp.rs`), the GraphQL schema (`graphql.rs`), command line (`cli.rs`) and reference documents (`docs.rs`); the page in `web/src` builds its
forms and WebMCP tools from `/webmcp.json`. All of them call `engine.rs`, the one place with handlers,
which plans a scan, lets masscan `--echo` it, asks `policy.rs`, and runs masscan as a process (`masscan.rs`)
under a job (`jobs.rs`). `script.rs` runs Rhai scripts whose functions are the
operations, through the same `Engine::call`; `bpf/` compiles packet filters (`lang.rs` to conditions, `gen.rs` to a
program, `machine.rs` runs it). `src/main-surfaces.c` only execs masscand. The binary embeds `web/src` and
`web/dist`, so rebuild it after changing the page. `web/src/tree.js` is what scans found as
data (its model is proved in `proofs/`), `job.js` draws it as a tree and `found.js` has the pages of a network, an
address and a port; `web/src/ide.js` is the editor page; CodeMirror, Cytoscape and
ECharts are bundled by `web/build.mjs` and fetched on use. `web/docs.mjs` writes the figures and the derived regions of
the Markdown, and `web/site/` builds the GitHub Pages site from the same files and the test results. `web/site/i18n.mjs` and `languages.mjs` make the Czech pages under `/cs/` out
of the English ones and the catalogues in `web/site/i18n/`.

## Where the rest is

- Binding rules: `.ai/repo/rules/project/`. Read them before changing `src/`.
- Why it is built this way: `.ai/repo/adrs/`.
- Adding a protocol or an output format: `.ai/repo/workflows/`. Registration is manual and spread over
  several files. Changing a surface: `.ai/repo/workflows/change-a-surface.md`.
- Existing defects and sanitizer findings: `.ai/repo/knowledge/curated/`.

<!-- majordomus:begin 74549a2592a6 f2d9a1017395dba3 -->
# CLAUDE.md

Claude Code bootstrap. The repository's provider-neutral AI context lives under
[`.ai/`](.ai/); nothing specific to Claude is needed here.

Read `README.md`, then [`.ai/README.md`](.ai/README.md), and follow its
discovery protocol: the effective rules under `.ai/repo/rules/` with their
dependencies, the workflows and knowledge the task needs, and never `.ai/local/`.

Before working under a path, run `majordomus context resolve <path>` (or read the
`README.md` chain from `.ai/` down to that directory): each document adds to its
ancestors and the nearest one does not replace them. A provider's own nested-file
loading is an optimisation; the Majordomus resolution is what applies.

This repository is supervised by Majordomus. Run `majordomus context` before working;
the task lifecycle is `.ai/repo/workflows/task-lifecycle.md`; the default profile is
`implementation`. `AGENTS.md` carries the same bootstrap for every
other worker, and a rule that exists in one of these files and not in `.ai/` is a bug.

Linked git worktrees of this repository live at `<repository>-wt/<branch>` — the primary
checkout's sibling named with `-wt`, then the branch name with its hierarchy kept — derived
from git and never chosen or registered; the primary checkout hosts the trunk. Before
implementing, run `majordomus worktree` to see which branch and worktree you are in and
whether that is where the branch belongs; start new work with `majordomus worktree create
<branch>` and continue in the path it prints; bring a misplaced worktree home with
`majordomus worktree migrate` rather than continuing where you are. `majordomus worktree
guard` refuses a feature branch committed elsewhere wherever the pre-commit hook asks it;
the policy's `enforcement` says whether it does, and `majordomus doctor` proves the wiring.
<!-- majordomus:end -->
