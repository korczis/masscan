#!/bin/sh
# Runs suites of web/suites.json by name and keeps what each did in $EVIDENCE, for
# `node web/docs.mjs --evidence`. One after another: they share a machine and a browser. A suite
# that fails does not keep the next ones from telling what they know.
#
#   EVIDENCE=/tmp/evidence sh tests/suites.sh functions types waits examples parity page ide site lan
set -eu
cd "$(dirname "$0")/.."
: "${EVIDENCE:?names the directory the results go to}"
mkdir -p "$EVIDENCE"
# Pictures the tests take of the pages; the README shows some of them.
export SHOTS="${SHOTS:-$EVIDENCE/shots}"
failed=
for suite in "$@"; do
  file=$(ls tests/*/"$suite".test.mjs)
  # A test that waits for ever is a failure too, and says so before the job's own limit hides it.
  node --test --test-timeout=900000 --test-reporter spec --test-reporter-destination stdout \
    --test-reporter ./web/evidence.mjs --test-reporter-destination "$EVIDENCE/suite-$suite.json" "$file" || failed="$failed $suite"
done
[ -z "$failed" ] || { echo "suites: failed:$failed" >&2; exit 1; }
