---
id: project.network-input-is-hostile
version: 1
kind: rule
title: Every parser treats its input as hostile and fragmented
description: Code that parses packets, banners or files checks every length before it reads and keeps its state between segments.
statement: Check the remaining length before every read of received data, never trust a length field from the wire, and in a stream parser resume from StreamState because a message may be split at any byte.
status: active
class: blocking
depends_on: []
tags: [security, parsing]
---

# Rationale

VULNINFO.md names hostile targets as the primary threat. Recent fixes in the history are of this
kind: an out-of-bounds read in the SMB parser (`c2d6bf4`) and length handling in ICMP
(`3ffde40`).

# Required behaviour

- A datagram parser checks `offset + n <= length` before each read.
- A stream parser is a state machine over bytes. `parse()` gets whatever one segment held, so
  everything it must remember lives in `struct StreamState`.
- Banner text goes out through `banout_*` and `normalize_string()`, so control characters and
  markup from a target do not reach XML, JSON or a terminal raw.
- A fix for a parsing defect adds the offending bytes to that module's selftest.

# Verification

Run the sanitizer build in `.ai/repo/workflows/verify-a-change.md`. It must report nothing that
`.ai/repo/knowledge/curated/sanitizer-baseline.md` does not list.
