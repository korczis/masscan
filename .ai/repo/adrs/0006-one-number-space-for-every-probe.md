---
schema: adr/v1
id: adr-0006
kind: adr
title: "TCP, UDP, SCTP, ICMP, ARP and IP-protocol probes share one port number space"
status: proposed
date: 2026-12-18
tags:
  - scanning
  - data-model
related:
  - file:src/massip-port.h
  - file:src/massip-parse.c
  - file:src/templ-pkt.c
provenance:
  origin: extracted
  derived_from:
    - file:src/massip-port.h
    - file:src/massip-parse.c
    - file:src/templ-pkt.c
---

# 6. TCP, UDP, SCTP, ICMP, ARP and IP-protocol probes share one port number space

## Context

One scan can mix `-p80,U:53,S:36412` with a ping. The index of adr-0001 wants one flat list of
things to probe, not a list per transport.

## Decision

A "port" is an integer beyond 16 bits. `massip-port.h` gives each kind its own block: TCP from
0, UDP from 65536, SCTP from 131072, then ICMP, ARP, other IP protocols and vulnerability
checks. Range lists store these numbers, and the packet templates decode the block again.

## Alternatives rejected

- A range list per transport: the index would need a transport dimension.
- A (transport, port) pair: doubles the width of the hottest lookup.

## Consequences

- Code that handles a scanned port must not truncate it to 16 bits before its kind is decided.
- A new kind of probe takes a new block at the end and a decoder in `templ-pkt.c`.
