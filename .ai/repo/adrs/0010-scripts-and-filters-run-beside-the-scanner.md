---
schema: adr/v1
id: adr-0010
kind: adr
title: "Scripts call the contract's operations, and filters are compiled by the server itself"
status: proposed
date: 2026-12-18
tags:
  - surfaces
  - scripting
  - bpf
related:
  - rule:project.surfaces-are-derived
  - rule:project.no-probe-without-authorization
  - file:rust/masscand/src/script.rs
  - file:rust/masscand/src/bpf/mod.rs
  - file:src/rawsock.c
provenance:
  origin: authored
  derived_from:
    - file:rust/masscand/src/script.rs
    - file:rust/masscand/src/bpf/mod.rs
---

# 10. Scripts call the contract's operations, and filters are compiled by the server itself

## Context

Work of several steps needed a client program, and an agent paid for each step with a call and its
context. masscan's Lua runs inside the scanner with its rights, so it is off unless the operator trusts
every caller. `--bpf` was parsed and ignored without PF_RING, and nobody could see what a filter does.

## Decision

- A script is Rhai. Its functions are the contract's operations, registered from the contract, and each
  call goes through `Engine::call`. A script has the rights of its caller, so it needs no switch.
- The language is built without modules and without time, `eval` is off, and Rhai's limits are set. They
  are no clock and no sandbox of the operating system: the deadline is checked on every step, and a
  script runs on a thread of its own, four at a time.
- Dropping the request ends the script and the call it waits for, as it does for a scan.
- `script.check` walks the syntax tree, because Rhai looks a function up only when it is called.
- The server compiles filters itself, in safe Rust, for a stated part of tcpdump's language. What it does
  not have is refused by name.
- A real scan hands the expression to libpcap, which is loaded at run time anyway (adr-0005). A filter
  that does not compile ends the scan instead of being ignored.
- A filter is derived from what masscan echoes, like every plan, and may only pass too much.

## Alternatives rejected

- Lua in the server: the same language as masscan's own scripts with other rights would invite mistakes,
  and its library is unsafe code.
- JavaScript: an engine many times the size of this server.
- An operator switch for scripts: it would suggest that a script can do more than its caller.
- libpcap for `bpf.compile`: foreign code for hostile input in the process that listens, not there on
  every machine, and it cannot say which words an instruction came from.
- eBPF: it needs a privilege the server must not have, and a filter needs none of it.

## Consequences

- `rhai` is pinned to one version, because `script.check` uses its internals.
- A filter's verdicts are compared with libpcap's own programs, kept in `tests/fixtures/filters.json`.
- A new operation is a script's function without a line of code.
