---
id: project.hot-path-stays-cheap
version: 1
kind: rule
title: The transmit path takes no lock, no allocation and no avoidable system call
description: Per-packet code in the transmit loop and the receive loop stays free of mutexes, heap allocation and logging at default verbosity.
statement: Add no mutex, heap allocation, system call or default-level log to the per-packet path of transmit_thread or receive_thread, and hand packets between threads only through the rings in stack-queue.c.
status: active
class: blocking
depends_on: []
tags: [performance, concurrency]
---

# Rationale

adr-0001 and adr-0004. The README budgets about 100 nanoseconds per packet at the design rate.

# Required behaviour

- `struct Masscan` is read-only once the threads run.
- Work per target is computed from the index, not looked up in a structure that grows with the
  range.
- A change that claims or risks a speed difference reports before and after from the same
  machine: `bin/masscan --benchmark` (it exits 1 even when it succeeds), or the README's `--offline` run. Run nothing else on the
  machine while it measures.

# Verification

A reviewer reads the diff of the two loops.
