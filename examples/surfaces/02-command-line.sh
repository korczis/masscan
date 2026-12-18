#!/bin/sh
# 2. The command line, with masscan's own option names. No server needed; --offline sends nothing.
set -eu
masscand=${MASSCAND:-masscand}

"$masscand" targets list 10.0.0.0/30 -p80,U:53 --seed 7 --limit 3
"$masscand" scan run 10.0.0.0/30 -p80,443 --offline --wait 0 --rate 1000
