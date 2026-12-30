---
id: project.a-page-speaks-one-language
version: 1
kind: rule
title: A page exists in another language only when all of it is translated
description: The Czech pages are made from the finished English ones and a catalogue. A text without a translation, a translation no page uses, and words a script writes past the catalogue stop the build.
statement: Translate a page by adding its texts to web/site/i18n, take its kind off the pending list only when no text is missing, and never write a page, a route or a link of one language by hand.
status: active
class: blocking
depends_on: [project.the-public-site-is-live@1, project.every-page-shows-its-subject@1]
tags: [documentation, pages, ui]
---

# Rationale

The owner asked for the sites in Czech and English with a switch (2026-12-30). A second set of pages
would grow apart from the first, and a page half translated is worse than an English one. So there is
one set of pages, and a language is a catalogue over it.

# Required behaviour

- `web/site/i18n/languages.yaml` names the languages and, under `pending`, the kinds of pages that have no
  translation yet. That list may only shrink.
- A catalogue in `web/site/i18n/<language>/` maps the English text, with marks for links and code
  (`<t1>…</t1>`, `<t2/>`) and for numbers (`<n1/>`), to its translation. A word that is the same in both says
  `{ same: true }`. A text that counts gives the forms `one`, `few`, `many` and `other`.
- The names of tests, operations, tools, routes, options and switches come from the data and stay as they are.
  An entry for one is refused. In Markdown, a value that is measured or changes by itself stands as code.
- What a script writes goes through `say('…')`, in the markup `$say('…')`, with `{1}` for a value.
- The switch, `hreflang`, the addresses, the sitemap and the search of a language are derived.
- An address, a stored choice and an id are never translated.

# Failure behaviour

`node web/site/build.mjs` ends with exit 1 and names the text without a translation, the entry no page
uses, the kind that is pending and does not exist, and the words that are bound without `say`. The gate
`site` runs it in CI before every publication, and the pre-push hook on this machine.

# Verification

```sh
node web/site/build.mjs
node --test tests/web/languages.test.mjs
node --test --test-name-pattern 'changes its language' tests/web/site.test.mjs
```
