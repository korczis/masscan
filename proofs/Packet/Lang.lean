/-!
The language the decision cores are written in. A core is a term of this language, its meaning is
`eval`, and the Rust that masscand runs is printed from the very same term by `Packet.Print`.

Every value is a machine word: a natural number below 2^64, with arithmetic that wraps exactly as
Rust's `wrapping_add` and `wrapping_sub` do. Nothing here pretends that a machine integer is
unbounded.
-/
namespace Packet

/-- One more than the largest word. -/
notation "W" => (18446744073709551616 : Nat)

inductive E where
  | lit (n : Nat)
  | var (x : String)
  /-- The length of a slice. -/
  | len (s : String)
  /-- A word of a slice, 0 beyond its end. -/
  | get (s : String) (i : E)
  | add (a b : E)
  | sub (a b : E)
  | mul (a b : E)
  /-- Division; by zero it is 0. -/
  | div (a b : E)
  | band (a b : E)
  | lt (a b : E)
  | le (a b : E)
  | eq (a b : E)
  | and (a b : E)
  | or (a b : E)
  | not (a : E)
  | ite (c a b : E)
  /-- Whether `body` holds for every `x` below `n`. -/
  | all (x : String) (n body : E)
  /-- Whether `body` holds for some `x` below `n`. -/
  | any (x : String) (n body : E)
  deriving Repr, DecidableEq

structure Env where
  words : List (String × Nat)
  slices : List (String × List Nat)

def Env.word (env : Env) (x : String) : Nat := (env.words.lookup x).getD 0
def Env.slice (env : Env) (s : String) : List Nat := (env.slices.lookup s).getD []
def Env.with (env : Env) (x : String) (n : Nat) : Env := { env with words := (x, n) :: env.words }

/-- Truth as a word. -/
def flag (p : Prop) [Decidable p] : Nat := if p then 1 else 0

def eval : E → Env → Nat
  | .lit n, _ => n % W
  | .var x, env => env.word x
  | .len s, env => (env.slice s).length % W
  | .get s i, env => (env.slice s).getD (eval i env) 0
  | .add a b, env => (eval a env + eval b env) % W
  | .sub a b, env => (eval a env + (W - eval b env)) % W
  | .mul a b, env => (eval a env * eval b env) % W
  | .div a b, env => eval a env / eval b env
  | .band a b, env => eval a env &&& eval b env
  | .lt a b, env => flag (eval a env < eval b env)
  | .le a b, env => flag (eval a env ≤ eval b env)
  | .eq a b, env => flag (eval a env = eval b env)
  | .and a b, env => flag (eval a env ≠ 0 ∧ eval b env ≠ 0)
  | .or a b, env => flag (eval a env ≠ 0 ∨ eval b env ≠ 0)
  | .not a, env => flag (eval a env = 0)
  | .ite c a b, env => if eval c env ≠ 0 then eval a env else eval b env
  | .all x n body, env => flag (∀ i, i < eval n env → eval body (env.with x i) ≠ 0)
  | .any x n body, env => flag (∃ i, i < eval n env ∧ eval body (env.with x i) ≠ 0)

@[simp] theorem flag_ne_zero (p : Prop) [Decidable p] : flag p ≠ 0 ↔ p := by
  unfold flag; split <;> simp_all
@[simp] theorem flag_eq_zero (p : Prop) [Decidable p] : flag p = 0 ↔ ¬p := by
  unfold flag; split <;> simp_all
@[simp] theorem flag_eq_one (p : Prop) [Decidable p] : flag p = 1 ↔ p := by
  unfold flag; split <;> simp_all
theorem flag_lt (p : Prop) [Decidable p] : flag p < W := by unfold flag; split <;> decide

/-- A state of the machine: every word and every element of a slice is below 2^64. -/
structure Env.Real (env : Env) : Prop where
  words : ∀ x, env.word x < W
  slices : ∀ s i, (env.slice s).getD i 0 < W

theorem Env.Real.with {env : Env} (h : env.Real) (x : String) {n : Nat} (hn : n < W) :
    (env.with x n).Real := by
  refine ⟨fun y => ?_, h.slices⟩
  by_cases hy : (y == x) = true
  · simp [Env.word, Env.with, List.lookup, hy, hn]
  · have := h.words y
    simp only [Bool.not_eq_true] at hy
    simpa [Env.word, Env.with, List.lookup, hy] using this

/-- Whatever a core computes in the machine is a word, so the Rust type `u64` holds it. -/
theorem eval_lt (e : E) : ∀ env : Env, env.Real → eval e env < W := by
  induction e with
  | lit n => intro env _; exact Nat.mod_lt _ (by decide)
  | var x => intro env h; exact h.words x
  | len s => intro env _; exact Nat.mod_lt _ (by decide)
  | get s i _ => intro env h; exact h.slices s _
  | add a b _ _ => intro env _; exact Nat.mod_lt _ (by decide)
  | sub a b _ _ => intro env _; exact Nat.mod_lt _ (by decide)
  | mul a b _ _ => intro env _; exact Nat.mod_lt _ (by decide)
  | div a b iha _ => intro env h; exact Nat.lt_of_le_of_lt (Nat.div_le_self _ _) (iha env h)
  | band a b iha _ => intro env h; exact Nat.lt_of_le_of_lt Nat.and_le_left (iha env h)
  | ite c a b _ iha ihb =>
    intro env h; unfold eval; split
    · exact iha env h
    · exact ihb env h
  | _ => intros; exact flag_lt _

/-- What a result is in Rust. -/
inductive Kind where
  | word
  | truth
  deriving Repr, DecidableEq

structure Out where
  name : String
  kind : Kind
  about : String
  value : E

/-- A core: a pure function from words and slices of words to named results. -/
structure Fn where
  name : String
  about : String
  params : List String
  slices : List String := []
  outs : List Out

def Fn.env (f : Fn) (args : List Nat) (slices : List (List Nat)) : Env :=
  ⟨f.params.zip args, f.slices.zip slices⟩

/-- What the result called `out` is for these arguments. -/
def Fn.at (f : Fn) (out : String) (args : List Nat) (slices : List (List Nat) := []) : Nat :=
  match f.outs.find? (·.name == out) with
  | some o => eval o.value (f.env args slices)
  | none => 0

/-- Computes what a core does to given arguments. -/
macro "core" "[" fs:Lean.Parser.Tactic.simpLemma,* "]" : tactic =>
  `(tactic| simp [Fn.at, Fn.env, eval, Env.word, Env.slice, Env.with, List.find?, List.lookup,
      List.zip, List.zipWith, $fs,*])
macro "core" "[" fs:Lean.Parser.Tactic.simpLemma,* "]" "at" h:ident : tactic =>
  `(tactic| simp [Fn.at, Fn.env, eval, Env.word, Env.slice, Env.with, List.find?, List.lookup,
      List.zip, List.zipWith, $fs,*] at $h:ident)

/-- Finishes what `core` leaves: conditions and arithmetic over words. -/
macro "words" : tactic =>
  `(tactic| ((repeat' split) <;> first | omega | (simp_all; done) | (simp_all; omega)))

end Packet
