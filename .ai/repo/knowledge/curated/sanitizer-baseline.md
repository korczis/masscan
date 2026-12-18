---
schema: knowledge/v1
id: sanitizer-baseline
kind: knowledge
class: fact
title: "What AddressSanitizer and UBSan report on an unchanged tree"
description: "The existing sanitizer findings, so that a new one can be told from an old one."
status: verified
epistemics: observed
date: 2026-12-18
tags:
  - testing
  - security
  - defect
provenance:
  origin: authored
  derived_from:
    - file:src/templ-payloads.c
    - file:src/proto-http.c
    - file:src/crypto-primegen.c
---

# What AddressSanitizer and UBSan report on an unchanged tree

Commit `309b2a5`, Apple clang 21 on arm64 macOS, built and run as in
`.ai/repo/workflows/verify-a-change.md`. The plain `--selftest` passes; these are found beneath it.

| where | finding | cause |
|---|---|---|
| `src/templ-payloads.c`, `partial_checksum()` | 1-byte global over-read, at start-up of every run | reads `px[i + 1]` for an odd length; the comment there admits it |
| `src/proto-http.c`, `_http_insert()` | heap over-read | shrinks the buffer with `REALLOC` before `memmove` copies the tail out of its old position |
| `src/crypto-primegen.c` | index out of bounds for `uint32_t[4004]` | treats a two-dimensional array as one flat array |
| `crypto-blackrock.c`, `proto-icmp.c`, `proto-smb.c`, `proto-zeroaccess.c`, `util-extract.c` | left shift into the sign bit | a byte shifted by 24 as `int` |

The `_http_insert()` case matters most: once `realloc` has given the memory back, the bytes it
moves are no longer guaranteed. It happens when a replaced request field gets shorter, so it
depends on the operator's `--http-*` options, not on data from the network.

Because of the first finding an AddressSanitizer build stops at start-up unless it was built with
`-fsanitize-recover=address` and runs with `ASAN_OPTIONS=halt_on_error=0`. Remove a row here in
the change that fixes it.

# Evidence

Sanitizer run of 2026-12-18 over an export of `309b2a5`.
