//! Generations of one rule: reload, racing reloads, rollback, draining work and pinned flows.

use extend::limits::{DRAINING, PINNED_FLOWS};
use extend::{Refused, Slot, Stamp};

#[test]
fn nothing_runs_before_the_first_activation() {
    let mut slot: Slot<&str> = Slot::new();
    let stamp = slot.admit(Some(1));
    assert_eq!(stamp, Stamp { generation: 0, flow: Some(1) });
    assert!(!slot.runs(stamp, 0));
    assert_eq!(slot.done(stamp), Vec::<u64>::new());
    assert_eq!((slot.active(), slot.latest(), slot.held()), (0, 0, vec![]));
    assert_eq!(slot.pinned(1), None);
    assert!(slot.get(0).is_none());
}

#[test]
fn two_activations_racing_on_one_generation_let_one_win() {
    let mut slot = Slot::new();
    assert_eq!(slot.activate(0, true, "v1"), Ok((1, vec![])));
    // Both callers saw generation 1; the first publishes, the second learns it lost and what is active.
    assert_eq!(slot.activate(1, true, "v2"), Ok((2, vec![1])));
    assert_eq!(slot.activate(1, true, "v3"), Err(Refused::Conflict { active: 2 }));
    assert_eq!((slot.active(), slot.latest(), *slot.get(2).unwrap()), (2, 2, "v2"));
    // A package that failed its trial is never made active, and nothing changes.
    assert_eq!(slot.activate(2, false, "broken"), Err(Refused::Conflict { active: 2 }));
    assert_eq!((slot.active(), slot.latest(), slot.held()), (2, 2, vec![2]));
}

#[test]
fn a_rollback_is_one_more_activation_of_the_old_value() {
    let mut slot = Slot::new();
    slot.activate(0, true, "v1").unwrap();
    slot.activate(1, true, "v2").unwrap();
    let (generation, gone) = slot.activate(2, true, "v1").unwrap();
    // Generations never return: the old value comes back under a new number.
    assert_eq!((generation, gone), (3, vec![2]));
    assert_eq!(*slot.get(3).unwrap(), "v1");
    assert!(slot.get(1).is_none());
}

#[test]
fn work_admitted_before_a_reload_is_run_by_the_old_generation() {
    let mut slot = Slot::new();
    slot.activate(0, true, "old").unwrap();
    let before = slot.admit(None);
    let (new, gone) = slot.activate(1, true, "new").unwrap();
    assert_eq!((new, gone), (2, vec![]));
    let after = slot.admit(None);
    assert_eq!((before.generation, after.generation), (1, 2));
    assert_eq!(*slot.get(before.generation).unwrap(), "old");
    assert!(slot.runs(before, 1) && !slot.runs(before, 2));
    assert!(slot.runs(after, 2) && !slot.runs(after, 1));
    assert_eq!(slot.counts(1), Some((1, 0)));
    assert!(slot.done(after).is_empty());
    assert_eq!(slot.done(before), vec![1]);
    assert_eq!(slot.held(), vec![2]);
    // A stamp of a generation that is gone changes nothing.
    assert!(slot.done(before).is_empty());
}

#[test]
fn a_flow_keeps_the_generation_that_met_it_first() {
    let mut slot = Slot::new();
    slot.activate(0, true, 1).unwrap();
    let first = slot.admit(Some(7));
    assert_eq!(slot.pinned(7), Some(1));
    slot.activate(1, true, 2).unwrap();
    let again = slot.admit(Some(7));
    let other = slot.admit(Some(8));
    assert_eq!((first.generation, again.generation, other.generation), (1, 1, 2));
    assert_eq!(slot.counts(1), Some((2, 1)));
    assert!(slot.done(first).is_empty());
    assert!(slot.done(again).is_empty());
    // The pinned flow alone keeps generation 1; when it ends, the generation goes.
    assert_eq!(slot.held(), vec![1, 2]);
    assert_eq!(slot.unpin(7), vec![1]);
    assert!(slot.unpin(7).is_empty());
    assert_eq!(slot.pinned(8), Some(2));
}

#[test]
fn the_pin_map_is_bounded() {
    let mut slot = Slot::new();
    slot.activate(0, true, ()).unwrap();
    for flow in 0..PINNED_FLOWS as u64 {
        slot.admit(Some(flow));
    }
    let late = slot.admit(Some(u64::MAX));
    assert_eq!(late.generation, 1);
    assert_eq!(slot.pinned(u64::MAX), None);
    assert_eq!(slot.counts(1), Some((PINNED_FLOWS as u64 + 1, PINNED_FLOWS as u64)));
}

#[test]
fn only_so_many_generations_drain() {
    let mut slot = Slot::new();
    slot.activate(0, true, 0).unwrap();
    let mut held = vec![];
    for n in 1..=DRAINING {
        held.push(slot.admit(None));
        slot.activate(n, true, n).unwrap();
    }
    held.push(slot.admit(None));
    assert_eq!(slot.activate(DRAINING + 1, true, 99), Err(Refused::Busy));
    assert_eq!(slot.active(), DRAINING + 1);
    // Once the oldest has done its work there is room again, and it is reported as gone.
    let oldest = held.remove(0);
    assert_eq!(slot.done(oldest), vec![1]);
    assert_eq!(slot.activate(DRAINING + 1, true, 99), Ok((DRAINING + 2, vec![])));
}
