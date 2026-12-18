---
id: project.no-probe-without-authorization
version: 1
kind: rule
title: No packet leaves the machine without the owner naming the target
description: A worker never starts a transmitting scan on its own initiative; development uses the modes that send nothing.
statement: Run a transmitting scan only against a target, port list and rate the owner named for that run; otherwise use --selftest, --echo, -sL, --readscan or --offline.
status: active
class: blocking
depends_on: []
tags: [safety, network]
---

# Rationale

masscan sends raw packets at rates that can take down a network, and scanning systems without
permission may be unlawful. A scan cannot be undone.

# Required behaviour

- Develop with the modes in `.ai/repo/knowledge/curated/running-without-sending-packets.md`.
- `--rate` is raised only as far as the owner said.
- `data/exclude.conf` is not trimmed, and the check in `main_scan()` that demands an
  `--exclude` for very large ranges is not weakened.
- An address in an example or a test is private (RFC 1918) or reserved for documentation.

# Verification

A reviewer reads the commands the worker ran. The tool does not enforce this.
