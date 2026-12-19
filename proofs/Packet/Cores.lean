import Packet.Lang
/-!
The decision cores of the packet runtime. Each is the code masscand runs, not a model of it:
`Emit.lean` prints `rust/packet/src/proved.rs` from this list, and CI refuses a file that differs.
-/
namespace Packet
open E

@[simp] def v := E.var
@[simp] def yes (name about : String) (value : E) : Out := ⟨name, .truth, about, value⟩
@[simp] def word (name about : String) (value : E) : Out := ⟨name, .word, about, value⟩
/-- The smaller of two words. -/
@[simp] def least (a b : E) : E := ite (le a b) a b

/-- What a request may have, given what the operator granted. -/
def scope : Fn where
  name := "scope"
  about := "What a request gets of what the operator granted. `rights` are bits; `seconds` and `snaplen` are ceilings."
  params := ["source", "granted_source", "snaplen", "most_snaplen", "seconds", "most_seconds", "rights", "granted_rights"]
  outs := [
    yes "ok" "The source is the granted one, and no right is asked for that was not granted."
      (and (eq (v "source") (v "granted_source")) (eq (band (v "rights") (v "granted_rights")) (v "rights"))),
    word "snaplen" "Bytes of a packet to keep." (least (v "snaplen") (v "most_snaplen")),
    word "seconds" "Time the capture may take." (least (v "seconds") (v "most_seconds"))]

/-- Whether a rule receives a packet. -/
def deliver : Fn where
  name := "deliver"
  about := "Whether a rule receives a packet: the operator's filter let it through, and the rule's own did."
  params := ["outer", "rule"]
  outs := [yes "ok" "Both filters keep the packet." (and (v "outer") (v "rule"))]

/-- Whether a pipeline may run. -/
def graph : Fn where
  name := "graph"
  about := "Whether a pipeline may run. Node `i` gives `gives[i]` and takes `takes[i]`, 0 for nothing; edge `e` leads from `from[e]` to `to[e]`."
  params := []
  slices := ["gives", "takes", "from", "to"]
  outs := [yes "ok" "Every edge leads forward between matching types, and whoever takes something has an edge that brings it."
    (and (and (eq (len "gives") (len "takes")) (eq (len "from") (len "to")))
      (and
        (all "e" (len "from")
          (and (and (lt (get "from" (v "e")) (get "to" (v "e"))) (lt (get "to" (v "e")) (len "takes")))
               (and (not (eq (get "takes" (get "to" (v "e"))) (lit 0)))
                    (eq (get "gives" (get "from" (v "e"))) (get "takes" (get "to" (v "e")))))))
        (all "n" (len "takes")
          (or (eq (get "takes" (v "n")) (lit 0))
              (any "e" (len "to") (eq (get "to" (v "e")) (v "n")))))))]

/-- Whether bytes may be read. -/
def span : Fn where
  name := "span"
  about := "Whether `count` bytes from `at` lie within the `captured` bytes of a packet."
  params := ["captured", "at", "count"]
  outs := [
    yes "ok" "They do." (and (le (v "count") (v "captured")) (le (v "at") (sub (v "captured") (v "count")))),
    word "end" "Where they end; only meaningful when `ok`." (add (v "at") (v "count"))]

/-- A buffer gets its first holder. -/
def lease_take : Fn where
  name := "lease_take"
  about := "Hands a buffer to its first holder."
  params := ["holders"]
  outs := [
    yes "ok" "Nobody holds it." (eq (v "holders") (lit 0)),
    word "holders" "Holders from now on." (ite (eq (v "holders") (lit 0)) (lit 1) (v "holders"))]

/-- A buffer gets one more holder. -/
def lease_share : Fn where
  name := "lease_share"
  about := "Gives a held buffer one more holder, who may read it and not write it."
  params := ["holders"]
  outs := [
    yes "ok" "Somebody holds it, and the count has room."
      (and (lt (lit 0) (v "holders")) (lt (v "holders") (lit (W - 1)))),
    word "holders" "Holders from now on."
      (ite (and (lt (lit 0) (v "holders")) (lt (v "holders") (lit (W - 1)))) (add (v "holders") (lit 1)) (v "holders"))]

/-- A holder of a buffer is done. -/
def lease_drop : Fn where
  name := "lease_drop"
  about := "Takes one holder from a buffer."
  params := ["holders"]
  outs := [
    yes "free" "That was the last one, so the buffer may be used again." (eq (v "holders") (lit 1)),
    word "holders" "Holders from now on." (ite (lt (lit 0) (v "holders")) (sub (v "holders") (lit 1)) (lit 0))]

@[simp] def fits : E :=
  and (lt (v "items") (v "most_items"))
    (and (le (v "size") (v "most_bytes")) (le (v "bytes") (sub (v "most_bytes") (v "size"))))

/-- Something wants into a bounded store. -/
def admit : Fn where
  name := "admit"
  about := "Whether one more item of `size` bytes fits a store with a ceiling for items and one for bytes."
  params := ["items", "bytes", "most_items", "most_bytes", "size"]
  outs := [
    yes "ok" "It fits." fits,
    word "items" "Items from now on." (ite fits (add (v "items") (lit 1)) (v "items")),
    word "bytes" "Bytes from now on." (ite fits (add (v "bytes") (v "size")) (v "bytes"))]

/-- Something leaves a bounded store. -/
def release : Fn where
  name := "release"
  about := "Takes an item of `size` bytes out of the account of a store that holds it."
  params := ["items", "bytes", "size"]
  outs := [
    word "items" "Items from now on." (ite (lt (lit 0) (v "items")) (sub (v "items") (lit 1)) (lit 0)),
    word "bytes" "Bytes from now on." (ite (le (v "size") (v "bytes")) (sub (v "bytes") (v "size")) (lit 0))]

@[simp] def swaps : E :=
  and (and (eq (v "ready") (lit 1)) (eq (v "expected") (v "active"))) (lt (v "latest") (lit (W - 1)))

/-- A prepared handler wants to become the active one. -/
def activate : Fn where
  name := "activate"
  about := "Makes a prepared generation the active one, if the caller saw the active one. Generations count from 1; 0 is none. `latest` is the last number ever given out."
  params := ["active", "latest", "expected", "ready"]
  outs := [
    yes "ok" "It is active now." swaps,
    word "active" "The active generation from now on." (ite swaps (add (v "latest") (lit 1)) (v "active")),
    word "latest" "The last number given out." (ite swaps (add (v "latest") (lit 1)) (v "latest"))]

/-- Which generation does a piece of work. -/
def stamp : Fn where
  name := "stamp"
  about := "The generation a piece of work gets when it is admitted: its flow's, if the flow has one already, and otherwise the active one."
  params := ["pinned", "active"]
  outs := [word "generation" "It stays with the work until the work is done."
    (ite (eq (v "pinned") (lit 0)) (v "active") (v "pinned"))]

/-- Whether an instance may do a piece of work. -/
def runs : Fn where
  name := "runs"
  about := "Whether the instance of generation `instance` may do work stamped `stamped`."
  params := ["stamped", "instance"]
  outs := [yes "ok" "It is the very generation the work was admitted under."
    (and (lt (lit 0) (v "stamped")) (eq (v "stamped") (v "instance")))]

/-- Whether a generation may be thrown away. -/
def retire : Fn where
  name := "retire"
  about := "Whether a generation may be thrown away: it is not the active one, and no admitted work and no flow still names it."
  params := ["generation", "active", "work", "flows"]
  outs := [yes "ok" "Nothing will ask for it again."
    (and (not (eq (v "generation") (v "active"))) (and (eq (v "work") (lit 0)) (eq (v "flows") (lit 0))))]

/-- Where a reader goes on. -/
def resume : Fn where
  name := "resume"
  about := "Where a reader goes on in a journal that still holds the events from `first` up to, not including, `next`. `cursor` is the next event the reader has not seen."
  params := ["first", "next", "cursor"]
  outs := [
    yes "known" "The journal gave out every event before the cursor." (le (v "cursor") (v "next")),
    word "start" "The first event to read." (ite (lt (v "cursor") (v "first")) (v "first") (v "cursor")),
    word "gap" "Events the reader missed because the journal no longer holds them."
      (ite (lt (v "cursor") (v "first")) (sub (v "first") (v "cursor")) (lit 0))]

/-- What an event is to a reader. -/
def seen : Fn where
  name := "seen"
  about := "Whether a reader whose next unseen event is `cursor` has had the event `sequence` before."
  params := ["sequence", "cursor"]
  outs := [yes "duplicate" "It has." (lt (v "sequence") (v "cursor"))]

/-- Whether an effect a handler asks for happens. -/
def effect : Fn where
  name := "effect"
  about := "Whether an effect a handler asks for may happen: it is one right, the handler's manifest asked for it, and the operator granted it."
  params := ["right", "requested", "granted"]
  outs := [yes "ok" "All three hold."
    (and (not (eq (v "right") (lit 0)))
      (and (eq (band (v "right") (v "requested")) (v "right")) (eq (band (v "right") (v "granted")) (v "right"))))]

@[simp] def affordable : E :=
  and (le (v "used") (v "most"))
    (or (eq (v "each") (lit 0)) (le (v "count") (div (sub (v "most") (v "used")) (v "each"))))

/-- Whether one more component fits the budget. -/
def budget : Fn where
  name := "budget"
  about := "Sets `count` things of at most `each` bytes aside out of a budget."
  params := ["used", "most", "count", "each"]
  outs := [
    yes "ok" "There is that much left." affordable,
    word "used" "Set aside from now on." (ite affordable (add (v "used") (mul (v "count") (v "each"))) (v "used"))]

/-- Every core, in the order of the Rust file. -/
def cores : List Fn :=
  [scope, deliver, graph, span, lease_take, lease_share, lease_drop, admit, release, activate,
   stamp, runs, retire, resume, seen, effect, budget]

end Packet
