---
schema: knowledge/v1
id: known-defects
kind: knowledge
class: fact
title: "Defects seen while reading the code, not fixed"
description: "Small verified defects outside the sanitizer findings, so nobody rediscovers them or relies on the behaviour."
status: verified
epistemics: observed
date: 2026-12-18
tags:
  - defect
provenance:
  origin: authored
  derived_from:
    - file:src/stack-tcp-core.c
    - file:src/main.c
    - file:src/main-conf.c
    - file:.github/workflows/unittests.yml
    - file:vs10/masscan.vcxproj
---

# Defects seen while reading the code, not fixed

Read at commit `309b2a5`.

- **Port 65535 is skipped** by the options that set one hello for every port (`--hello`,
  `--heartbleed`, `--ticketbleed`, `--vuln poodle`): the loops in `tcpcon_set_parameter()` run
  while `i < 65535`.
- **Removing an HTTP header does nothing.** `receive_thread()` loops over
  `masscan->http.remove_count`, which nothing sets, and its body reads `http.headers[]`.
- **`--echo` prints `nocapture = servername` twice**, because `capture` and `nocapture` share one
  setter in `config_parameters[]`. It is harmless when read back.
- **The CI step that installs libpcap-dev never runs.** Its condition reads `vars.RUNNER_OS`, a
  repository variable, not `runner.os`. The job passes because libpcap is loaded at run time.
- **`vs10/masscan.vcxproj` does not list `src/util-extract.c`.**

Remove an entry in the change that fixes it.

# Evidence

Each line was checked against the named file. The Visual Studio project was compared by file name,
not built.
