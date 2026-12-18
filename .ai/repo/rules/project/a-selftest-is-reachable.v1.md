---
id: project.a-selftest-is-reachable
version: 1
kind: rule
title: A selftest counts only when --selftest reaches it
description: New or fixed logic comes with a selftest that the Operation_Selftest list calls directly or through another selftest.
statement: Cover new or changed logic with assertions in the module selftest and make sure the Operation_Selftest list in main.c reaches it; a selftest that returns 0 without checking anything is not a test.
status: active
class: blocking
depends_on: []
tags: [testing]
---

# Rationale

adr-0008. Registration is by hand, and several selftests exist that nothing calls or that only
return 0: see `.ai/repo/knowledge/curated/selftest-coverage.md`.

# Required behaviour

- A new module's selftest is added to the list in `main.c`. A stream protocol's is called from
  `banner1_selftest()`: filling the `selftest` member of the table is not enough.
- A defect fix adds a case that fails without the fix.
- What a selftest cannot reach (threads, adapters, a live connection) is named in the report as
  untested.

# Verification

Break the new assertion on purpose once and see `make test` fail, then restore it.
