---
schema: adr/v1
id: adr-0012
kind: adr
title: "Packets are read by a runtime of its own, whose decisions are proved and whose handlers are replaced while it runs"
status: proposed
date: 2026-12-19
tags:
  - surfaces
  - architecture
  - safety
related:
  - file:.ai/repo/adrs/0009-surfaces-are-derived-from-one-contract.md
  - file:.ai/repo/adrs/0010-scripts-and-filters-run-beside-the-scanner.md
  - file:.ai/repo/adrs/0011-one-foreground-service.md
  - rule:project.surfaces-are-derived
  - rule:project.network-input-is-hostile
  - rule:project.no-probe-without-authorization
provenance:
  origin: authored
  derived_from:
    - file:proofs/Packet/Cores.lean
---

# 12. Packets are read by a runtime of its own

## Context

An operator wants to watch traffic: choose a source, give a filter and the name of a handler, follow
the results, and replace the handler while packets keep coming. The receive loop of masscan is made for
one scan. Opening its adapter resolves a router over ARP, its gates drop what is not an answer, and it
may transmit. It can not be a passive observer.

## Decision

- The runtime is Rust beside the scanner and shares nothing with it but the filter compiler of adr-0010.
- **Crates.** `rust/packet` holds everything that only computes: sources of recorded packets, the pool,
  decoders, flows, reassembly, protocols, the plan and the journal. `rust/extend` holds packages and
  runs their code. `rust/capture` is the one program that opens an interface and the one crate with
  `unsafe`. `rust/guest` is compiled to WebAssembly. `rust/masscand` carries requests.
- **One process may read the wire, another answers the network.** `masscan-capture` opens the interface
  through libpcap, which it loads at run time, and writes packets to its standard output. It has no
  function that sends. The server starts it, needs no right of its own, and reads its output with the
  reader it uses for files.
- **Passive capture is off** until the operator names a source and a scope at the start. A caller
  chooses among profiles and can only narrow them.
- **Two filters.** The profile's filter runs in the kernel and never changes while a capture runs. Each
  rule has its own filter, run by adr-0010's machine. A packet reaches a rule when both keep it. No
  union of the rules' filters is built: for tagged and tunnelled traffic a textual `or` is not sound.
- **The plan is a typed graph.** A handler takes frames, packets, flows or messages; the plan adds what
  brings them and nothing else. A packet counter does not pay for reassembly. Two handlers of one
  protocol share its decoding.
- **Copy once.** A packet is copied from libpcap into a pooled batch. Everything after reads that batch
  through a lease. No handler holds memory of the kernel.
- **Handlers are packages** with a manifest. Their code is WebAssembly without a single import: a guest
  gets a batch and returns observations. It has no file, socket, clock or process to misuse. A Rhai
  handler is source that a prepared guest compiles. `docs/surfaces/handlers.md` is the interface.
- **Native shared libraries are not supported.** They would need a sandbox of the operating system to
  mean what a package promises. Loading one is refused, not stubbed.
- **Reload is a transaction on one rule.** Prepare, validate, compile, instantiate, test on the
  package's own fixtures, then publish against the generation the caller saw. Work carries the
  generation it was admitted under. Order is guaranteed from admission to the rule's queue on, not for
  packets still in the kernel or in the pipe.
- **Delivery is a journal with numbers.** Readers hold a cursor; nobody waits for them. What retention
  dropped is reported as a gap with its exact size.

## The decisions are proved, and the proofs are about the code that runs

The twelve guarantees of `proofs/Packet/Audit.lean` concern small pure functions: is this in scope, may
this be read, is this buffer free, which generation, how big is the gap. They are written once, in Lean,
as terms of a small language with the arithmetic of machine words. The theorems are about what these
terms evaluate to. `lake exe emit rust` prints the same terms as `rust/packet/src/proved.rs`, which
the runtime calls. Nobody writes these decisions a second time.

Trusted: Lean's kernel with its three standard axioms, the printer `proofs/Packet/Print.lean`, rustc, and
that a caller passes the true state and obeys the answer. The last point is kept small: each core has one
caller, and a mutation of every core must make a test fail. Building masscand does not need Lean.

## Consequences

- Wasmtime is the largest dependency of the server. Building takes longer; masscan itself still needs
  only a C compiler.
- A handler written in Rhai is slower than one in WebAssembly. Both are measured, and no rate is promised.
- Fragments of IP packets and encrypted traffic are reported for what they are, not interpreted.
