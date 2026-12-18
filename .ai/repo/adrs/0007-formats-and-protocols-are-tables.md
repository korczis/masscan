---
schema: adr/v1
id: adr-0007
kind: adr
title: "Output formats and stream protocols are tables of function pointers"
status: proposed
date: 2026-12-18
tags:
  - architecture
  - output
  - banners
related:
  - rule:project.protocol-ids-are-append-only
  - file:src/output.h
  - file:src/output.c
  - file:src/proto-banner1.h
  - file:src/proto-banner1.c
provenance:
  origin: extracted
  derived_from:
    - file:src/output.h
    - file:src/output.c
    - file:src/proto-banner1.h
    - file:src/proto-banner1.c
---

# 7. Output formats and stream protocols are tables of function pointers

## Context

Formats and application protocols are what contributors add most often. Neither should need a
change in the scan loop.

## Decision

A format is a `struct OutputType` (`open`, `close`, `status`, `banner`), selected once in
`output.c`. A stream protocol is a `struct ProtocolParserStream` (hello bytes, `init`, `parse`,
`selftest`), registered in `banner1_create()`.

## Alternatives rejected

- Switches in the receive thread: every addition would touch the hot path.
- Loadable plugins: `output.h` names them as a wish; they are not implemented.

## Consequences

- The scan loop knows neither formats nor protocols.
- Registration is manual and spread over several places, and a missed one is not a compile
  error. The workflows `add-a-banner-protocol.md` and `add-an-output-format.md` list them.
