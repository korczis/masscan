---
id: project.packet-runtime-is-evidenced
version: 1
kind: rule
title: Every claim of the packet runtime carries its own evidence, checked on every change
description: The passive packet runtime (rust/packet, rust/extend, rust/capture, masscand's capture and extension operations, handlers/, proofs/) changes only with property tests, independent fixtures, end-to-end replays, proofs emitted into the code that runs and every line covered.
statement: Change the packet runtime only together with a property test for every hostile-input decoder and bounded state machine it touches, fixtures written by handlers/fixtures.mjs from the bytes they record, an end-to-end replay of every shipped package through masscand, Rust cores that are exactly what proofs/ emits, and 100 % of its lines covered.
status: active
class: blocking
depends_on: [project.surfaces-are-derived@1, project.network-input-is-hostile@1, project.no-probe-without-authorization@1]
tags: [packet-runtime, testing, proofs, coverage]
---

# Rationale

adr-0012 and the packet runtime mandate (2026-12-19). The owner asked, verbatim: "muzes prosim walk an
extramile - 100 % coverage including property based, e2e, .ai enforced, ui, ux, dx". A line that runs
is not a property that holds: generated input finds what hand-picked cases miss. On its first run the
journal's property test found a cursor of 0 reported as a gap of one event that never existed.

# Required behaviour

- **Properties.** `rust/packet/tests/properties.rs` and `rust/extend/tests/properties.rs` state what
  holds for any input: a decoder's payload lies inside what was captured; an account, a journal and a
  batch never pass their bounds; a cursor sees every retained event once or a gap of exact size; a
  stream reads the same however it was cut, reordered or repeated; HTTP reads alike however split; a
  generation is held while work or a flow names it, a refused activation changes nothing. A new
  decoder, store or state machine gets its property in the same change.
- **Independent fixtures.** Every package under `handlers/` has its recording and expectation written by
  `handlers/fixtures.mjs` from the bytes it put in, never copied from what the server answered;
  `make handlers` refuses a file that differs.
- **End to end.** masscand installs every package of the operator's folder at start only when its
  fixtures pass through the real pipeline; `rust/masscand/tests/capture.rs` derives the package list
  from the folder, so a new package is replayed from upload to stream without a test being edited.
- **Proofs in the code that runs.** `rust/packet/src/proved.rs` and `rust/packet/tests/vectors.jsonl`
  are exactly what `proofs/` emits, and the build audits every release theorem's axioms (`make
  proofs`). A decision of scope, generation, retirement, cursor, effect or budget is taken by a
  proved core, never re-implemented beside it.
- **Coverage.** The Rust workspace stays at 100 % of lines (`make packet`, and the `rust` suite for the
  whole workspace), with every test under `tests/` and `[lib] test = false`.

# Verification

The gates `handlers`, `proofs` and `derived` in `.ai/repo/ci/gates.yaml`, and the `rust` suite.
