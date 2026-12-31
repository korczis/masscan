---
id: project.every-result-has-a-page
version: 1
kind: rule
title: Everything the server's page names has a page, and every line leads to one
description: A network, scan, address, port, operation or option shown by the server's page is a link to a page of its own, results are shown as a tree, and what the tree computes is proved of a model the code is held to.
statement: Show what scans found as network, scan, address and port; link every name through to() in web/src/tree.js to a page of its own; and change web/src/tree.js only together with its model in proofs/.
status: active
class: blocking
depends_on: [project.surfaces-are-derived@1, project.nothing-shown-untested@1]
tags: [ui, testing, proofs]
---

# Rationale

The owner ordered on 2026-12-30 that results are shown as a hierarchy, not as a flat list in which one
network stood five times, and that every line can be clicked, has an address and leads to a detailed page.
What is not enforced, tested in full, measured, proved, documented and deployed does not count as done.

# Required behaviour

- Scans stand under their network, addresses under their scan, ports under their address. The figures of
  a network are those of its last complete scan, never a sum over scans.
- A line has a name that is a link, and a click on the line does what the link does. A line without a
  page of its own opens what is under it.
- A mark for "no answer recorded" is never worded or coloured as "closed", and a port that one of two
  scans did not ask is never called gone.
- Things over scans are columns on every width: a scan is named once, in the head, with its label, and its
  marks stand under it. Numbers that are compared are drawn from one line, and a state is a badge with its word.
- What is computed from records is in `web/src/tree.js`, without an element, and is run by the page, the
  tests and the benchmark alike.
- The page of a thing is on the machine of its operator and behind its token. Nothing of a scanned network
  is made for a search engine; the public site describes the feature instead.

# Failure behaviour

The walk in `tests/web/page.test.mjs` fails for a line that leads nowhere, a link that does not arrive and
two pages with one title. It fails at every width from a phone to a wide desk, in the font of the
system and in a wide one, for a torn word, a table without columns on a desk, for text that leaves its
column or its line, and for a date or a number that is broken in two. The same suite fails for a line of the page's code no test ran. The gate `proofs`
fails for a proof with a gap and for an answer of the code that is not the model's.

# Verification

```sh
node --test tests/web/page.test.mjs
node --test tests/web/tree.test.mjs tests/surfaces/proofs.test.mjs
```
