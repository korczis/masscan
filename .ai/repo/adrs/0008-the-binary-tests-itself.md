---
schema: adr/v1
id: adr-0008
kind: adr
title: "The regression test is compiled into the binary"
status: proposed
date: 2026-12-18
tags:
  - testing
related:
  - rule:project.a-selftest-is-reachable
  - file:src/main.c
  - file:Makefile
  - file:.github/workflows/unittests.yml
provenance:
  origin: extracted
  derived_from:
    - file:src/main.c
    - file:Makefile
    - file:.github/workflows/unittests.yml
---

# 8. The regression test is compiled into the binary

## Context

The code runs on platforms the maintainers do not have, and a separate harness would be one
more dependency (adr-0005).

## Decision

Modules expose `<name>_selftest()`, returning 0 on success. `--selftest` calls them from one
list in `main()`, and `make test` runs that. CI runs the same command on Linux and macOS.

## Alternatives rejected

- A unit-test framework: a build dependency.
- Tests against a live network: not reproducible, and unsafe in CI.

## Consequences

- Anyone can check a build with the binary alone.
- A failing run names little: there is no filter for a single test.
- A selftest nobody adds to the list never runs; the curated note `selftest-coverage.md` has
  the current state.
- The threads, the adapters and the live TCP path are outside its reach.
