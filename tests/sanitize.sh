#!/bin/sh
# Builds masscan with AddressSanitizer and UndefinedBehaviorSanitizer in a directory of its own, and
# runs what needs neither network nor rights. The first finding ends the run. Nothing is sent.
#
#   sh tests/sanitize.sh        or: make sanitize
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git ls-files -z -co --exclude-standard src Makefile bin tmp | xargs -0 tar -cf - | tar -xf - -C "$work"
# The copy is no repository, and the version masscan prints names the commit.
GIT_DIR=$(git rev-parse --absolute-git-dir) make -s -C "$work" -j4 \
  CFLAGS='-g -O1 -I. -Wall -fno-omit-frame-pointer -fsanitize=address,undefined -fno-sanitize-recover=all'
# masscan keeps its configuration and its tables until it ends, so a leak there says nothing.
export ASAN_OPTIONS="detect_leaks=0${ASAN_OPTIONS:+:$ASAN_OPTIONS}"

# run WHAT ARGUMENTS... : it must end well, and say WHAT on one of its two streams
run() {
  want=$1
  shift
  if ! "$work/bin/masscan" --nobacktrace "$@" >"$work/said" 2>&1 || ! grep -q -- "$want" "$work/said"; then
    echo "sanitize: masscan $* failed, or did not say \"$want\":" >&2
    tail -n 60 "$work/said" >&2
    exit 1
  fi
  echo "ok: masscan $*"
}
offline='--offline --wait 0 --rate 100000 --source-ip 192.0.2.9 --source-mac 02-00-00-00-00-01
  --router-mac 02-00-00-00-00-02'

run 'regression test: success!' --selftest
run 'rate = ' -p80,U:53 192.0.2.0/30 --echo
run 'http-user-agent' -p80 192.0.2.0/30 --echo-all
! grep -q '(null)' "$work/said" || { echo 'sanitize: --echo-all prints a null pointer' >&2; exit 1; }
run '192.0.2.0/30' --echo-cidr 192.0.2.0-192.0.2.3
run '192.0.2.1' -sL 192.0.2.0/30 -p80
run '0.0.0.0/0' --readrange 0.0.0.0/0
# Every kind of packet, through the template of an adapter that does not exist.
# shellcheck disable=SC2086 # the words of $offline are arguments
run 'rate' 192.0.2.0/28 -p80,U:53,U:161,S:36412 --ping $offline -oB "$work/scan.mass"
# shellcheck disable=SC2086
run 'rate' 192.0.2.0/28 -p80 --banners $offline -oJ "$work/scan.json"
run '' --readscan "$work/scan.mass" -oX "$work/scan.xml"
