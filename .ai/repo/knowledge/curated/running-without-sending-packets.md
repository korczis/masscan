---
schema: knowledge/v1
id: running-without-sending-packets
kind: knowledge
class: convention
title: "Exercising masscan without sending a packet"
description: "The modes that need no root, no adapter and no target, with what each one proves."
status: verified
epistemics: observed
date: 2026-12-18
tags:
  - testing
  - safety
provenance:
  origin: authored
  derived_from:
    - file:src/main.c
    - file:src/rawsock.c
    - file:src/main-listscan.c
---

# Exercising masscan without sending a packet

| command | what it exercises |
|---|---|
| `bin/masscan --selftest` | the module selftests |
| `bin/masscan -p80,U:53 10.0.0.0/30 --echo` | option parsing, printed as a config file |
| `bin/masscan -sL 10.0.0.0/29 --seed 1` | target parsing, exclusions and the shuffled order; the same seed repeats the order |
| `bin/masscan --readscan scan.mass -oX out.xml` | the binary reader and the output formats |
| the `--offline` command below | the transmit loop up to the adapter |

```sh
bin/masscan 10.0.0.0/24 -p80 --offline --rate 1000 --wait 0 \
  --source-ip 10.9.9.9 --source-mac 02-00-00-00-00-01 --router-mac 02-00-00-00-00-02
```

Giving the source and router addresses keeps masscan from looking them up. `rawsock_init_adapter()`
returns before it opens a device when `is_offline` is set, and the receive thread does not run its
loop, so nothing on the receive side is tested.

`/etc/masscan/masscan.conf` is read first when it exists, except with `--readscan`; look there when
a run behaves differently from the command line.

# Evidence

Run on 2026-12-18 as an ordinary user on macOS: `--selftest`, `--echo`, `-sL` (twice with one seed,
same order) and the `--offline` command, which exits 0.
