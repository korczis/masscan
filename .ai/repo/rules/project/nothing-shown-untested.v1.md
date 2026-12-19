---
id: project.nothing-shown-untested
version: 1
kind: rule
title: What the site or a document shows works for a reader who has only that page
description: Every command, request and file a page or a Markdown document shows is run as it is shown, from the reader's position, before it is published. What cannot be run is listed with its reason.
statement: Publish no command, request or file that tests/web/reader.test.mjs did not run as it is shown, or that tests/web/shown.yaml does not list with the reason and the suite that runs it.
status: active
class: blocking
depends_on: [project.the-public-site-is-live@1, project.no-probe-without-authorization@1]
tags: [documentation, testing, pages]
---

# Rationale

On 2026-12-18 three shown commands failed on the owner's machine in one evening with every gate
green: the install script answered 404, the requests of 118 pages went to another program on port
8080 because no page said to start the server, and `masscan --call` started an older masscan of a
package. Each had a test, and each test had prepared its own place: a free port, a running server,
only the new programs on the PATH. The owner ordered: nothing without full coverage, edge cases
included, goes into the documents or the code.

# Required behaviour

- A test of something shown starts from what a reader has: the published text alone, another program
  on the usual port, an older program of the same name on the PATH, and no server until the page's
  own command starts one.
- A page that shows a request shows first the command that starts what answers it.
- A shown command has nothing left to fill in and runs as it is pasted.
- The test that runs shown commands sends nothing and changes nothing outside its own directory. It
  refuses what it does not know to be harmless, before it runs it.
- A command that is not run stands in `tests/web/shown.yaml` with its reason, and with the suite that
  runs it where there is one. An entry that nobody shows any more fails the test.

# Verification

```sh
node web/site/build.mjs && SITE=web/public node --test tests/web/reader.test.mjs
```
