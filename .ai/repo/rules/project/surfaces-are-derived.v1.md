---
id: project.surfaces-are-derived
version: 1
kind: rule
title: Every function of the command line is on every surface, derived from one contract
description: HTTP, MCP, WebMCP, GraphQL, the command line, the web forms, the reference documents and the public site come from .ai/repo/surface/, and nothing is declared a second time.
statement: Change an option, operation or limit in .ai/repo/surface/ and derive everything else; never add a route, tool, form field, allowlist or pass-through argument by hand.
status: active
class: blocking
depends_on: [project.no-probe-without-authorization@1, fleet.done-means-deployed-and-verified@1]
tags: [surfaces, safety]
---

# Rationale

adr-0009, adr-0011. A surface written by hand forgets an option or a check sooner or later.

# Required behaviour

- A name added to masscan's parser gets an entry in `options.yaml` in the same change: an input, an
  operation, a switch of the operator, or a refusal with its reason.
- A public function added to the C code is reached from `main()` or listed in `functions.yaml` with the
  reason. The linker decides which.
- No surface has a check of its own for scope, rate or input. They are in `policy.rs` and the
  contract.
- No operation takes arguments masscan would receive unread.
- The server never links masscan, never runs as root and never lets a caller name a path.
- All surfaces of a service run in one process with one engine and one budget (adr-0011). A start begins
  no scan, and a stop leaves none running.
- An operation has, on every surface that applies, its types, an example, a call by
  `tests/surfaces/parity.test.mjs`, a benchmark, and a page of the site; and at least one test that names
  it. `web/existence.mjs` computes this matrix, and no gap in it can be listed as an exception. The same holds for each option of
  masscan, also one that no caller sets: every surface answers for it, the answer has a benchmark, and it has a page.
- Every operation does its real work in a test over every surface, and every parameter of the OpenAPI
  document is in a successful request over HTTP, MCP and WebMCP. An option of a scan is judged by its
  effect on a real scan. `tests/lan/endpoints.test.mjs` compares what was sent with the served document.
- Every line of the server, of its page and of the site's scripts is run by a test.
- Documents show numbers and examples through `web/docs.mjs`, never typed. A change to a surface
  changes the Markdown that describes it and the site in the same commit.
- The public site loads nothing from another host, sends nothing, and holds no address, host name or
  path of a real machine.

# Verification

`masscand closure`, `masscand generate --check`, `node web/build.mjs --check`,
`node web/docs.mjs --check`, `node web/site/build.mjs`, the Rust tests with no uncovered line, the
suites of `web/suites.json` and the site audit. CI runs all of them in `.github/workflows/surfaces.yml`,
publishes the site only when they pass, and runs the browser tests and the audit again on
production. `node web/site/published.mjs` refuses to finish a task whose commit production does not
serve.
