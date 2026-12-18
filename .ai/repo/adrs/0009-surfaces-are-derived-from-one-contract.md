---
schema: adr/v1
id: adr-0009
kind: adr
title: "HTTP, MCP, WebMCP, GraphQL, the command line and the site are derived from one contract"
status: proposed
date: 2026-12-18
tags:
  - surfaces
  - architecture
related:
  - rule:project.surfaces-are-derived
  - file:.ai/repo/surface/operations.yaml
  - file:.ai/repo/surface/options.yaml
  - file:rust/masscand/src/contract.rs
  - file:src/main-surfaces.c
provenance:
  origin: authored
  derived_from:
    - file:.ai/repo/surface/operations.yaml
    - file:rust/masscand/src/contract.rs
---

# 9. HTTP, MCP, WebMCP, GraphQL, the command line and the site are derived from one contract

## Context

Everything masscan's command line can do has to be reachable by programs, by agents and by a
browser, and readable by people who decide whether to trust it. Hand-written interfaces would drift
apart, and the one that forgets a check is the one that scans what it should not.

## Decision

- `.ai/repo/surface/` describes every option, operation and operator switch once. Every surface,
  schema, form and reference document is derived from it.
- A test reads the names out of masscan's C source again and compares them with the contract.
- The server, `rust/masscand`, runs masscan as a separate process and never links it. It needs no
  privilege; only masscan sends raw packets.
- Each operation has one handler behind one policy. The operator sets the scope and the limits at
  start, and no request changes them. The policy judges what masscan's own `--echo` says it
  understood.
- GraphQL is built from the contract when the server starts. What only reads is a query, what acts is
  a mutation, what streams is a subscription. It has no resolver of its own for any operation.
- The public site (`web/site/`, GitHub Pages) is one more surface: a page for each operation, option,
  switch, example, document and test suite, built from the generated documents and the results of the
  tests. A matrix says what exists where, and the build refuses a gap, a failed test, results of
  another contract, figures older than `web/site/policy.json` allows, and anything private.
- Which public C functions the command line reaches is read from the linker. Each one it does not
  reach is listed in `functions.yaml` with the reason.
- `src/main-surfaces.c` only hands a command line with `--api`, `--mcp`, `--webmcp` or `--call` over to
  that program (adr-0011).

## Alternatives rejected

- Generating interfaces from `--help`: it is prose and leaves out most options.
- A catch-all `extra_args`: it would let a caller past the policy.
- Linking masscan as a library: it keeps global state, calls `exit()`, and would put the raw socket
  into the process that listens on the network. A binding remains possible as a separate step.
- A web server in C inside masscan: the same objection, and a second parser of hostile input.
- GraphQL types written as Rust structs: a second description of every type.
- Publishing coverage tools' own HTML reports: another look, and no link from a line to its operation.

## Consequences

- An option added to masscan fails the build until the contract says how it is reached.
- masscan still builds with a C compiler alone (adr-0005); the surfaces need Rust.
- A call that has to ask masscan costs a process start, a few milliseconds.
- The server runs on Linux and macOS only.
