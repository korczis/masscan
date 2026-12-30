---
id: project.every-page-shows-its-subject
version: 1
kind: rule
title: Every page of the site shows what it is about, and is connected to the others
description: Each page states its kind and draws its figure, its facts and its connections from its own data, through one component. The site is not built when a page shows nothing of its subject without a reason, or stands alone.
statement: Give every page of web/site a kind from mastheads.mjs whose figure is drawn from the data of that page, link what a text names to its page, and never write a header, a figure or a list of related pages for one page by hand.
status: active
class: blocking
depends_on: [project.the-public-site-is-live@1, project.a-claim-names-its-proof@1, project.surfaces-are-derived@1]
tags: [documentation, pages, ui]
---

# Rationale

The owner found every page of the site austere, little interactive and little connected (2026-12-30).
It was so: 234 of 264 pages had no figure, all of them had the same header, and 88 had less than a
hundred words. Five of five voters asked for the same: one figure at the top, from the page's own data,
in one component, and no ornament.

# Required behaviour

- A page has a `kind`, and a page about one thing has that thing as its `subject`. A new kind is one
  entry in `mastheads.mjs`: an icon, a name, facts that lead somewhere, and a figure.
- A figure is one of the shapes of that file and holds data only. Where a page opens with a figure of its
  own, its kind says so in words, as the reason it has none.
- A figure is in the markup. It needs no script and loads no library.
- What an option does is what masscan answered in a test (`echo` in `verified.json`), not what somebody
  believes. Where masscan says nothing, the page says that.
- Code in a text that names an operation, an option, a switch or a suite leads to its page.
- A heading leads to the page of what it names. A word, a reason or a question that headings use is an entry of
  `topics.yaml`, which has a page. Each claim, each part of a document and each step has a page too.
- A number on a card leads to the list it counts, and a call the site shows opens with its values filled in.
- A count short of the whole ("340 of 368") says in the same sentence what the others are. A tile counts what is
  covered, so an option masscan refuses counts when every surface says that it does.
- Which pages mention a page is read from the links. Nobody writes such a list.

# Failure behaviour

`node web/site/build.mjs` ends with exit 1 and names the page that is of no kind, that shows nothing
of its subject, that has an unknown icon, or that is an island: it leads to no other subject, and none leads
to it. It also names a kind no page uses, a heading that leads nowhere, and a topic that names a page,
a figure or a test that does not exist, and a count short of the whole that is silent about the rest. The gate `site` runs it in CI before every publication, and
the pre-push hook on this machine.

# Verification

```sh
node web/site/build.mjs
node --test --test-name-pattern 'shows its subject|speak of it|heading leads|a topic that' tests/web/site.test.mjs
```
