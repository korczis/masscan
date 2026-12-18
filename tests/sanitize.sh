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
# How many probes a scan takes: every repeat once, and a part of a scan ends by itself.
probes() {
  want=$1
  shift
  # shellcheck disable=SC2086
  run "\"sent\":$want,\"total\":$want,\"remaining\":0" 192.0.2.1 -p1-20 $offline --status-ndjson "$@"
}
probes 20
probes 60 --retries 2
probes 6 --resume-count 6
probes 12 --resume-count 6 --retries 1
probes 15 --resume-index 5
probes 10 --shard 2/2
probes 0 --shard 21/21 --resume-index 5
run 'ports = U:123' 192.0.2.1 --vuln ntp-monlist --echo
# A capture of one datagram to UDP port 9999: file header, record header, Ethernet, IPv4, UDP, "hi".
{
  printf '\324\303\262\241\002\000\004\000\000\000\000\000\000\000\000\000\377\377\000\000\001\000\000\000'
  printf '\000\000\000\000\000\000\000\000\054\000\000\000\054\000\000\000'
  printf '\000\000\000\000\000\000\000\000\000\000\000\000\010\000'
  printf '\105\000\000\036\000\000\000\000\100\021\000\000\300\000\002\001\300\000\002\002'
  printf '\023\210\047\017\000\012\000\000hi'
} >"$work/payload.pcap"
run "payloads:.*imported 1 unique payloads" 192.0.2.1 -pU:9999 --pcap-payloads "$work/payload.pcap" -vv --echo
run '' --readscan "$work/scan.mass" -oX "$work/scan.xml"
