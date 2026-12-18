---
id: project.configuration-round-trips
version: 1
kind: rule
title: A configuration parameter survives --echo
description: A scan can be paused, saved and restarted only if every parameter it used is written back in a form the parser accepts.
statement: Add a new option to config_parameters[] in main-conf.c with a setter that also prints the value when masscan->echo is set, in a form masscan -c reads back to the same setting.
status: active
class: blocking
depends_on: []
tags: [configuration, compatibility]
---

# Rationale

`--echo` and the `paused.conf` written on ctrl-c come from the same setters. An option that is
not echoed is lost on `--resume`, and the resumed scan differs from the one that was paused.

# Required behaviour

- Use the table, not the older `else if` chain in `masscan_set_parameter()`.
- Follow the neighbouring setters: print when the value is not the default or when `echo_all` is
  set.
- Keep nmap's name for an option nmap has.
- Document it in `doc/masscan.8.markdown`; `doc/masscan.8` is the generated man page.

# Verification

`bin/masscan <options> --echo > a.conf`, then `bin/masscan -c a.conf --echo`: the option is in
both outputs with the same value.
