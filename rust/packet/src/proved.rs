//! The decision cores, printed by `lake exe emit` from `proofs/Packet/Cores.lean`. Do not edit.
//! `proofs/Packet/Proofs.lean` proves what they guarantee; `proofs/README.md` says what is trusted.
#![allow(unused_parens, clippy::nonminimal_bool, clippy::too_many_arguments, clippy::double_parens)]

/// A word of a slice, 0 beyond its end.
fn word(slice: &[u64], at: u64) -> u64 {
    usize::try_from(at).ok().and_then(|at| slice.get(at)).copied().unwrap_or(0)
}

/// What [`scope`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Scope {
    /// The source is the granted one, and no right is asked for that was not granted.
    pub ok: bool,
    /// Bytes of a packet to keep.
    pub snaplen: u64,
    /// Time the capture may take.
    pub seconds: u64,
}

/// What a request gets of what the operator granted. `rights` are bits; `seconds` and `snaplen` are ceilings.
pub fn scope(
    source: u64,
    granted_source: u64,
    snaplen: u64,
    most_snaplen: u64,
    seconds: u64,
    most_seconds: u64,
    rights: u64,
    granted_rights: u64,
) -> Scope {
    Scope {
        ok: (source == granted_source) && ((rights & granted_rights) == rights),
        snaplen: if snaplen <= most_snaplen { snaplen } else { most_snaplen },
        seconds: if seconds <= most_seconds { seconds } else { most_seconds },
    }
}

/// What [`deliver`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Deliver {
    /// Both filters keep the packet.
    pub ok: bool,
}

/// Whether a rule receives a packet: the operator's filter let it through, and the rule's own did.
pub fn deliver(outer: u64, rule: u64) -> Deliver {
    Deliver { ok: (outer != 0) && (rule != 0) }
}

/// What [`graph`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Graph {
    /// Every edge leads forward between matching types, and whoever takes something has an edge that brings it.
    pub ok: bool,
}

/// Whether a pipeline may run. Node `i` gives `gives[i]` and takes `takes[i]`, 0 for nothing; edge `e` leads from `from[e]` to `to[e]`.
pub fn graph(gives: &[u64], takes: &[u64], from: &[u64], to: &[u64]) -> Graph {
    Graph {
        ok: (((gives.len() as u64) == (takes.len() as u64))
            && ((from.len() as u64) == (to.len() as u64)))
            && (((0..(from.len() as u64)).all(|e| {
                ((word(from, e) < word(to, e)) && (word(to, e) < (takes.len() as u64)))
                    && ((!(word(takes, word(to, e)) == 0u64))
                        && (word(gives, word(from, e)) == word(takes, word(to, e))))
            })) && ((0..(takes.len() as u64)).all(|n| {
                (word(takes, n) == 0u64) || ((0..(to.len() as u64)).any(|e| word(to, e) == n))
            }))),
    }
}

/// What [`span`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Span {
    /// They do.
    pub ok: bool,
    /// Where they end; only meaningful when `ok`.
    pub end: u64,
}

/// Whether `count` bytes from `at` lie within the `captured` bytes of a packet.
pub fn span(captured: u64, at: u64, count: u64) -> Span {
    Span {
        ok: (count <= captured) && (at <= captured.wrapping_sub(count)),
        end: at.wrapping_add(count),
    }
}

/// What [`lease_take`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LeaseTake {
    /// Nobody holds it.
    pub ok: bool,
    /// Holders from now on.
    pub holders: u64,
}

/// Hands a buffer to its first holder.
pub fn lease_take(holders: u64) -> LeaseTake {
    LeaseTake { ok: holders == 0u64, holders: if holders == 0u64 { 1 } else { holders } }
}

/// What [`lease_share`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LeaseShare {
    /// Somebody holds it, and the count has room.
    pub ok: bool,
    /// Holders from now on.
    pub holders: u64,
}

/// Gives a held buffer one more holder, who may read it and not write it.
pub fn lease_share(holders: u64) -> LeaseShare {
    LeaseShare {
        ok: (0u64 < holders) && (holders < 18446744073709551615u64),
        holders: if (0u64 < holders) && (holders < 18446744073709551615u64) {
            holders.wrapping_add(1)
        } else {
            holders
        },
    }
}

/// What [`lease_drop`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LeaseDrop {
    /// That was the last one, so the buffer may be used again.
    pub free: bool,
    /// Holders from now on.
    pub holders: u64,
}

/// Takes one holder from a buffer.
pub fn lease_drop(holders: u64) -> LeaseDrop {
    LeaseDrop {
        free: holders == 1u64,
        holders: if 0u64 < holders { holders.wrapping_sub(1) } else { 0 },
    }
}

/// What [`admit`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Admit {
    /// It fits.
    pub ok: bool,
    /// Items from now on.
    pub items: u64,
    /// Bytes from now on.
    pub bytes: u64,
}

/// Whether one more item of `size` bytes fits a store with a ceiling for items and one for bytes.
pub fn admit(items: u64, bytes: u64, most_items: u64, most_bytes: u64, size: u64) -> Admit {
    Admit {
        ok: (items < most_items)
            && ((size <= most_bytes) && (bytes <= most_bytes.wrapping_sub(size))),
        items: if (items < most_items)
            && ((size <= most_bytes) && (bytes <= most_bytes.wrapping_sub(size)))
        {
            items.wrapping_add(1)
        } else {
            items
        },
        bytes: if (items < most_items)
            && ((size <= most_bytes) && (bytes <= most_bytes.wrapping_sub(size)))
        {
            bytes.wrapping_add(size)
        } else {
            bytes
        },
    }
}

/// What [`release`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Release {
    /// Items from now on.
    pub items: u64,
    /// Bytes from now on.
    pub bytes: u64,
}

/// Takes an item of `size` bytes out of the account of a store that holds it.
pub fn release(items: u64, bytes: u64, size: u64) -> Release {
    Release {
        items: if 0u64 < items { items.wrapping_sub(1) } else { 0 },
        bytes: if size <= bytes { bytes.wrapping_sub(size) } else { 0 },
    }
}

/// What [`activate`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Activate {
    /// It is active now.
    pub ok: bool,
    /// The active generation from now on.
    pub active: u64,
    /// The last number given out.
    pub latest: u64,
}

/// Makes a prepared generation the active one, if the caller saw the active one. Generations count from 1; 0 is none. `latest` is the last number ever given out.
pub fn activate(active: u64, latest: u64, expected: u64, ready: u64) -> Activate {
    Activate {
        ok: ((ready == 1u64) && (expected == active)) && (latest < 18446744073709551615u64),
        active: if ((ready == 1u64) && (expected == active)) && (latest < 18446744073709551615u64) {
            latest.wrapping_add(1)
        } else {
            active
        },
        latest: if ((ready == 1u64) && (expected == active)) && (latest < 18446744073709551615u64) {
            latest.wrapping_add(1)
        } else {
            latest
        },
    }
}

/// What [`stamp`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Stamp {
    /// It stays with the work until the work is done.
    pub generation: u64,
}

/// The generation a piece of work gets when it is admitted: its flow's, if the flow has one already, and otherwise the active one.
pub fn stamp(pinned: u64, active: u64) -> Stamp {
    Stamp { generation: if pinned == 0u64 { active } else { pinned } }
}

/// What [`runs`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Runs {
    /// It is the very generation the work was admitted under.
    pub ok: bool,
}

/// Whether the instance of generation `instance` may do work stamped `stamped`.
pub fn runs(stamped: u64, instance: u64) -> Runs {
    Runs { ok: (0u64 < stamped) && (stamped == instance) }
}

/// What [`retire`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Retire {
    /// Nothing will ask for it again.
    pub ok: bool,
}

/// Whether a generation may be thrown away: it is not the active one, and no admitted work and no flow still names it.
pub fn retire(generation: u64, active: u64, work: u64, flows: u64) -> Retire {
    Retire { ok: (!(generation == active)) && ((work == 0u64) && (flows == 0u64)) }
}

/// What [`resume`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Resume {
    /// The journal gave out every event before the cursor.
    pub known: bool,
    /// The first event to read.
    pub start: u64,
    /// Events the reader missed because the journal no longer holds them.
    pub gap: u64,
}

/// Where a reader goes on in a journal that still holds the events from `first` up to, not including, `next`. `cursor` is the next event the reader has not seen.
pub fn resume(first: u64, next: u64, cursor: u64) -> Resume {
    Resume {
        known: cursor <= next,
        start: if cursor < first { first } else { cursor },
        gap: if cursor < first { first.wrapping_sub(cursor) } else { 0 },
    }
}

/// What [`seen`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Seen {
    /// It has.
    pub duplicate: bool,
}

/// Whether a reader whose next unseen event is `cursor` has had the event `sequence` before.
pub fn seen(sequence: u64, cursor: u64) -> Seen {
    Seen { duplicate: sequence < cursor }
}

/// What [`effect`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Effect {
    /// All three hold.
    pub ok: bool,
}

/// Whether an effect a handler asks for may happen: it is one right, the handler's manifest asked for it, and the operator granted it.
pub fn effect(right: u64, requested: u64, granted: u64) -> Effect {
    Effect {
        ok: (!(right == 0u64)) && (((right & requested) == right) && ((right & granted) == right)),
    }
}

/// What [`budget`] answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Budget {
    /// There is that much left.
    pub ok: bool,
    /// Set aside from now on.
    pub used: u64,
}

/// Sets `count` things of at most `each` bytes aside out of a budget.
pub fn budget(used: u64, most: u64, count: u64, each: u64) -> Budget {
    Budget {
        ok: (used <= most)
            && ((each == 0u64)
                || (count <= most.wrapping_sub(used).checked_div(each).unwrap_or(0))),
        used: if (used <= most)
            && ((each == 0u64) || (count <= most.wrapping_sub(used).checked_div(each).unwrap_or(0)))
        {
            used.wrapping_add(count.wrapping_mul(each))
        } else {
            used
        },
    }
}
