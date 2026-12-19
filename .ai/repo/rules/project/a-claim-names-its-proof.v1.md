---
id: project.a-claim-names-its-proof
version: 1
kind: rule
title: A claim of the site leads to the test that proves it, and to its result
description: Every point a feature page claims names the tests that prove it. The site links each claim to the row of its test, its last result and its source, and is not built when a proof is missing, unknown or did not pass.
statement: Write no claim in web/site/features.yaml without naming, under proofs, a test that passed and that fails when the claim is false.
status: active
class: blocking
depends_on: [project.the-public-site-is-live@1, project.surfaces-are-derived@1]
tags: [documentation, testing, pages]
---

# Rationale

The owner ordered on 2026-12-18: what is claimed or presented must be covered by tests, be clickable,
and show the results of its tests, so that a reader can check it. When the claims were first connected,
three of thirty-nine had no test: that a refused option says why, that a plan starts nothing, and that
text from a scanned host is marked as untrusted. They were true, and nothing would have noticed the day
they stopped being true.

# Required behaviour

- A point in `features.yaml` has an entry under `proofs` with at least one test, as
  `suite: name of the test`, from the suites in `web/suites.json`.
- The test fails when the claim is false. A test that only touches the same subject is no proof; a
  reviewer decides this, because no program can.
- A claim no test can decide is reworded until one can, or it is removed.
- A renamed test takes its claims with it in the same change.
- The page `/claims/` lists every claim with its tests. It is derived, like the link under each point of
  a feature page.

# Failure behaviour

`node web/site/build.mjs` ends with exit 1 and names the feature, the claim and the test when a claim
has no proof, when a proof names no claim, and when its test does not exist, failed or was skipped. The
gate `site` runs it in CI before every publication.

# Verification

```sh
node web/site/build.mjs
node --test --test-name-pattern 'stop the build|every claim' tests/web/site.test.mjs
```
