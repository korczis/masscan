//! Properties of a rule's generations over generated sequences of admissions, completions, ended
//! flows and racing activations (mandate properties 6, 7, 8 and 9).

use extend::limits::DRAINING;
use extend::{Refused, Slot, Stamp};
use proptest::prelude::*;
use std::collections::HashMap;

#[derive(Debug, Clone)]
enum Step {
    /// Work of a flow (or of none), admitted now.
    Admit(Option<u8>),
    /// The oldest outstanding piece of work at this index is done.
    Done(prop::sample::Index),
    /// A flow ended.
    End(u8),
    /// A reload that saw `active + offset` as active, and passed its trial or not.
    Activate(i8, bool),
}

fn steps() -> impl Strategy<Value = Vec<Step>> {
    let step = prop_oneof![
        3 => prop::option::of(0u8..6).prop_map(Step::Admit),
        3 => any::<prop::sample::Index>().prop_map(Step::Done),
        1 => (0u8..6).prop_map(Step::End),
        2 => (-1i8..=1, prop::bool::weighted(0.8)).prop_map(|(o, r)| Step::Activate(o, r)),
    ];
    prop::collection::vec(step, 0..120)
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 512, ..ProptestConfig::default() })]

    #[test]
    fn generations_follow_their_contract(steps in steps()) {
        let mut slot: Slot<u64> = Slot::new();
        let mut outstanding: Vec<Stamp> = Vec::new();
        // Which generation each flow is pinned to, as the model has it.
        let mut pins: HashMap<u64, u64> = HashMap::new();
        for step in steps {
            match step {
                Step::Admit(flow) => {
                    let flow = flow.map(u64::from);
                    let stamp = slot.admit(flow);
                    // 6, 9: work of a pinned flow keeps its generation; other work gets the active one.
                    let want = flow.and_then(|f| pins.get(&f).copied()).unwrap_or(slot.active());
                    prop_assert_eq!(stamp.generation, want);
                    if let (Some(f), true) = (flow, stamp.generation != 0) {
                        pins.entry(f).or_insert(stamp.generation);
                    }
                    prop_assert!(slot.runs(stamp, stamp.generation) == (stamp.generation != 0));
                    if stamp.generation != 0 {
                        prop_assert!(!slot.runs(stamp, stamp.generation + 1));
                    }
                    outstanding.push(stamp);
                }
                Step::Done(i) if !outstanding.is_empty() => {
                    let stamp = outstanding.remove(i.index(outstanding.len()));
                    slot.done(stamp);
                }
                Step::Done(_) => {}
                Step::End(flow) => {
                    pins.remove(&u64::from(flow));
                    slot.unpin(u64::from(flow));
                }
                Step::Activate(offset, ready) => {
                    let before = (slot.active(), slot.latest(), slot.held());
                    let expected = slot.active().saturating_add_signed(i64::from(offset));
                    match slot.activate(expected, ready, before.1 + 1) {
                        Ok((generation, _)) => {
                            prop_assert!(ready && expected == before.0);
                            prop_assert_eq!(generation, before.1 + 1);
                            prop_assert_eq!(slot.active(), generation);
                            prop_assert_eq!(slot.get(generation).map(|v| *v), Some(generation));
                        }
                        // 7: a refused activation changes nothing a reader can see.
                        Err(Refused::Conflict { active }) => {
                            prop_assert!(!ready || expected != before.0);
                            prop_assert_eq!(active, before.0);
                            prop_assert_eq!((slot.active(), slot.latest()), (before.0, before.1));
                        }
                        Err(Refused::Busy) => {
                            prop_assert_eq!((slot.active(), slot.latest()), (before.0, before.1));
                            prop_assert!(slot.held().len() as u64 > DRAINING);
                        }
                    }
                }
            }
            // 8: a generation is held while work or a flow names it, and the active one always.
            let held = slot.held();
            for stamp in outstanding.iter().filter(|s| s.generation != 0) {
                prop_assert!(held.contains(&stamp.generation), "{} went with work outstanding", stamp.generation);
                prop_assert!(slot.get(stamp.generation).is_some());
            }
            for generation in pins.values() {
                prop_assert!(held.contains(generation), "{} went while a flow was pinned to it", generation);
            }
            if slot.active() != 0 {
                prop_assert!(held.contains(&slot.active()));
            }
            prop_assert!(held.len() as u64 <= DRAINING + 1, "at most {} drain beside the active one", DRAINING);
            // What nothing names any more and is not active is gone.
            for generation in &held {
                let named = *generation == slot.active()
                    || outstanding.iter().any(|s| s.generation == *generation)
                    || pins.values().any(|g| g == generation);
                prop_assert!(named, "{} is held though nothing names it", generation);
            }
        }
    }
}
