# Verify a change

What to run before saying a change to `src/` works.

1. Build and test: `make -j4 && make test`. Expect `regression test: success!` and no new compiler
   warning.
2. `make sanitize`: the same selftests, and offline scans of every packet type, under
   AddressSanitizer and UndefinedBehaviorSanitizer. It builds in a directory of its own and stops at
   the first finding. Fix a finding; there is no list to add it to.
3. Exercise the changed path without sending anything:
   `../knowledge/curated/running-without-sending-packets.md`.
4. For a change of the page's tree, `node --test tests/web/tree.test.mjs tests/surfaces/proofs.test.mjs`. The
   second needs Lean (`proofs/lean-toolchain` names the version).
5. State what was not tested. `../knowledge/curated/selftest-coverage.md` lists what a green run does
   not say.

A live scan is not a step here; rule `project.no-probe-without-authorization` applies.
