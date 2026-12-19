# Proofs of the packet runtime

The Lean 4 proofs of the decisions the packet runtime takes, and the Rust that runs them. The
decision is [ADR 0012](../.ai/repo/adrs/0012-a-passive-packet-runtime-beside-the-scanner.md); the rule that enforces it is
[`project.packet-runtime-is-evidenced`](../.ai/repo/rules/project/packet-runtime-is-evidenced.v1.md).

## What is here

| File | What it holds |
|---|---|
| `Packet/Lang.lean` | A small language of decision cores over 64-bit words, and its evaluator `eval`. |
| `Packet/Cores.lean` | The cores themselves: scope, deliver, graph, span, lease, admit/release, activate, stamp, runs, retire, resume, seen, effect, budget. |
| `Packet/Proofs.lean` | What each core guarantees, stated over machine words (results wrap at 2^64 unless a theorem proves they do not). |
| `Packet/Audit.lean` | The twelve claims of the mandate, each with its theorems; the build fails if a theorem rests on an axiom other than `propext`, `Quot.sound` and `Classical.choice`, or if a definition is replaced by other code (`implemented_by`). |
| `Packet/Print.lean`, `Emit.lean` | Print the cores as Rust (`lake exe emit rust`) and as differential vectors (`lake exe emit vectors`). |
| `linkage.json` | Each claim, its theorems, its cores and the production files that decide with them; a core with no caller is listed as unlinked with its reason. |

## The link to the code that runs

Production does not re-implement a decision beside its proof: it calls the printed core.

- `rust/packet/src/proved.rs` is exactly what `lake exe emit rust` prints, formatted by rustfmt.
- `rust/packet/tests/vectors.jsonl` is exactly what `lake exe emit vectors` prints;
  `rust/packet/tests/proved.rs` runs every vector through the Rust cores.
- `rust/packet/tests/linkage.rs` checks `linkage.json` against the audit, the theorems, the cores
  and the production sources, and holds the list of unlinked cores, which may only shrink.

Today one core has no production caller, and its gate is **BLOCKED**, not passed:

- `scope` (claim *scope*): masscand has no live source yet, so no request asks for an interface,
  snaplen or duration that `scope` would decide.

## What is trusted

The proofs say nothing about what lies outside them. The trusted base is:

- Lean's kernel and the three axioms above;
- `Packet/Print.lean`, which prints a core as Rust: a printing error is caught by the vectors, not
  proved away;
- rustc and the Rust standard library (u64 arithmetic as Rust defines it);
- serde and the JSON a core's inputs are read from;
- libpcap, the kernel and Wasmtime, and every handler's own code, which the runtime bounds but
  does not verify.

A model of a sequential store proves nothing about concurrent memory: the cores run under a lock
in production (`extend::Slot`, `packet::Account`), and the lock is trusted.

## Commands

```sh
make proofs   # lake build (the audit runs inside it), then the Rust and the vectors are compared
```

The toolchain is pinned in `lean-toolchain` (Lean 4.37.1); there are no Lake dependencies.
