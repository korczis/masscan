import Packet.Print
/-! `lake exe emit rust` prints the cores; `lake exe emit vectors` what `eval` says they answer. -/
open Packet

/-- Words where arithmetic goes wrong if it is going to. -/
def edges : List Nat := [0, 1, 2, 7, 1500, 65535, W / 2, W - 2, W - 1]

/-- A generator with a fixed seed: the vectors are the same on every machine. -/
def next (s : Nat) : Nat := (s * 6364136223846793005 + 1442695040888963407) % W

def draw (s : Nat) : Nat :=
  let r := s / 4294967296
  if r % 3 = 0 then edges.getD (r / 3 % edges.length) 0
  else if r % 3 = 1 then r / 3 % 5 else r / 3 * 4294967291 % W

def draws : Nat → Nat → List Nat × Nat
  | 0, s => ([], s)
  | n + 1, s => let s := next s; let (rest, t) := draws n s; (draw s :: rest, t)

/-- Small numbers, so that a random pipeline is sometimes a right one. -/
def small (n : Nat) (s : Nat) : List Nat × Nat :=
  let (l, t) := draws n s; (l.map (· % 4), t)

def vector (f : Fn) (s : Nat) : String × Nat := Id.run do
  let (args, s1) := draws f.params.length s
  let mut s := s1
  let mut slices := []
  for _ in f.slices do
    let (l, t) := small (s / 65536 % 4) (next s)
    slices := slices ++ [l]; s := t
  let outs := f.outs.map fun o => f.at o.name args slices
  return (s!"\{\"core\":\"{f.name}\",\"args\":{args},\"slices\":{slices},\"answers\":{outs}}", s)

/-- Pipelines as the runtime builds them, and each broken in one way, so that both answers of
`graph` are tested on graphs that matter. -/
def pipelines : List (List (List Nat)) := [
  [[1, 2, 7, 0], [0, 1, 2, 7], [0, 1, 2], [1, 2, 3]],
  [[1, 2, 3, 5, 4, 6, 7, 7, 0], [0, 1, 2, 2, 3, 4, 6, 5, 7], [0, 1, 1, 2, 4, 5, 3, 6, 7], [1, 2, 3, 4, 5, 6, 7, 8, 8]],
  [[1, 2, 7, 0], [0, 1, 2, 7], [0, 2, 1], [1, 1, 3]],
  [[1, 2, 7, 0], [0, 1, 2, 7], [0, 1], [1, 2]],
  [[1, 2, 7, 0], [0, 1, 3, 7], [0, 1, 2], [1, 2, 3]],
  [[1, 2, 7, 0], [0, 1, 2, 7], [0, 1, 2], [1, 2, 4]],
  [[1, 2, 7], [0, 1, 2, 7], [0, 1, 2], [1, 2, 3]],
  [[1, 2], [0, 1], [0, 0], [1]],
  [[], [], [], []]]

def vectors : List String := Id.run do
  let mut out := pipelines.map fun s =>
    s!"\{\"core\":\"graph\",\"args\":[],\"slices\":{s},\"answers\":{[graph.at "ok" [] s]}}"
  out := out.reverse
  let mut s := 20261219
  for f in cores do
    for _ in [0:60] do
      let (line, t) := vector f s
      out := line :: out; s := t
  return out.reverse

def main : List String → IO UInt32
  | ["rust"] => do IO.print rust; return 0
  | ["vectors"] => do for v in vectors do IO.println v
                      return 0
  | _ => do IO.eprintln "emit rust | emit vectors"; return 2
