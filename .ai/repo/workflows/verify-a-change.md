# Verify a change

What to run before saying a change to `src/` works.

1. Build and test: `make -j4 && make test`. Expect `regression test: success!` and no new compiler
   warning.
2. Build with sanitizers in a separate copy, so the normal objects are not mixed in:

   ```sh
   work="$(mktemp -d)" && git ls-files -z -co --exclude-standard src Makefile bin tmp | xargs -0 tar -cf - | tar -xf - -C "$work"
   make -C "$work" -j4 CFLAGS='-g -O1 -I. -Wall -fno-omit-frame-pointer -fsanitize=address,undefined -fsanitize-recover=address,undefined'
   ASAN_OPTIONS=halt_on_error=0 "$work/bin/masscan" --nobacktrace --selftest
   ```

   Read the output, not the exit code: in this mode a finding does not fail the run. Compare it with
   `../knowledge/curated/sanitizer-baseline.md`.
3. Exercise the changed path without sending anything:
   `../knowledge/curated/running-without-sending-packets.md`.
4. State what was not tested. `../knowledge/curated/selftest-coverage.md` lists what a green run does
   not say.

A live scan is not a step here; rule `project.no-probe-without-authorization` applies.
