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
    - file:src/main.c
    - file:src/main-conf.c
    - file:src/proto-banner1.c
    - file:src/proto-http.c
    - file:src/proto-imap4.c
    - file:src/stack-tcp-core.c
---

# Defects seen while reading the code, not fixed

- **An SMTP server that greets with several lines is reported as FTP.** In `patterns[]` only `220 `
  is told apart by the port, `220-` is not.
- **The IMAP4 parser starts TLS even when the server refuses.** It reads the tag of the answer to
  STARTTLS, but not whether `OK`, `NO` or `BAD` follows.
- **With several adapters the receive threads share one HTTP request.** Each thread edits the global
  `banner_http` when it starts, without a lock.
- **`http_change_field()` is wrong for a request that has no blank line at its end**: it takes the
  length of the added line ending for the length of the request. masscan's own request always ends
  with a blank line, so nothing reaches this today.

- **`--data-length`, `--min-packet` and `--reason` are stored and never read, and the file of
  `--nmap-service-probes` is read and never used.** The contract lists them as without effect, so no surface
  offers them.

Remove an entry in the change that fixes it.

# Evidence

The SMTP entry was seen by running the parser on 2026-12-18. The others were read in the named
files.
