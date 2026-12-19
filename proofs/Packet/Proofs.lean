import Packet.Cores
/-!
What the cores guarantee. Every theorem is about `Fn.at` of a core: the term the Rust of masscand
is printed from. Arguments are machine words; where a theorem needs that, it says `< W`, which the
Rust type `u64` enforces.
-/
namespace Packet

/-! ## What each core computes, in plain terms -/

theorem scope_ok (s g a b c d r h : Nat) :
    scope.at "ok" [s, g, a, b, c, d, r, h] ≠ 0 ↔ s = g ∧ r &&& h = r := by core [scope]
theorem scope_snaplen (s g a b c d r h : Nat) :
    scope.at "snaplen" [s, g, a, b, c, d, r, h] = min a b := by core [scope] <;> words
theorem scope_seconds (s g a b c d r h : Nat) :
    scope.at "seconds" [s, g, a, b, c, d, r, h] = min c d := by core [scope] <;> words
theorem deliver_ok (o r : Nat) : deliver.at "ok" [o, r] ≠ 0 ↔ o ≠ 0 ∧ r ≠ 0 := by core [deliver]
theorem effect_ok (r q g : Nat) :
    effect.at "ok" [r, q, g] ≠ 0 ↔ r ≠ 0 ∧ r &&& q = r ∧ r &&& g = r := by core [effect]

theorem span_ok {captured at_ count : Nat} (hc : captured < W) :
    span.at "ok" [captured, at_, count] ≠ 0 ↔ at_ + count ≤ captured := by
  core [span] <;> words
theorem span_end {captured at_ count : Nat} (hc : captured < W)
    (h : span.at "ok" [captured, at_, count] ≠ 0) :
    span.at "end" [captured, at_, count] = at_ + count := by
  rw [span_ok hc] at h; core [span] <;> words

theorem lease_take_ok (n : Nat) : lease_take.at "ok" [n] ≠ 0 ↔ n = 0 := by core [lease_take]
theorem lease_take_holders (n : Nat) :
    lease_take.at "holders" [n] = if n = 0 then 1 else n := by core [lease_take]
theorem lease_share_ok (n : Nat) : lease_share.at "ok" [n] ≠ 0 ↔ 0 < n ∧ n < W - 1 := by
  core [lease_share] <;> words
theorem lease_share_holders (n : Nat) :
    lease_share.at "holders" [n] = if 0 < n ∧ n < W - 1 then n + 1 else n := by
  core [lease_share] <;> words
theorem lease_drop_free (n : Nat) : lease_drop.at "free" [n] ≠ 0 ↔ n = 1 := by core [lease_drop]
theorem lease_drop_holders {n : Nat} (h : n < W) : lease_drop.at "holders" [n] = n - 1 := by
  core [lease_drop] <;> words

theorem admit_ok {i b mi mb s : Nat} (hb : mb < W) :
    admit.at "ok" [i, b, mi, mb, s] ≠ 0 ↔ i < mi ∧ b + s ≤ mb := by core [admit] <;> words
theorem admit_items {i b mi mb s : Nat} (hi : mi < W) (hb : mb < W) :
    admit.at "items" [i, b, mi, mb, s] = if i < mi ∧ b + s ≤ mb then i + 1 else i := by
  core [admit] <;> words
theorem admit_bytes {i b mi mb s : Nat} (hb : mb < W) :
    admit.at "bytes" [i, b, mi, mb, s] = if i < mi ∧ b + s ≤ mb then b + s else b := by
  core [admit] <;> words
theorem release_items {i b s : Nat} (hi : i < W) : release.at "items" [i, b, s] = i - 1 := by
  core [release] <;> words
theorem release_bytes {i b s : Nat} (hb : b < W) : release.at "bytes" [i, b, s] = b - s := by
  core [release] <;> words

theorem activate_ok (a l e r : Nat) :
    activate.at "ok" [a, l, e, r] ≠ 0 ↔ r = 1 ∧ e = a ∧ l < W - 1 := by
  core [activate] <;> words
theorem activate_active (a l e r : Nat) :
    activate.at "active" [a, l, e, r] = if r = 1 ∧ e = a ∧ l < W - 1 then l + 1 else a := by
  core [activate] <;> words
theorem activate_latest (a l e r : Nat) :
    activate.at "latest" [a, l, e, r] = if r = 1 ∧ e = a ∧ l < W - 1 then l + 1 else l := by
  core [activate] <;> words

theorem stamp_generation (p a : Nat) :
    stamp.at "generation" [p, a] = if p = 0 then a else p := by core [stamp]
theorem runs_ok (s i : Nat) : runs.at "ok" [s, i] ≠ 0 ↔ 0 < s ∧ s = i := by core [runs] <;> words
theorem retire_ok (g a w f : Nat) :
    retire.at "ok" [g, a, w, f] ≠ 0 ↔ g ≠ a ∧ w = 0 ∧ f = 0 := by core [retire]

theorem resume_known (f n c : Nat) : resume.at "known" [f, n, c] ≠ 0 ↔ c ≤ n := by core [resume]
theorem resume_start (f n c : Nat) : resume.at "start" [f, n, c] = max c f := by
  core [resume] <;> words
theorem resume_gap {f n c : Nat} (hf : f < W) : resume.at "gap" [f, n, c] = f - c := by
  core [resume] <;> words
theorem seen_duplicate (s c : Nat) : seen.at "duplicate" [s, c] ≠ 0 ↔ s < c := by core [seen]

theorem budget_ok {u m c e : Nat} (hm : m < W) :
    budget.at "ok" [u, m, c, e] ≠ 0 ↔ u + c * e ≤ m := by
  core [budget]
  constructor
  · rintro ⟨hu, h⟩
    by_cases he : e = 0
    · subst he; simpa using hu
    · have h := h he
      have h1 : (m + (W - u)) % W = m - u := by omega
      rw [h1] at h
      have : c * e ≤ m - u := Nat.le_trans (Nat.mul_le_mul_right e h) (Nat.div_mul_le_self _ _)
      omega
  · intro h
    refine ⟨by omega, fun he => ?_⟩
    have h1 : (m + (W - u)) % W = m - u := by omega
    rw [h1, Nat.le_div_iff_mul_le (by omega)]; omega
theorem budget_used {u m c e : Nat} (hm : m < W) :
    budget.at "used" [u, m, c, e] = if u + c * e ≤ m then u + c * e else u := by
  have h := budget_ok (u := u) (m := m) (c := c) (e := e) hm
  have hlt : u + c * e ≤ m → (u + c * e % W) % W = u + c * e := by
    intro h; rw [Nat.mod_eq_of_lt (a := c * e) (by omega), Nat.mod_eq_of_lt (by omega)]
  core [budget] at h
  core [budget]
  split <;> split <;> simp_all

/-! ## 1. A request cannot widen what the operator granted -/

theorem and_eq_self_iff (a b : Nat) : a &&& b = a ↔ ∀ i, a.testBit i → b.testBit i := by
  constructor
  · intro h i hi
    rw [← h, Nat.testBit_and] at hi
    exact (Bool.and_eq_true _ _ ▸ hi).2
  · intro h
    apply Nat.eq_of_testBit_eq
    intro i
    rw [Nat.testBit_and]
    cases ha : a.testBit i
    · rfl
    · simp [h i ha]

/-- An admitted capture reads the granted source, keeps no more of a packet and takes no longer than
granted, and every right it has was granted. -/
theorem scope_never_widens {s g a b c d r h : Nat}
    (ok : scope.at "ok" [s, g, a, b, c, d, r, h] ≠ 0) :
    s = g ∧ scope.at "snaplen" [s, g, a, b, c, d, r, h] ≤ b
      ∧ scope.at "seconds" [s, g, a, b, c, d, r, h] ≤ d
      ∧ ∀ i, r.testBit i → h.testBit i := by
  rw [scope_ok] at ok
  refine ⟨ok.1, ?_, ?_, (and_eq_self_iff r h).1 ok.2⟩
  · rw [scope_snaplen]; omega
  · rw [scope_seconds]; omega

/-- Whatever a rule's own filter says, the packets it receives passed the operator's filter; and a
packet that passes both is never withheld. -/
theorem rule_stays_in_scope {P : Type} (outer rule : P → Nat) (packets : List P) :
    ∀ p, p ∈ packets.filter (fun p => deliver.at "ok" [outer p, rule p] ≠ 0) ↔
      p ∈ packets ∧ outer p ≠ 0 ∧ rule p ≠ 0 := by
  intro p; simp only [List.mem_filter, decide_eq_true_eq, deliver_ok]

/-! ## 2. A pipeline that runs has no cycle, no missing input and no mismatched edge -/

theorem graph_ok {gives takes src dst : List Nat} (hn : takes.length < W) (hg : gives.length < W)
    (he : src.length < W) (he' : dst.length < W) :
    graph.at "ok" [] [gives, takes, src, dst] ≠ 0 ↔
      gives.length = takes.length ∧ src.length = dst.length
      ∧ (∀ e, e < src.length → src.getD e 0 < dst.getD e 0 ∧ dst.getD e 0 < takes.length
          ∧ takes.getD (dst.getD e 0) 0 ≠ 0
          ∧ gives.getD (src.getD e 0) 0 = takes.getD (dst.getD e 0) 0)
      ∧ (∀ n, n < takes.length → takes.getD n 0 = 0 ∨ ∃ e, e < dst.length ∧ dst.getD e 0 = n) := by
  core [graph, Nat.mod_eq_of_lt hn, Nat.mod_eq_of_lt hg, Nat.mod_eq_of_lt he, Nat.mod_eq_of_lt he']
  grind

/-- `Leads src dst a b`: one or more edges lead from node `a` to node `b`. -/
inductive Leads (src dst : List Nat) : Nat → Nat → Prop where
  | edge {e : Nat} (h : e < src.length) : Leads src dst (src.getD e 0) (dst.getD e 0)
  | step {a b c : Nat} (h : Leads src dst a b) (h' : Leads src dst b c) : Leads src dst a c

/-- No node of an accepted pipeline reaches itself. -/
theorem graph_has_no_cycle {gives takes src dst : List Nat} (hn : takes.length < W)
    (hg : gives.length < W) (he : src.length < W) (he' : dst.length < W)
    (ok : graph.at "ok" [] [gives, takes, src, dst] ≠ 0) : ∀ n, ¬ Leads src dst n n := by
  rw [graph_ok hn hg he he'] at ok
  have up : ∀ a b, Leads src dst a b → a < b := by
    intro a b h
    induction h with
    | edge h => exact (ok.2.2.1 _ h).1
    | step _ _ h1 h2 => omega
  intro n h; exact Nat.lt_irrefl n (up n n h)

/-- Every node that takes something is brought exactly that, by an edge from an earlier node. -/
theorem graph_inputs_are_met {gives takes src dst : List Nat} (hn : takes.length < W)
    (hg : gives.length < W) (he : src.length < W) (he' : dst.length < W)
    (ok : graph.at "ok" [] [gives, takes, src, dst] ≠ 0) {n : Nat} (hlt : n < takes.length)
    (hne : takes.getD n 0 ≠ 0) :
    ∃ e, e < src.length ∧ dst.getD e 0 = n ∧ src.getD e 0 < n
      ∧ gives.getD (src.getD e 0) 0 = takes.getD n 0 := by
  rw [graph_ok hn hg he he'] at ok
  obtain ⟨_, hlen, hedges, hnodes⟩ := ok
  rcases hnodes n hlt with h | ⟨e, h1, h2⟩
  · exact absurd h hne
  · have := hedges e (by omega)
    exact ⟨e, by omega, h2, by omega, by rw [this.2.2.2, h2]⟩

/-! ## 3. A read stays inside the captured bytes -/

/-- An allowed read touches only captured bytes, and its end did not wrap around. -/
theorem read_stays_inside {captured at_ count : Nat} (hc : captured < W)
    (ok : span.at "ok" [captured, at_, count] ≠ 0) :
    ∀ i, at_ ≤ i → i < span.at "end" [captured, at_, count] → i < captured := by
  rw [span_end hc ok]
  rw [span_ok hc] at ok
  intro i _ h; omega

/-! ## 4. A buffer is never reused while somebody holds it -/

/-- What is done to one buffer. -/
inductive Use where
  | take
  | share
  | drop

/-- One step, as the pool does it: a step the core refuses changes nothing. `holders` is the count
the pool keeps; `who` is how many leases really exist. A lease exists from a take or share that was
allowed until it is dropped, so a drop without a lease cannot happen. -/
inductive Step : Nat × Nat → Use → Nat × Nat → Prop where
  | take {h who} (ok : lease_take.at "ok" [h] ≠ 0) :
      Step (h, who) .take (lease_take.at "holders" [h], who + 1)
  | share {h who} (ok : lease_share.at "ok" [h] ≠ 0) :
      Step (h, who) .share (lease_share.at "holders" [h], who + 1)
  | drop {h who} (some : 0 < who) : Step (h, who) .drop (lease_drop.at "holders" [h], who - 1)

inductive Steps : Nat × Nat → Nat × Nat → Prop where
  | none (s) : Steps s s
  | more {s t u use} (h : Steps s t) (h' : Step t use u) : Steps s u

/-- After any history the pool's count is the number of leases that exist. -/
theorem lease_count_is_true {h who : Nat} (run : Steps (0, 0) (h, who)) : h = who ∧ h < W := by
  generalize ht : (h, who) = t at run
  induction run generalizing h who with
  | none => cases ht; exact ⟨rfl, by decide⟩
  | more _ last ih =>
    cases last with
    | take ok =>
      cases ht
      obtain ⟨e, _⟩ := ih rfl
      rw [lease_take_ok] at ok
      rw [lease_take_holders]; subst ok; subst e; exact ⟨rfl, by decide⟩
    | share ok =>
      cases ht
      obtain ⟨e, _⟩ := ih rfl
      rw [lease_share_ok] at ok
      rw [lease_share_holders, ite_eq_left ok]; exact ⟨by omega, by omega⟩
    | drop some =>
      cases ht
      obtain ⟨e, l⟩ := ih rfl
      rw [lease_drop_holders l]; exact ⟨by omega, by omega⟩

/-- The pool hands a buffer out anew only when no lease of it exists. -/
theorem no_reuse_while_held {h who : Nat} (run : Steps (0, 0) (h, who))
    (ok : lease_take.at "ok" [h] ≠ 0) : who = 0 := by
  have := lease_count_is_true run; rw [lease_take_ok] at ok; omega

/-- The pool takes a buffer back exactly when the last lease of it ends. -/
theorem freed_by_the_last {h who : Nat} (run : Steps (0, 0) (h, who)) :
    lease_drop.at "free" [h] ≠ 0 ↔ who = 1 := by
  have := lease_count_is_true run; rw [lease_drop_free]; omega

/-! ## 5. A bounded store stays within its limits, and its account is right -/

def total : List Nat → Nat
  | [] => 0
  | n :: ns => n + total ns

theorem total_append (a b : List Nat) : total (a ++ b) = total a + total b := by
  induction a with
  | nil => simp [total]
  | cons x xs ih => simp only [List.cons_append, total, ih]; omega

/-- A store: the sizes of what it really holds, and what its account says. -/
structure Store where
  held : List Nat
  items : Nat
  bytes : Nat

inductive Change (mi mb : Nat) : Store → Store → Prop where
  /-- An item arrives. It is stored exactly when the core admits it. -/
  | put (s : Store) (n : Nat) : Change mi mb s
      ⟨if admit.at "ok" [s.items, s.bytes, mi, mb, n] ≠ 0 then s.held ++ [n] else s.held,
       admit.at "items" [s.items, s.bytes, mi, mb, n], admit.at "bytes" [s.items, s.bytes, mi, mb, n]⟩
  /-- Any item the store holds leaves it. -/
  | take (before after : List Nat) (n i b : Nat) : Change mi mb ⟨before ++ n :: after, i, b⟩
      ⟨before ++ after, release.at "items" [i, b, n], release.at "bytes" [i, b, n]⟩

inductive Changes (mi mb : Nat) : Store → Store → Prop where
  | none (s) : Changes mi mb s s
  | more {s t u} (h : Changes mi mb s t) (h' : Change mi mb t u) : Changes mi mb s u

/-- After any history the account is exact, and neither ceiling is passed. -/
theorem store_stays_bounded {mi mb : Nat} (hi : mi < W) (hb : mb < W) {s : Store}
    (run : Changes mi mb ⟨[], 0, 0⟩ s) :
    s.items = s.held.length ∧ s.bytes = total s.held ∧ s.held.length ≤ mi ∧ total s.held ≤ mb := by
  induction run with
  | none => simp [total]
  | @more t _ _ last ih =>
    obtain ⟨e1, e2, l1, l2⟩ := ih
    cases last with
    | put _ n =>
      by_cases ok : t.items < mi ∧ t.bytes + n ≤ mb
      · simp only [admit_items hi hb, admit_bytes hb, admit_ok hb, ite_eq_left ok]
        simp only [List.length_append, List.length_singleton, total_append, total]
        omega
      · simp only [admit_items hi hb, admit_bytes hb, admit_ok hb, ite_eq_right ok]
        exact ⟨e1, e2, l1, l2⟩
    | take before after n i b =>
      simp only [List.length_append, List.length_cons, total_append, total] at e1 e2 l1 l2 ⊢
      rw [release_items (by omega), release_bytes (by omega)]
      omega

/-! ## 6 and 9. Work belongs to one generation from admission to its end -/

/-- What can happen to the state of a rule while work is under way: (active, latest). -/
inductive Reload : Nat × Nat → Nat × Nat → Prop where
  | none (s) : Reload s s
  | more {s : Nat × Nat} {a l : Nat} (h : Reload s (a, l)) (e r : Nat) :
      Reload s (activate.at "active" [a, l, e, r], activate.at "latest" [a, l, e, r])

/-- Work admitted under generation `g` is done by `g` alone, however often the rule was reloaded
between its admission and its turn: the only instance `runs` lets at it is the one it was stamped
with, and the stamp is the active generation of that moment or the one its flow already had. -/
theorem work_keeps_its_generation {pinned active latest i : Nat} {later : Nat × Nat}
    (_ : Reload (active, latest) later)
    (ok : runs.at "ok" [stamp.at "generation" [pinned, active], i] ≠ 0) :
    i = if pinned = 0 then active else pinned := by
  rw [runs_ok, stamp_generation] at ok; exact ok.2.symm

/-- A flow keeps the generation that met it first: once pinned, no reload changes what its work is
stamped with, so a parser never sees another generation's state. -/
theorem flow_keeps_its_generation {g : Nat} (hg : g ≠ 0) (a b : Nat) :
    stamp.at "generation" [g, a] = g ∧ stamp.at "generation" [g, b] = stamp.at "generation" [g, a] := by
  simp [stamp_generation, hg]

/-! ## 7. A failed or stale reload changes nothing -/

theorem failed_reload_changes_nothing {a l e r : Nat} (bad : r ≠ 1 ∨ e ≠ a) :
    activate.at "ok" [a, l, e, r] = 0 ∧ activate.at "active" [a, l, e, r] = a
      ∧ activate.at "latest" [a, l, e, r] = l := by
  have h : ¬(r = 1 ∧ e = a ∧ l < W - 1) := by omega
  refine ⟨?_, ?_, ?_⟩
  · exact Classical.byContradiction fun c => h ((activate_ok a l e r).1 c)
  · rw [activate_active, ite_eq_right h]
  · rw [activate_latest, ite_eq_right h]

/-- Of two callers who saw the same active generation, only the first replaces it. -/
theorem second_of_two_is_refused {a l r r' : Nat} (hal : a ≤ l)
    (first : activate.at "ok" [a, l, a, r] ≠ 0) :
    activate.at "ok" [activate.at "active" [a, l, a, r], activate.at "latest" [a, l, a, r], a, r'] = 0 := by
  rw [activate_ok] at first
  refine (failed_reload_changes_nothing (.inr ?_)).1
  rw [activate_active, ite_eq_left first]; omega

/-- A number names one generation for ever: `latest` never falls, a new one is above all before it. -/
theorem generations_never_return {a l : Nat} {s : Nat × Nat} (hal : a ≤ l) (run : Reload (a, l) s) :
    s.1 ≤ s.2 ∧ l ≤ s.2 ∧ (s.1 = a ∨ l < s.1) := by
  induction run with
  | none => exact ⟨hal, Nat.le_refl _, .inl rfl⟩
  | @more a' l' _ e r ih =>
    have := ih
    simp only [activate_active, activate_latest] at this ⊢
    split <;> omega

/-! ## 8. A generation is thrown away only when nothing names it -/

/-- `work` and `flows` count what names the generation. Once it may go, no stamp can name it again:
it is not active, and no flow holds it. -/
theorem retired_is_never_asked_for {g a w f pinned : Nat} (ok : retire.at "ok" [g, a, w, f] ≠ 0)
    (hp : pinned = g → 0 < f) : w = 0 ∧ stamp.at "generation" [pinned, a] ≠ g := by
  rw [retire_ok] at ok
  obtain ⟨h1, h2, h3⟩ := ok
  refine ⟨h2, ?_⟩
  rw [stamp_generation]
  split
  · exact fun h => h1 h.symm
  · intro h; have := hp h; omega

/-! ## 10. A reader knows what it has, what it had and what it missed -/

/-- The journal holds `first ≤ i < next`. A reader that resumes gets every event it has not seen and
that is still there, gets none twice, and `gap` is the exact number of those it can never get. -/
theorem resume_is_honest {first next cursor : Nat} (hn : next < W) (hf : first ≤ next)
    (_ : resume.at "known" [first, next, cursor] ≠ 0) :
    let start := resume.at "start" [first, next, cursor]
    let gap := resume.at "gap" [first, next, cursor]
    (∀ i, first ≤ i → i < next → cursor ≤ i → start ≤ i)
      ∧ (∀ i, start ≤ i → seen.at "duplicate" [i, cursor] = 0)
      ∧ (∀ i, start ≤ i → i < next → first ≤ i)
      ∧ cursor + gap = start
      ∧ (gap = 0 ↔ ∀ i, cursor ≤ i → i < next → first ≤ i) := by
  simp only [resume_start, resume_gap (Nat.lt_of_le_of_lt hf hn)]
  refine ⟨by omega, ?_, by omega, by omega, ?_⟩
  · intro i hi
    exact Classical.byContradiction fun c => by have := (seen_duplicate i cursor).1 c; omega
  · constructor
    · omega
    · intro h
      by_cases hc : cursor < next
      · have := h cursor (Nat.le_refl _) hc; omega
      · omega

/-- An event is a duplicate exactly when its number is below the cursor. -/
theorem duplicates_are_recognised (i cursor : Nat) :
    seen.at "duplicate" [i, cursor] ≠ 0 ↔ i < cursor := seen_duplicate i cursor

/-! ## 11. A handler cannot take a right -/

theorem effect_needs_both {right requested granted : Nat}
    (ok : effect.at "ok" [right, requested, granted] ≠ 0) :
    right ≠ 0 ∧ ∀ i, right.testBit i → requested.testBit i ∧ granted.testBit i := by
  rw [effect_ok] at ok
  exact ⟨ok.1, fun i h => ⟨(and_eq_self_iff _ _).1 ok.2.1 i h, (and_eq_self_iff _ _).1 ok.2.2 i h⟩⟩

/-! ## 12. Everything a capture keeps fits its budget -/

/-- Components that were set aside one after another, each (count, most bytes of one). -/
def setAside (most : Nat) : Nat → List (Nat × Nat) → Nat
  | used, [] => used
  | used, (c, e) :: rest => setAside most (budget.at "used" [used, most, c, e]) rest

def allFit (most : Nat) : Nat → List (Nat × Nat) → Prop
  | _, [] => True
  | used, (c, e) :: rest =>
    budget.at "ok" [used, most, c, e] ≠ 0 ∧ allFit most (budget.at "used" [used, most, c, e]) rest

/-- If every component was granted, their sizes add up, without wrapping, to what is set aside, and
that is within the budget. With `store_stays_bounded` for each component, what a capture keeps in
accounted stores never passes `most`. Memory of the allocator, of wasmtime's compiled code and of
libpcap is outside this account. -/
theorem retained_state_is_bounded {most : Nat} (hm : most < W) (parts : List (Nat × Nat)) :
    ∀ used, used ≤ most → allFit most used parts →
      setAside most used parts = used + total (parts.map fun p => p.1 * p.2)
        ∧ setAside most used parts ≤ most := by
  induction parts with
  | nil => intro used hu _; simp [setAside, total, hu]
  | cons p rest ih =>
    intro used hu fit
    obtain ⟨c, e⟩ := p
    obtain ⟨ok, fit⟩ := fit
    rw [budget_ok hm] at ok
    simp only [setAside, List.map_cons, total]
    rw [budget_used hm, ite_eq_left ok] at fit ⊢
    have := ih _ ok fit
    exact ⟨by rw [this.1]; omega, this.2⟩

end Packet
