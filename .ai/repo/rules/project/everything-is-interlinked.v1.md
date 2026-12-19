---
id: project.everything-is-interlinked
version: 1
kind: rule
title: Every thing the product holds has its own interactive page, and every mention of it links there
description: Operations, options, handler packages, proof claims, test suites, rules and gates each have one derived, routable page on the site and in the daemon UI, driven from the same data; a mention anywhere links to it, and an interactive view shows what has state.
statement: Derive one page per entity from the data that defines it, link every mention through the one link function, and add no entity, page or mention that the link gate cannot resolve.
status: active
class: blocking
depends_on: [project.surfaces-are-derived@1, project.the-public-site-is-live@1]
tags: [site, ui, ux, links]
---

# Rationale

The owner, 2026-12-19, verbatim: "muzes vse jeste vic zinteraktivnit/prolinkovat a do budoucna
enforce". A capability a reader cannot reach from where it is mentioned does not exist for that reader,
and a list typed by hand goes stale the first time the data changes.

# Required behaviour

- One route per entity, derived from its source: an operation from `operations.yaml`, an option from
  `options.yaml`, a handler package from `handlers/<id>/manifest.yaml`, a proof claim from
  `proofs/Packet/Audit.lean`, a suite from `web/suites.json`, a rule from `.ai/repo/rules/`.
- A mention of an entity (in a page, a table, a graph node, a test result) links to its page; the
  pipeline graph's nodes and a package's proof claims are links, not labels.
- What has state (a capture session, a package's revisions, a stream) is an interactive view with its
  state in the URL, not a static picture.
- The site build refuses a link to a missing route, a route nothing links to and an entity without a
  page; the refusal names the entity and the file.

# Verification

The `site` gate (`tests/web/site.test.mjs` and `web/site/audit.mjs`) and the `docs` gate.
