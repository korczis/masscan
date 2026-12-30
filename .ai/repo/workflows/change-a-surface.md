# Change an option, an operation or a limit

Rule `project.surfaces-are-derived` applies. Start in `.ai/repo/surface/`; its `README.md` says what
each file holds.

1. Edit the contract. For a new masscan option, add its C parser entry and its `options.yaml` entry
   together. For a new operation, add it to `operations.yaml` with an example, and its handler to
   `call` in `rust/masscand/src/engine.rs`.
2. `make surfaces && bin/masscand closure && bin/masscand generate`.
3. Test. The two parity tests take their lists from the contract, so they cover the addition by
   themselves. It also needs a test that names it, in `rust/masscand/tests/` or `tests/`.

   ```sh
   cargo llvm-cov --manifest-path rust/Cargo.toml --fail-uncovered-lines 0
   EVIDENCE=/tmp/evidence sh tests/suites.sh
   ```

   A new operation is a script's function at once. A new word of the filter language also goes into
   `tests/fixtures/filters.mjs`, which asks the real libpcap.
4. If the page changed: `yarn --cwd web build`, then `make surfaces` again, because the binary
   contains the page. A thing the page names has a page of its own (rule
   `project.every-result-has-a-page`): add its kind to `pages` in `web/src/found.js` or `app.js`, link it
   with `to()`, and the walk in `tests/web/page.test.mjs` finds it. What `web/src/tree.js` computes is
   changed together with its model: `cd proofs && lake build && lake exe vectors > ../tests/fixtures/tree.json`.
5. Measure it: `node tests/bench/bench.mjs`, alone on the machine. It benchmarks every operation on every
   surface.
6. A new parameter needs a check of what it does, in `shows` or in a journey of
   `tests/lan/endpoints.test.mjs`; the suite fails for one that no request carried. It runs on Linux with
   `sh tests/net/namespaces.sh`, and in CI.
7. If a scan changed, run `tests/lan/lan.test.mjs`. It transmits, so the owner names the network first
   (rule `project.no-probe-without-authorization`).
8. Take the results over and derive the documents and the site from them. The site shows its own
   test results too, so its suite runs in between:

   ```sh
   node web/docs.mjs --evidence /tmp/evidence
   EVIDENCE=/tmp/evidence sh tests/suites.sh site
   node web/docs.mjs --evidence /tmp/evidence && node web/site/build.mjs
   ```

   A gap, a failed test or results of another contract stop it. Then audit it:
   `node web/site/audit.mjs web/public`.
   A text that is new or changed on a page that exists in Czech needs its translation in
   `web/site/i18n/cs/`; the build names it (rule `project.a-page-speaks-one-language`).
9. After the merge, `node web/site/published.mjs` says whether production serves the commit and
   passed its tests. Until it does, the work is not done (rule `project.the-public-site-is-live`).

The evidence directory needs `suite-rust.json`, which `web/evidence.mjs` makes from cargo's output and
coverage, and `lan.json`, `endpoints.json` and their suites from the network tests. CI makes all of them itself.
