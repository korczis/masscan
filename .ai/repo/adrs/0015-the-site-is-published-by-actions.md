---
schema: adr/v1
id: adr-0015
kind: adr
title: "GitHub Pages takes the site from GitHub Actions, not from a branch"
status: accepted
date: 2026-12-30
tags:
  - pages
  - publication
related:
  - rule:project.the-public-site-is-live
  - file:.github/workflows/surfaces.yml
  - file:web/site/published.mjs
provenance:
  origin: authored
---

# 15. GitHub Pages takes the site from GitHub Actions, not from a branch

## Context

The rule project.the-public-site-is-live asks that a reader is sent to HTTPS, and `production.yml`
fails every day because nobody is. On 2026-12-30 GitHub answered every attempt to enforce HTTPS with
"The certificate does not exist yet", and refused to remove and set up Pages again ("Deactivating
GitHub pages for this repository is not allowed"). The site itself answers over HTTPS. Three other
sites of the same account are published by Actions and enforce HTTPS; this one alone was published from
the branch `gh-pages`, which the fork has had since 2013.

The owner was asked in session 10bc3c34-d1fa-4681-a54e-988d25e38663, in Czech:

> Mám způsob publikování změnit?

Answer: **"Přejít na Actions (Recommended)"**: move to Actions. The question named the cost: a few
minutes without the site are possible, and it is not certain that GitHub then makes a certificate. The
owner had asked for HTTPS twice before ("Zapnout (Recommended)", "Ano, založit znovu (Recommended)").

## Decision

- The job `deploy` of `surfaces.yml` hands the tested artifact `site` to `actions/deploy-pages`. It
  refuses a site whose `revision.txt` names another commit.
- Pages are set to `build_type: workflow`. A publication by hand runs that job again.
- `web/site/deploy.sh` is gone. The branch `gh-pages` stays as it is and nothing writes to it.

## Rejected

- **Asking GitHub's support and waiting.** The daily check would stay red and could hide another fault.
- **Leaving it.** The same, and a reader who types the address without `https` stays without it.

## Consequences

- The last sites are no longer commits. What was published is the artifact of its run, kept for as long
  as GitHub keeps artifacts, and each commit can be built again.
- To go back, set `build_type: legacy` with the source `gh-pages` and revert this change.
- If GitHub makes no certificate this way either, the check stays red and says why. It is not relaxed.
