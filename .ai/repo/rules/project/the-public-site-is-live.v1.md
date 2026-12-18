---
id: project.the-public-site-is-live
version: 1
kind: rule
title: This fork publishes its site, and production serves the trunk
description: https://korczis.github.io/masscan/ is part of the product. GitHub Pages stays on, every push to master publishes the site from its own test results, and a task is finished only when production serves it.
statement: Keep GitHub Pages on for this fork, publish the site from master on the branch gh-pages with web/site/deploy.sh only, and finish no task whose commit https://korczis.github.io/masscan/ does not serve and prove.
status: active
class: blocking
depends_on: [project.surfaces-are-derived@1, fleet.done-means-deployed-and-verified@1, fleet.public-surfaces-stay-modern@1]
tags: [pages, publication, ci]
---

# Rationale

The owner ordered it for this fork explicitly on 2026-12-18. A fork has GitHub Pages off until someone
turns them on, and a site that a person must remember to publish is stale within a week.

# Required behaviour

- GitHub Pages of `korczis/masscan` are on, public, serve the branch `gh-pages` and send a reader to
  HTTPS. A publication is a commit on top of the last one; the branch is never rewritten.
- `surfaces.yml` publishes every push to `master`: `deploy` runs only after the real scan and the
  tests passed, and `verify` tests the served pages in a real Chrome. A publication by hand takes the
  artifact `site` of a run that passed and runs the same `web/site/deploy.sh`, nothing else.
- The install command every page shows is run for real, with a build from source, before a site is
  published (`install`), on the published site after it (`verify`), and every day on Linux and macOS.
  A stand-in for the build proves the refusals only.
- `production.yml` asks every day whether production still serves the trunk and still passes the
  site audit. A red run is repaired by publishing, never by relaxing the check.
- The policy's `finish_requires` holds `publication_current`, and the gate `published` answers it.
- The README links to the site, and the site to the repository.
- Nothing above is removed or renamed without a decision record that supersedes this rule.

# Failure behaviour

`node web/site/published.mjs --wired` exits 1 and names each part of the list above that the
repository no longer has. It runs in CI and before every push. `node web/site/published.mjs` exits 10
until production serves the commit and 12 when it cannot tell; `majordomus finish --outcome
completed` refuses both.

# Verification

```sh
node web/site/published.mjs --wired       # this repository still publishes its site
node web/site/published.mjs --pages       # GitHub Pages are on, as this rule wants them
node web/site/published.mjs               # production serves this commit, and proved it
node web/site/audit.mjs https://korczis.github.io/masscan/
INSTALL=https://korczis.github.io/masscan/ node --test tests/service/install.test.mjs   # its install command installs
```
