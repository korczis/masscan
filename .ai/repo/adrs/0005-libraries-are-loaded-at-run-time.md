---
schema: adr/v1
id: adr-0005
kind: adr
title: "Optional libraries are loaded at run time; the build needs only a C compiler"
status: proposed
date: 2026-12-18
tags:
  - build
  - portability
related:
  - rule:project.builds-with-a-compiler-alone
  - file:src/stub-pcap.h
  - file:src/stub-pcap.c
  - file:src/stub-pfring.c
  - file:src/stub-lua.c
  - file:Makefile
provenance:
  origin: extracted
  derived_from:
    - file:src/stub-pcap.h
    - file:src/stub-pcap.c
    - file:src/stub-pfring.c
    - file:src/stub-lua.c
    - file:Makefile
---

# 5. Optional libraries are loaded at run time; the build needs only a C compiler

## Context

masscan is built on many systems, often on a bare server. libpcap headers, PF_RING and Lua are
not always there, and most features need only one of them.

## Decision

`stub-pcap.c`, `stub-pfring.c` and `stub-lua.c` declare the types and function pointers they
use and resolve them with `dlopen()` or `LoadLibrary()`. No third-party header is included and
nothing beyond the C runtime and system libraries is linked.

## Alternatives rejected

- Linking libpcap: makes its development package a build requirement.
- Vendoring the libraries: more code to patch, and PF_RING must match its kernel module.

## Consequences

- `make` works on a fresh machine, and CI passes whether or not libpcap-dev was installed.
- A missing library is a run-time message, not a build error.
- The stubs' declarations must match the libraries' ABI by hand.
