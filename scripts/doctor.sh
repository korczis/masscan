#!/bin/sh
# Says what of this checkout is built and what to run next. It builds, starts and sends nothing.
# .envrc runs it on entry and `make doctor` by hand; it fails while something is missing or stale.
set -eu
cd "$(dirname "$0")/.."
good='' bad='' end=''
if [ -t 1 ] && [ -z "${NO_COLOR:-}" ]; then good='\033[32m' bad='\033[33m' end='\033[0m'; fi
failed=0
ok() { printf "  ${good}ok${end}    %-9s %s\n" "$1" "$2"; }
todo() { failed=1; printf "  ${bad}todo${end}  %-9s %s\n" "$1" "$2"; }

# program, how to build it, and the sources it is made of
built() {
  program=$1 how=$2
  shift 2
  if [ ! -x "bin/$program" ]; then
    todo "$program" "not built: $how"
  elif [ -n "$(find "$@" -type f -newer "bin/$program" ! -path '*/target/*' -print | head -n 1)" ]; then
    todo "$program" "older than its source: $how"
  else
    ok "$program" "bin/$program"
  fi
}

echo 'masscan, this checkout'
built masscan 'make -j4' src
built masscand 'make surfaces' rust .ai/repo/surface web/src web/dist
if [ -d web/node_modules ]; then ok web 'the browser tests can run'
else todo web 'for the browser tests: yarn --cwd web install'; fi
# What .ai/repo enforces runs on a commit and a push only where git is told so, once for each clone.
if [ -e .git ]; then
  if [ "$(git config core.hooksPath || true)" = .githooks ]; then ok hooks 'every commit and push is checked'
  else todo hooks 'no commit or push is checked: make hooks'; fi
fi
here=$(pwd -P)/bin/masscan
found=$(command -v masscan || true)
if [ -n "$found" ]; then found=$(CDPATH='' cd "$(dirname "$found")" && pwd -P)/masscan; fi
start=masscan
if [ "$found" = "$here" ]; then ok command 'masscan is the one of this checkout'
else
  start=bin/masscan
  printf "  ${bad}note${end}  %-9s %s\n" command "masscan is ${found:-not found}; use bin/masscan, or direnv allow"
fi
[ "$failed" = 0 ] || exit 1
echo "  next: $start --api --mcp --webmcp --listen 127.0.0.1:0   (sends nothing without --allow)"
