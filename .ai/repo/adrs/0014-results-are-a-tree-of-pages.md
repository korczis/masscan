---
schema: adr/v1
id: adr-0014
kind: adr
title: "Results are one tree, and everything in it has a page"
status: proposed
date: 2026-12-30
tags:
  - surfaces
  - ui
related:
  - rule:project.every-result-has-a-page
  - file:.ai/repo/adrs/0009-surfaces-are-derived-from-one-contract.md
  - file:web/src/tree.js
  - file:proofs/Tree.lean
provenance:
  origin: authored
  derived_from:
    - file:web/src/tree.js
    - file:web/src/found.js
---

# 12. Results are one tree, and everything in it has a page

## Context

The page listed jobs one below the other. Five scans of one network were five equal lines, and nothing said
which addresses they had in common or what changed. The owner asked for a hierarchy, and for a page behind
every line.

## Decision

- The levels are network, scan, address and port. A network is the sorted ranges of a plan, so the same
  question asked in another order is the same network.
- It is a table with buttons that open a line in place, not an ARIA tree grid: a screen reader reads it as
  the table it is, and every name stays an ordinary link.
- The figures of a network come from its last complete scan. Scans are looks at the same hosts, not parts of
  a whole, so they are never added up, and no treemap or sunburst is drawn of them.
- The pages are made in the browser from `jobs.list` and `jobs.results`. No operation was added: a network, an
  address and a port are views of what jobs keep, and every other surface can ask for the same records.
- What is computed is in `web/src/tree.js` alone. Its model is proved in Lean, and the code is held to the
  model's answers on common cases.

## Alternatives rejected

- **A drawer for one address.** It covered the table it explained, and had no place for its history.
- **An index of addresses in the server.** It would answer faster over many scans, and would be a second
  store beside the files of the jobs. The page reads at most 8 scans instead, and says so.
- **Proving the JavaScript itself.** No tool here does. A model with common cases says less, and the
  documentation says how much.

## Consequences

Lean is needed to change the tree, not to build or run anything. An address page is as old as the jobs the
server keeps (`--keep-jobs`).
