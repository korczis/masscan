---
schema: adr/v1
id: adr-0002
kind: adr
title: "Replies are validated by SYN cookies, not by per-probe state"
status: proposed
date: 2026-12-18
tags:
  - scanning
  - security
related:
  - rule:project.network-input-is-hostile
  - file:src/syn-cookie.c
  - file:src/main.c
  - file:src/main-dedup.c
  - file:VULNINFO.md
provenance:
  origin: extracted
  derived_from:
    - file:src/syn-cookie.c
    - file:src/main.c
    - file:src/main-dedup.c
    - file:VULNINFO.md
---

# 2. Replies are validated by SYN cookies, not by per-probe state

## Context

Transmit and receive are independent, so the receiver does not know what was sent. Anyone can
send packets to the scanner, and VULNINFO.md names spoofed results as a threat.

## Decision

The sequence number of each SYN is a keyed hash of both addresses and both ports, keyed by the
scan seed (`syn_cookie()`). The receiver recomputes it and drops a SYN-ACK or RST whose
acknowledgement does not match. UDP payloads that have a field for it carry the same value
through a `set_cookie` callback.

## Alternatives rejected

- A table of outstanding probes: shared state between the threads, and memory per probe.
- Trusting every reply: a third party could write arbitrary results.

## Consequences

- Transmit and receive share only the seed.
- Duplicates are a separate concern, handled by the fixed-size table in `main-dedup.c`.
- A new probe type needs a place for its cookie, or its results are spoofable.
- A seed that becomes known makes results forgeable for that scan.
