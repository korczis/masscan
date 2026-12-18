---
schema: adr/v1
id: adr-0003
kind: adr
title: "Banner grabbing uses a TCP stack of its own, beside the kernel"
status: proposed
date: 2026-12-18
tags:
  - tcp
  - banners
related:
  - rule:project.network-input-is-hostile
  - file:src/stack-tcp-core.c
  - file:src/stack-tcp-api.h
  - file:src/stack-arpv4.c
  - file:src/stack-ndpv6.c
  - file:README.md
provenance:
  origin: extracted
  derived_from:
    - file:src/stack-tcp-core.c
    - file:src/stack-tcp-api.h
    - file:src/stack-arpv4.c
    - file:src/stack-ndpv6.c
    - file:README.md
---

# 3. Banner grabbing uses a TCP stack of its own, beside the kernel

## Context

Reading a banner needs an established connection. Kernel sockets cost a descriptor and kernel
memory each, and the kernel knows nothing about connections opened by raw SYN packets.

## Decision

masscan completes connections itself. `stack-tcp-core.c` keeps a hash table of TCP control
blocks in the receive thread, `event-timeout.c` drives its timers, and `stack-arpv4.c` and
`stack-ndpv6.c` answer ARP and neighbour solicitations for the source address. Protocol code
talks to it through the `tcpapi_*` functions, never to the control block.

## Alternatives rejected

- Kernel sockets: do not scale to the intended number of connections.
- An embedded third-party stack: breaks the no-dependency build (adr-0005).

## Consequences

- The host kernel sees SYN-ACKs it did not ask for and answers with RST, which kills the
  connection. A banner scan therefore needs an unused `--source-ip`, or a `--source-port` the
  host firewall drops.
- The control block exists only with `--banners`; a plain scan stays stateless.
- Reassembly, retransmission and timeouts are this repository's own code to keep correct.
