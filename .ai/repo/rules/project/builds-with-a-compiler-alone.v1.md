---
id: project.builds-with-a-compiler-alone
version: 1
kind: rule
title: The build needs a C compiler and nothing else
description: No third-party header, linked library or generator becomes a build requirement, and platform differences stay behind the portability layers.
statement: Keep src/ buildable with cc src/*.c on Linux, macOS, the BSDs and Windows; load an optional library at run time through a stub module and keep platform code in the pixie-, rawsock- and stub- files.
status: active
class: blocking
depends_on: []
tags: [build, portability]
---

# Rationale

adr-0005. The README promises that a C compiler is enough and that compiling all of `src/*.c`
together works.

# Required behaviour

- Standard C, without compiler extensions outside the portability layers.
- A new optional library follows `stub-pcap.c`: own declarations, resolved at run time, and a
  clear message when it is absent.
- The Makefile picks up a new `src/*.c` by wildcard. `vs10/masscan.vcxproj` and
  `xcode4/masscan.xcodeproj` list files by name, so a new file is added to both.

# Verification

`make` on a machine without libpcap headers. CI builds on Linux and macOS; nothing here builds
the Windows or Xcode projects, so say so when a change touches them.
