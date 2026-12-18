---
id: project.protocol-ids-are-append-only
version: 1
kind: rule
title: Protocol identifiers are append-only
description: The numbers of enum ApplicationProtocol are stored in binary scan files, so existing values never change.
statement: Add a new PROTO_ value at the end of enum ApplicationProtocol, directly before PROTO_end_of_list, and never reorder, renumber or remove one.
status: active
class: blocking
depends_on: []
tags: [compatibility, output]
---

# Rationale

`masscan-app.h` warns that the constants are used in files: `out-binary.c` writes the number and
`in-binary.c` reads it. A renumbered value makes old scans decode as the wrong protocol, with no
error. `PROTO_ERROR` is a stored value too, so a new one goes after it, not before it.

# Required behaviour

- A new value also gets its name in both directions in `masscan-app.c`.
- The binary record layouts in `out-binary.c` follow the same principle: a new layout is a new
  record type, and the reader keeps the old ones.

# Verification

`masscan_app_selftest()` pins three values (7, 15 and 31). An insertion after 31 passes it, so a
reviewer checks the position. Pin the last value when you add one.
