import Tree
/-!
Answers of the model, as JSON, for `tests/web/tree.test.mjs` to ask the JavaScript for. The cases come
from a small generator with a fixed start, so the file is the same every time.
-/
open Tree

def step (s : Nat) : Nat := (s * 1103515245 + 12345) % 2147483648

/-- `n` numbers below `below`, and where the generator goes on. -/
def draw (n below s : Nat) : List Nat × Nat :=
  n.fold (init := ([], s)) fun _ _ (xs, s) => let s := step s; (xs ++ [s / 65536 % below], s)

def pairs (n s : Nat) : List Finding × Nat :=
  let (a, s) := draw n 6 s
  let (b, s) := draw n 5 s
  (a.zip b, s)

def show2 (xs : List Finding) : String := "[" ++ ",".intercalate (xs.map fun (a, b) => s!"[{a},{b}]") ++ "]"
def show1 (xs : List Nat) : String := "[" ++ ",".intercalate (xs.map toString) ++ "]"
def showLine : Line → String
  | .group n => s!"\{\"group\":{n}}"
  | .item x => s!"\{\"item\":{x}}"

def main : IO Unit := do
  let mut s := 20261230
  let mut out : Array String := #[]
  for i in [0:60] do
    let (records, s1) := pairs (i % 23) s
    let (others, s2) := pairs ((i * 7) % 19) s1
    let (sizes, s3) := draw (i % 5) 5 s2
    let (shut, s4) := draw 1 5 s3
    let (at_, s5) := draw 1 40 s4
    s := s5
    let skip := shut.headD 0
    let where_ := at_.headD 0
    let groups := sizes.zipIdx.map fun (size, g) => (g, (List.range size).map (g * 10 + ·))
    let isOpen := fun g => g != skip
    let asked := fun (x : Finding) => x.2 != skip
    let all := List.range (i * 3)
    let size := i % 7 + 1
    out := out.push <| s!"\{\"records\":{show2 records},\"findings\":{show2 (findings records)},\"others\":{show2 others},\"never\":{skip}," ++
      s!"\"opened\":{show2 (only asked (findings records) (findings others))},\"gone\":{show2 (only asked (findings others) (findings records))}," ++
      s!"\"groups\":[{",".intercalate (groups.map fun (_, xs) => show1 xs)}],\"lines\":[{",".intercalate ((lines isOpen groups).map showLine)}]," ++
      s!"\"length\":{all.length},\"at\":{where_},\"size\":{size},\"first\":{first where_ all.length size},\"page\":{show1 (page all where_ size)}}"
  IO.println ("[\n" ++ ",\n".intercalate out.toList ++ "\n]")
