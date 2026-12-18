---
schema: knowledge/v1
id: building-and-its-traps
kind: knowledge
class: lesson
title: "Build behaviour that surprises"
description: "What a command-line CFLAGS replaces, when a full rebuild happens and where the version string comes from."
status: verified
epistemics: observed
date: 2026-12-18
tags:
  - build
provenance:
  origin: authored
  derived_from:
    - file:Makefile
    - file:src/masscan-version.h
---

# Build behaviour that surprises

- **Any header change rebuilds everything**, because each object depends on `src/*.h`. A changed
  flag rebuilds nothing: run `make clean` after changing `CFLAGS`.
- **`make CFLAGS=...` replaces the Makefile's value whole**, with `-I.`, `-Wall` and `-O2`. Put back
  what you need.
- **Objects are in `tmp/` and the binary in `bin/`**, both ignored by git. Two builds with different
  flags need two copies of the tree.
- **There are two versions.** `masscan-version.h` holds the release string; `git describe --tags`
  is compiled into `main-conf.o` only. A shallow clone or an exported tree has no tag to describe.
- `make install` writes to `/usr/bin` unless `PREFIX` or `DESTDIR` is set.

# Evidence

The Makefile, and builds on 2026-12-18 in this checkout and in an exported copy.
