import Packet.Cores
/-!
Prints the cores as Rust. This file is trusted: a core means in Rust what `eval` says only if each
line below writes the operation that `eval` describes. `rust/packet/tests/proved.rs` compares the
two on the vectors that `lake exe emit vectors` computes with `eval`.
-/
namespace Packet

/-- A term that is a truth is printed as `bool`, so that no flag is turned into a word and back. -/
def E.isTruth : E → Bool
  | .lt .. | .le .. | .eq .. | .and .. | .or .. | .not .. | .all .. | .any .. => true
  | _ => false

mutual
/-- A term as a `u64`. -/
partial def word' : E → String
  | .lit n => toString (n % W)
  | .var x => x
  | .len s => s!"{s}.len() as u64"
  | .get s i => s!"word({s}, {word' i})"
  | .add a b => s!"{paren a}.wrapping_add({word' b})"
  | .sub a b => s!"{paren a}.wrapping_sub({word' b})"
  | .mul a b => s!"{paren a}.wrapping_mul({word' b})"
  | .div a b => s!"{paren a}.checked_div({word' b}).unwrap_or(0)"
  | .band a b => s!"({paren a} & {paren b})"
  | .ite c a b => s!"if {truth c} \{ {word' a} } else \{ {word' b} }"
  | e => s!"u64::from({truth e})"
/-- A term as a `u64` that a method may be called on. -/
partial def paren : E → String
  | .lit n => s!"{n % W}u64"
  | .ite c a b => s!"({word' (.ite c a b)})"
  | .len s => s!"({s}.len() as u64)"
  | e => word' e
/-- Whether a term is not 0, as a `bool`. -/
partial def truth : E → String
  | .lt a b => s!"{paren a} < {paren b}"
  | .le a b => s!"{paren a} <= {paren b}"
  | .eq a b => s!"{paren a} == {paren b}"
  | .and a b => s!"({truth a}) && ({truth b})"
  | .or a b => s!"({truth a}) || ({truth b})"
  | .not a => s!"!({truth a})"
  | .all x n b => s!"(0..{paren n}).all(|{x}| {truth b})"
  | .any x n b => s!"(0..{paren n}).any(|{x}| {truth b})"
  | e => s!"{paren e} != 0"
end

def camel (s : String) : String :=
  String.join ((s.splitOn "_").map String.capitalize)

def Fn.rust (f : Fn) : String :=
  let ty := camel f.name
  let field (o : Out) := s!"    /// {o.about}\n    pub {o.name}: {if o.kind == .truth then "bool" else "u64"},\n"
  let value (o : Out) := s!"{o.name}: {if o.kind == .truth then truth o.value else word' o.value},"
  let args := f.params.map (· ++ ": u64") ++ f.slices.map (· ++ ": &[u64]")
  s!"/// What [`{f.name}`] answers.\n#[derive(Debug, Clone, Copy, PartialEq, Eq)]\npub struct {ty} \{\n"
    ++ String.join (f.outs.map field) ++ "}\n\n"
    ++ s!"/// {f.about}\npub fn {f.name}({", ".intercalate args}) -> {ty} \{\n{ty} \{ "
    ++ " ".intercalate (f.outs.map value) ++ " }\n}\n"

def rust : String :=
  "//! The decision cores, printed by `lake exe emit` from `proofs/Packet/Cores.lean`. Do not edit.\n"
    ++ "//! `proofs/Packet/Proofs.lean` proves what they guarantee; `proofs/README.md` says what is trusted.\n"
    ++ "#![allow(unused_parens, clippy::nonminimal_bool, clippy::too_many_arguments, clippy::double_parens)]\n\n"
    ++ "/// A word of a slice, 0 beyond its end.\nfn word(slice: &[u64], at: u64) -> u64 {\n"
    ++ "usize::try_from(at).ok().and_then(|at| slice.get(at)).copied().unwrap_or(0)\n}\n\n"
    ++ "\n".intercalate (cores.map Fn.rust)

end Packet
