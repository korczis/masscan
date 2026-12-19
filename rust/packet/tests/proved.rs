//! `src/proved.rs` answers as the Lean terms it was printed from: `lake exe emit vectors` wrote
//! `tests/vectors.jsonl` with Lean's own `eval`.

use packet::proved;
use serde_json::Value;

fn answers(core: &str, a: &[u64], s: &[Vec<u64>]) -> Vec<u64> {
    let b = u64::from;
    match core {
        "scope" => {
            let r = proved::scope(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7]);
            vec![b(r.ok), r.snaplen, r.seconds]
        }
        "deliver" => vec![b(proved::deliver(a[0], a[1]).ok)],
        "graph" => vec![b(proved::graph(&s[0], &s[1], &s[2], &s[3]).ok)],
        "span" => {
            let r = proved::span(a[0], a[1], a[2]);
            vec![b(r.ok), r.end]
        }
        "lease_take" => {
            let r = proved::lease_take(a[0]);
            vec![b(r.ok), r.holders]
        }
        "lease_share" => {
            let r = proved::lease_share(a[0]);
            vec![b(r.ok), r.holders]
        }
        "lease_drop" => {
            let r = proved::lease_drop(a[0]);
            vec![b(r.free), r.holders]
        }
        "admit" => {
            let r = proved::admit(a[0], a[1], a[2], a[3], a[4]);
            vec![b(r.ok), r.items, r.bytes]
        }
        "release" => {
            let r = proved::release(a[0], a[1], a[2]);
            vec![r.items, r.bytes]
        }
        "activate" => {
            let r = proved::activate(a[0], a[1], a[2], a[3]);
            vec![b(r.ok), r.active, r.latest]
        }
        "stamp" => vec![proved::stamp(a[0], a[1]).generation],
        "runs" => vec![b(proved::runs(a[0], a[1]).ok)],
        "retire" => vec![b(proved::retire(a[0], a[1], a[2], a[3]).ok)],
        "resume" => {
            let r = proved::resume(a[0], a[1], a[2]);
            vec![b(r.known), r.start, r.gap]
        }
        "seen" => vec![b(proved::seen(a[0], a[1]).duplicate)],
        "effect" => vec![b(proved::effect(a[0], a[1], a[2]).ok)],
        "budget" => {
            let r = proved::budget(a[0], a[1], a[2], a[3]);
            vec![b(r.ok), r.used]
        }
        other => panic!("no core {other}"),
    }
}

#[test]
fn every_core_answers_as_lean_evaluates_it() {
    let words = |v: &Value| v.as_array().unwrap().iter().map(|n| n.as_u64().unwrap()).collect();
    let (mut seen, mut cores) = (0, std::collections::BTreeSet::new());
    for line in include_str!("vectors.jsonl").lines() {
        let v: Value = serde_json::from_str(line).unwrap();
        let core = v["core"].as_str().unwrap();
        let slices: Vec<Vec<u64>> = v["slices"].as_array().unwrap().iter().map(words).collect();
        let got = answers(core, &words(&v["args"]), &slices);
        assert_eq!(got, words(&v["answers"]), "{line}");
        (seen, _) = (seen + 1, cores.insert(core.to_owned()));
    }
    assert_eq!(cores.len(), 17, "every core has vectors");
    assert!(seen >= 17 * 60);
}

#[test]
#[should_panic(expected = "no core")]
fn an_unknown_core_is_no_vector() {
    answers("nothing", &[], &[]);
}
