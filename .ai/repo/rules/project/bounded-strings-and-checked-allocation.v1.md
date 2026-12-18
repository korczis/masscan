---
id: project.bounded-strings-and-checked-allocation
version: 1
kind: rule
title: Bounded string functions and checked allocation
description: Banned libc string functions stay banned and new allocations go through the aborting wrappers.
statement: Include util-safefunc.h and use safe_strcpy and snprintf instead of the functions it poisons, and allocate with MALLOC, CALLOC, REALLOC, REALLOCARRAY or STRDUP from util-malloc.h.
status: active
class: blocking
depends_on: []
tags: [security, c]
---

# Rationale

`util-safefunc.h` redefines `strcpy`, `strcat`, `sprintf`, `sscanf`, `strtok` and others to names
that do not exist, so their use fails to build. That protects only a file that includes it. The
upper-case allocators abort on exhaustion, and `REALLOCARRAY` also checks the multiplication.

# Required behaviour

- A new `.c` file that handles strings includes `util-safefunc.h`.
- New code does not call `malloc`, `calloc`, `realloc` or `strdup` directly. Older direct calls
  exist, for example in `main-conf.c` and `proto-mc.c`; they are not a precedent.
- Never `#undef` a poisoned name to get around it.

# Verification

The build catches the poisoned functions where the header is included; a reviewer catches the
rest.
