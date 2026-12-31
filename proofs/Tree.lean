/-!
What the tree of the jobs promises, proved of a model of `web/src/tree.js`.

The model has the same functions as the page, over natural numbers in place of names. It is no proof
of the JavaScript: `Vectors.lean` computes answers with this model, and `tests/web/tree.test.mjs` asks
the JavaScript for the same ones.
-/
namespace Tree

/-! ## A probe that is answered twice counts once -/

/-- An open port of an address. -/
abbrev Finding := Nat × Nat

/-- Takes one record over; what is known already changes nothing. -/
def add (known : List Finding) (r : Finding) : List Finding :=
  if r ∈ known then known else known ++ [r]

def findings (records : List Finding) : List Finding := records.foldl add []

theorem mem_add (known : List Finding) (r x : Finding) : x ∈ add known r ↔ x ∈ known ∨ x = r := by
  unfold add
  split
  · constructor
    · exact Or.inl
    · rintro (h | rfl) <;> assumption
  · simp

/-- The same record again changes nothing. -/
theorem add_twice (known : List Finding) (r : Finding) : add (add known r) r = add known r := by
  have h : r ∈ add known r := (mem_add known r r).2 (Or.inr rfl)
  rw [add, ite_eq_left h]

theorem nodup_add {known : List Finding} (h : known.Nodup) (r : Finding) : (add known r).Nodup := by
  unfold add
  split
  · exact h
  · rename_i new
    refine List.nodup_append.2 ⟨h, by simp, ?_⟩
    intro a ha b hb
    have : b = r := by simpa using hb
    subst this
    intro same
    exact new (same ▸ ha)

theorem nodup_foldl (records : List Finding) :
    ∀ known : List Finding, known.Nodup → (records.foldl add known).Nodup := by
  induction records with
  | nil => intro known h; exact h
  | cons r rest ih => intro known h; exact ih _ (nodup_add h r)

/-- Nothing is counted twice, whatever the records repeat. -/
theorem findings_nodup (records : List Finding) : (findings records).Nodup :=
  nodup_foldl records [] List.nodup_nil

theorem mem_foldl (records : List Finding) :
    ∀ (known : List Finding) (x : Finding), x ∈ records.foldl add known ↔ x ∈ known ∨ x ∈ records := by
  induction records with
  | nil => intro known x; simp
  | cons r rest ih =>
    intro known x
    rw [List.foldl_cons, ih, mem_add, List.mem_cons, or_assoc]

/-- Nothing is lost and nothing is made up: what is known is what was recorded. -/
theorem mem_findings (records : List Finding) (x : Finding) : x ∈ findings records ↔ x ∈ records := by
  simp [findings, mem_foldl]

/-! ## The lines of a tree -/

/-- A line is the name of a group, or something in one. -/
inductive Line where
  | group (name : Nat)
  | item (x : Nat)
deriving Repr, DecidableEq

def items : List Line → List Nat
  | [] => []
  | .group _ :: rest => items rest
  | .item x :: rest => x :: items rest

def names : List Line → List Nat
  | [] => []
  | .group n :: rest => n :: names rest
  | .item _ :: rest => names rest

def lines (isOpen : Nat → Bool) (groups : List (Nat × List Nat)) : List Line :=
  groups.flatMap fun (name, xs) => .group name :: (if isOpen name then xs.map .item else [])

theorem items_append (a b : List Line) : items (a ++ b) = items a ++ items b := by
  induction a with
  | nil => rfl
  | cons l rest ih => cases l <;> simp [items, ih]

theorem names_append (a b : List Line) : names (a ++ b) = names a ++ names b := by
  induction a with
  | nil => rfl
  | cons l rest ih => cases l <;> simp [names, ih]

theorem items_map (xs : List Nat) : items (xs.map .item) = xs := by
  induction xs with
  | nil => rfl
  | cons x rest ih => simp [items, ih]

theorem names_map (xs : List Nat) : names (xs.map .item) = [] := by
  induction xs with
  | nil => rfl
  | cons x rest ih => simp [names, ih]

/-- With every group open each thing is shown once, in its order. -/
theorem lines_open (groups : List (Nat × List Nat)) :
    items (lines (fun _ => true) groups) = groups.flatMap (·.2) := by
  induction groups with
  | nil => rfl
  | cons g rest ih =>
    simp only [lines, List.flatMap_cons] at ih ⊢
    rw [items_append, ih]
    simp [items, items_map]

/-- A group is named whether it is open or not, so nothing is hidden without a line that says so. -/
theorem lines_names (isOpen : Nat → Bool) (groups : List (Nat × List Nat)) :
    names (lines isOpen groups) = groups.map (·.1) := by
  induction groups with
  | nil => rfl
  | cons g rest ih =>
    simp only [lines, List.flatMap_cons] at ih ⊢
    rw [names_append, ih]
    cases h : isOpen g.1 <;> simp [names, names_map]

/-! ## Pages -/

/-- Where the page that holds line `at` begins. -/
def first (at_ length size : Nat) : Nat :=
  let last := min at_ (length - 1)
  last - last % size

def page (all : List α) (at_ size : Nat) : List α :=
  (all.drop (first at_ all.length size)).take size

/-- A line that exists is on the page that is opened for it. -/
theorem on_its_page {at_ length size : Nat} (h : at_ < length) (s : 0 < size) :
    first at_ length size ≤ at_ ∧ at_ < first at_ length size + size := by
  have e : min at_ (length - 1) = at_ := by omega
  have m := Nat.mod_lt at_ s
  have l := Nat.mod_le at_ size
  simp only [first, e]
  omega

/-- That line is the one found there. -/
theorem page_holds (all : List α) {at_ size : Nat} (h : at_ < all.length) (s : 0 < size) :
    all[at_] ∈ page all at_ size := by
  obtain ⟨low, high⟩ := on_its_page h s
  have i : at_ - first at_ all.length size < (page all at_ size).length := by
    simp only [page, List.length_take, List.length_drop]; omega
  have e : (page all at_ size)[at_ - first at_ all.length size] = all[at_] := by
    simp only [page, List.getElem_take, List.getElem_drop]
    congr 1; omega
  exact e ▸ List.getElem_mem i

/-- Every page begins a whole number of pages from the start, so pages do not overlap. -/
theorem first_aligned (at_ length size : Nat) : size ∣ first at_ length size := by
  simp only [first]
  exact Nat.dvd_sub_mod _

/-! ## What two scans say differently -/

/-- Open now and not before, of the ports both scans asked. -/
def only (asked : Finding → Bool) (a b : List Finding) : List Finding :=
  a.filter fun x => asked x && !b.contains x

theorem mem_only (asked : Finding → Bool) (a b : List Finding) (x : Finding) :
    x ∈ only asked a b ↔ x ∈ a ∧ asked x = true ∧ x ∉ b := by
  simp [only, List.mem_filter]

/-- A scan differs from itself in nothing. -/
theorem only_self (asked : Finding → Bool) (a : List Finding) : only asked a a = [] := by
  refine List.eq_nil_iff_forall_not_mem.2 fun x h => ?_
  have := (mem_only asked a a x).1 h
  exact this.2.2 this.1

/-- Nothing is both opened and gone. -/
theorem only_disjoint (asked : Finding → Bool) (a b : List Finding) (x : Finding)
    (h : x ∈ only asked a b) : x ∉ only asked b a := by
  intro g
  exact ((mem_only asked a b x).1 h).2.2 ((mem_only asked b a x).1 g).1

/-- A port one of the scans never asked is never called opened or gone. -/
theorem only_asked (asked : Finding → Bool) (a b : List Finding) (x : Finding)
    (h : asked x = false) : x ∉ only asked a b := by
  intro g
  have := ((mem_only asked a b x).1 g).2.1
  simp [h] at this

end Tree
