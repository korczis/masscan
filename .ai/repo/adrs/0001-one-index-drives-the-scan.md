---
schema: adr/v1
id: adr-0001
kind: adr
title: "One monotonic index, permuted by BlackRock, drives the whole scan"
status: proposed
date: 2026-12-18
tags:
  - scanning
  - performance
related:
  - rule:project.hot-path-stays-cheap
  - file:src/main.c
  - file:src/crypto-blackrock.c
  - file:src/massip.c
  - file:README.md
provenance:
  origin: extracted
  derived_from:
    - file:src/main.c
    - file:src/crypto-blackrock.c
    - file:src/massip.c
    - file:README.md
---

# 1. One monotonic index, permuted by BlackRock, drives the whole scan

## Context

A scan visits every (address, port) pair once, in an order that does not concentrate traffic on
one network, at up to millions of packets per second. Remembering what was already sent would
cost memory proportional to the target range.

## Decision

`transmit_thread()` increments one index `i` through `[0, addresses * ports)`.
`blackrock_shuffle()` maps it one-to-one onto another index in the same range, and the pick
functions turn that into a target. Low shuffled values select IPv6 targets, the rest IPv4. The
address is `index % address_count` and the port `index / address_count`; the README shows the
same idea with the operands the other way round.

## Alternatives rejected

- A list or bitmap of visited targets: memory grows with the range.
- Random choice with replacement: repeats some targets and misses others.

## Consequences

- Pause and resume is one number (`resume-index`), sharding and multiple adapters are a start
  offset and a stride, and a retry is the same index offset by the rate.
- The permutation must stay a bijection for every range and seed. A change to it that is not
  one silently skips targets; `blackrock_selftest()` guards it.
- Resume and shards only agree when seed, targets, ports and exclusions are identical.
- The range is limited to 63 bits, checked in `main()`.
