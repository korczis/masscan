---
schema: knowledge/v1
id: sanitizer-baseline
kind: knowledge
class: fact
title: "AddressSanitizer and UBSan report nothing, and a gate keeps it so"
description: "The sanitizer baseline is empty, so every finding is new. What the gate runs, and what it does not reach."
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
    - file:tests/sanitize.sh
    - file:src/main-status.c
    - file:src/stack-tcp-core.h
---

# AddressSanitizer and UBSan report nothing, and a gate keeps it so

`make sanitize` (`tests/sanitize.sh`) builds with
`-fsanitize=address,undefined -fno-sanitize-recover=all`, which stops at the first finding. It runs
the selftests, the commands that only print, and offline scans of every packet type, and it reports
nothing. A finding is therefore new: fix it, and do not add it to a list.

It says nothing about code that these runs do not reach: everything that happens when a target
answers outside the selftests. The selftests of the stream parsers give a parser each segment in
memory of exactly its own size, so this build notices a read past the end of a segment.

A byte shifted left by 24 as `int` is undefined when the byte is 128 or more. `src/` no longer has
such a shift; cast the byte to `unsigned` first.

Leaks are not checked, because masscan keeps its configuration until it ends.

# Evidence

Runs of 2026-12-18 with Apple clang 21 on arm64 macOS; CI runs the gate on Linux with gcc as well.
Its first run found the conversion of an infinite time to an integer in `main-status.c`, which every
scan passed in its first second.
