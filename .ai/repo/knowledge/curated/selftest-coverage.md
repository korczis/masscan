---
schema: knowledge/v1
id: selftest-coverage
kind: knowledge
class: fact
title: "What --selftest covers and what it only appears to cover"
description: "Which selftests are never reached or check nothing, so a green make test is read correctly."
status: verified
epistemics: observed
date: 2026-12-18
tags:
  - testing
provenance:
  origin: authored
  derived_from:
    - file:src/main.c
    - file:src/proto-banner1.c
    - file:src/crypto-blackrock2.c
    - file:src/xring.c
---

# What --selftest covers and what it only appears to cover

Read at commit `309b2a5`. `make test` passes there.

- **Called, with assertions:** the list under `case Operation_Selftest` in `src/main.c`.
  `banner1_selftest()` in turn calls the SSL (both tables), SMB, HTTP, Telnet and RDP selftests.
- **Nobody calls them:** `blackrock2_selftest()` and `xring_selftest()`.
- **Stubs that only `return 0`, and are not called either:** FTP, IMAP4, memcached, Minecraft,
  POP3, SMTP, SSH, VNC and versioning. The `selftest` member of `struct ProtocolParserStream`
  is filled in, but `banner1_selftest()` calls only the five protocols above.
- **Out of reach:** the transmit and receive threads, adapters and live TCP connections.

A change to one of the stubbed parsers is therefore untested however green the run is.

# Evidence

`grep -n 'selftest' src/main.c src/proto-banner1.c`, and for each definition a search for callers.
