import Packet.Proofs
import Lean
/-!
What every release theorem rests on. A theorem may use Lean's three standard axioms and nothing
else: no `sorryAx`, no `Lean.ofReduceBool` (trust in the compiler), no axiom of this project.
-/
open Lean
namespace Packet

/-- The axioms a reader must accept. Propositional extensionality, quotients, choice. -/
def allowed : List Name := [``propext, ``Quot.sound, ``Classical.choice]

/-- Requirement of the mandate (section 12) and the theorems that meet it. -/
def claims : List (String × String × List Name) := [
  ("scope", "A request cannot widen what the operator granted.", [``scope_never_widens, ``rule_stays_in_scope]),
  ("graph", "A pipeline that runs has no cycle, no missing input and no mismatched edge.", [``graph_has_no_cycle, ``graph_inputs_are_met]),
  ("read", "A read stays inside the captured bytes and does not wrap.", [``read_stays_inside]),
  ("lease", "A buffer is never reused while somebody holds it.", [``lease_count_is_true, ``no_reuse_while_held, ``freed_by_the_last]),
  ("store", "A bounded store stays within its limits and its account is exact.", [``store_stays_bounded]),
  ("generation", "Admitted work is done by the one generation it was admitted under.", [``work_keeps_its_generation]),
  ("reload", "A failed or stale reload changes nothing.", [``failed_reload_changes_nothing, ``second_of_two_is_refused, ``generations_never_return]),
  ("retire", "A generation is thrown away only when nothing names it.", [``retired_is_never_asked_for]),
  ("pinning", "A flow keeps the generation that met it first.", [``flow_keeps_its_generation]),
  ("cursor", "A reader can tell what it has, what it had and what it missed.", [``resume_is_honest, ``duplicates_are_recognised]),
  ("effect", "A handler cannot take a right it was not granted.", [``effect_needs_both]),
  ("budget", "What a capture sets aside adds up without wrapping and stays in its budget.", [``retained_state_is_bounded])]

/-- Every claim with the axioms its theorems use, as JSON; fails on an axiom that is not allowed. -/
def audit : CoreM Json := do
  let mut out := #[]
  for (id, says, theorems) in claims do
    let mut proofs := #[]
    for t in theorems do
      let axioms ← collectAxioms t
      let bad := axioms.filter (!allowed.contains ·)
      unless bad.isEmpty do throwError "{t} rests on {bad}"
      let info ← getConstInfo t
      unless info matches .thmInfo _ do throwError "{t} is no theorem"
      let range ← findDeclarationRanges? t
      proofs := proofs.push <| Json.mkObj [
        ("theorem", toJson (t.replacePrefix `Packet .anonymous).toString),
        ("line", toJson ((range.map (·.range.pos.line)).getD 0)),
        ("axioms", toJson ((axioms.map toString).qsort (· < ·)))]
    out := out.push <| Json.mkObj [("id", toJson id), ("says", toJson says), ("proofs", Json.arr proofs)]
  return Json.arr out

/-- No definition the proofs are about is replaced by other code when it is compiled. -/
def noSubstitutes : CoreM Unit := do
  for n in [``eval, ``Fn.at, ``Fn.env, ``Env.word, ``Env.slice, ``Env.with, ``flag, ``cores] do
    if (Compiler.getImplementedBy? (← getEnv) n).isSome then throwError "{n} is implemented by something else"

#eval show CoreM Unit from do noSubstitutes; discard audit

end Packet
