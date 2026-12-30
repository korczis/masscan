#!/bin/sh
# Runs suites of web/suites.json by name, or without a name every one that needs nothing but this
# repository, and keeps what each did in $EVIDENCE, for `node web/docs.mjs --evidence`. One after
# another: they share a machine and a browser. A suite that fails does not keep the next ones from
# telling what they know.
#
#   EVIDENCE=/tmp/evidence sh tests/suites.sh
#   EVIDENCE=/tmp/evidence sh tests/suites.sh parity page
set -eu
cd "$(dirname "$0")/.."
: "${EVIDENCE:?names the directory the results go to}"
mkdir -p "$EVIDENCE"
# Pictures the tests take of the pages; the README shows some of them.
export SHOTS="${SHOTS:-$EVIDENCE/shots}"
# shellcheck disable=SC2046  # one word is one name
[ "$#" -gt 0 ] || set -- $(node -p "Object.entries(require('./web/suites.json')).filter(([, s]) => !s.needs).map(([id]) => id).join(' ')")
[ "$#" -gt 0 ] || { echo 'suites: web/suites.json names none' >&2; exit 1; }
failed=
for suite in "$@"; do
  file=$(ls tests/*/"$suite".test.mjs)
  # A test that waits for ever is a failure too, and says so before the job's own limit hides it.
  node --test --test-timeout=900000 --test-reporter spec --test-reporter-destination stdout \
    --test-reporter ./web/evidence.mjs --test-reporter-destination "$EVIDENCE/suite-$suite.json" "$file" || failed="$failed $suite"
done
[ -z "$failed" ] || { echo "suites: failed:$failed" >&2; exit 1; }
