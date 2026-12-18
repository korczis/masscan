---
schema: adr/v1
id: adr-0004
kind: adr
title: "Threads are paired per adapter and meet only in lock-free rings"
status: proposed
date: 2026-12-18
tags:
  - concurrency
  - performance
related:
  - rule:project.hot-path-stays-cheap
  - file:src/main.c
  - file:src/stack-queue.c
  - file:src/rte-ring.c
  - file:README.md
provenance:
  origin: extracted
  derived_from:
    - file:src/main.c
    - file:src/stack-queue.c
    - file:src/rte-ring.c
    - file:README.md
---

# 4. Threads are paired per adapter and meet only in lock-free rings

## Context

At the target rates a contended mutex, with its system call and cache-line bouncing, costs more
than sending the packet.

## Decision

Each adapter gets one transmit and one receive thread. The configuration, `struct Masscan`, is
`const` to both. When the receive thread must send something (ACK, banner request, RST, ARP
reply) it takes a buffer from `packet_buffers` and queues it on `transmit_queue`; the transmit
thread drains that queue before it sends new probes. Both rings are created single-producer and
single-consumer. Shutdown is signalled by the volatile flags `is_tx_done` and `is_rx_done`.

## Alternatives rejected

- A mutex around the adapter: contention on the hottest path.
- Sending from the receive thread: bypasses the rate limit.

## Consequences

- There is no mutex in `src/`.
- A third thread that touches either ring breaks the single-producer, single-consumer contract.
- Replies count against `--rate`, so a busy banner scan sends fewer new probes.
- Output and the connection table belong to the receive thread and need no locking.
