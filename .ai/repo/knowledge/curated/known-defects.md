---
schema: knowledge/v1
id: known-defects
kind: knowledge
class: fact
title: "Defects seen while reading the code, not fixed"
description: "Small verified defects outside the sanitizer findings, so nobody rediscovers them or relies on the behaviour."
status: verified
epistemics: observed
date: 2026-12-18
tags:
  - defect
provenance:
  origin: authored
  derived_from:
    - file:src/stack-tcp-core.c
    - file:src/proto-smb.c
    - file:src/proto-memcached.c
---

# Defects seen while reading the code, not fixed

- **With several adapters the receive threads write the same globals when they start**, without a
  lock: the SSL hello of `--heartbleed`, `--ticketbleed` and `--sslv3`, the SMB hello of `--smbv1`,
  and the memcached patterns. Every thread writes equal contents, so no wrong answer is known, but a
  thread that starts late replaces what another one may be reading. The HTTP request was such a
  global too, and there the contents differed; now each `struct Banner1` has its own.

- **`--data-length`, `--min-packet` and `--reason` are stored and never read, and the file of
  `--nmap-service-probes` is read and never used.** The contract lists them as without effect, so no surface
  offers them.

Remove an entry in the change that fixes it.

# Evidence

Read in the named files on 2026-12-18.
