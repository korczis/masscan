---
schema: knowledge/v1
id: selftest-coverage
kind: knowledge
class: fact
title: "What --selftest covers and what it only appears to cover"
description: "Which selftests check nothing and what no selftest can reach, so a green make test is read correctly."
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
    - file:src/proto-mc.c
    - file:src/proto-versioning.c
    - file:src/scripting-banner.c
---

# What --selftest covers and what it only appears to cover

- **Called, with assertions:** the list under `case Operation_Selftest` in `src/main.c`.
  `banner1_selftest()` in turn calls the selftests of SSL (both tables), SMB, HTTP, Telnet, RDP, FTP,
  IMAP4, memcached, POP3, SMTP, SSH and VNC.
- **Stubs that only `return 0`, and are not called either:** Minecraft (`proto-mc.c`), versioning
  and scripting. The `selftest` member of `struct ProtocolParserStream` is filled in for them, but
  `banner1_selftest()` does not call it. A change to one of these three is untested however green
  the run is.
- **Only the server's side of a conversation.** The parsers are tested on what a server says, whole
  and byte by byte, through `banner1_selftest_stream()`. What masscan sends back is not checked,
  because there is no connection.
- **Out of reach:** the transmit and receive threads, adapters and live TCP connections.

# Evidence

`grep -n 'selftest' src/main.c src/proto-banner1.c`, and for each definition a search for callers.
