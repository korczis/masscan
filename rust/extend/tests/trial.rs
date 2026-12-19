//! The shipped packages pass their own fixtures; always-fails traps as its fixture expects; every
//! difference is reported with where it is.

mod common;

use common::{batches, sandbox, shipped};
use extend::trial::{Outcome, differ, trial};
use extend::{FaultKind, Package};
use serde_json::json;

#[test]
fn every_shipped_package_passes_its_fixtures() {
    // HTTP messages come out of the shared reassembly, which this crate's test batcher does not
    // have; masscand's capture tests trial that package through the real pipeline.
    let ids: Vec<String> =
        common::shipped_ids().into_iter().filter(|id| id != "always-fails").collect();
    for id in &ids {
        let package = shipped(id);
        if package.manifest().input == extend::manifest::Input::Http {
            assert!(
                batches(package.manifest(), b"").is_err(),
                "{id}: this batcher refuses what it cannot make"
            );
            continue;
        }
        let compiled = sandbox().compile(&package).unwrap();
        let report = trial(&compiled, &package, &batches, 10_000);
        assert!(report.passed(), "{id}: {report:#?}");
        assert_eq!(&report.id, id);
        assert!(report.fixtures.iter().all(|o| o.batches == 1));
    }
}

#[test]
fn always_fails_traps_as_its_fixture_expects() {
    let package = shipped("always-fails");
    assert!(package.manifest().title.starts_with("Exists to show a failing handler"));
    let compiled = sandbox().compile(&package).unwrap();
    let report = trial(&compiled, &package, &batches, 10_000);
    assert!(report.passed(), "{report:#?}");
    let outcome = &report.fixtures[0];
    assert_eq!(outcome.expected.as_deref(), Some("trap"));
    let fault = outcome.fault.clone().unwrap();
    assert_eq!(fault.kind, FaultKind::Trap);
    let says = "always-fails fails on purpose, on a batch of 2 records";
    assert!(fault.detail.contains(says));
    assert_eq!((outcome.observations, outcome.differences.len()), (0, 0));
    let shown = serde_json::to_value(&report).unwrap();
    assert_eq!(shown["fixtures"][0]["fault"]["kind"], "trap");
}

#[test]
fn a_wrong_expectation_is_reported_where_it_is() {
    let package = shipped("talkers");
    let mut files = package.files().clone();
    let changed = json!([{"kind": "syn-scan", "severity": "notice", "record": 16, "fields": {"source": "192.0.2.10"}, "extra": true}]);
    files.insert("scan.json".into(), changed.to_string().into_bytes());
    let package = Package::from_files(files).unwrap();
    let compiled = sandbox().compile(&package).unwrap();
    let report = trial(&compiled, &package, &batches, 10_000);
    let outcome: &Outcome = &report.fixtures[0];
    assert_eq!(
        outcome.differences,
        [
            "$[0].extra: expected true, got nothing",
            "$[0].fields.ports: expected nothing, got 11",
            "$[0].record: expected 16, got 17",
        ]
    );
    assert!(!outcome.passed() && report.fixtures[1].passed() && !report.passed());
}

#[test]
fn a_pcap_that_gives_no_batches_is_reported() {
    let package = shipped("null");
    let compiled = sandbox().compile(&package).unwrap();
    let refuse = |_: &extend::Manifest, _: &[u8]| -> Result<Vec<Vec<u8>>, String> {
        Err("cut short".into())
    };
    let report = trial(&compiled, &package, &refuse, 10);
    assert_eq!(report.fixtures[0].differences, ["quiet.pcap: cut short"]);
    assert_eq!(report.fixtures[0].batches, 0);
    assert_eq!(batches(package.manifest(), b"junk"), Err("not a pcap of Ethernet".into()));
}

#[test]
fn differences_are_found_in_arrays_objects_and_values() {
    let mut out = Vec::new();
    let want = json!([1, {"a": 1, "b": [true]}]);
    differ("$", Some(&want), Some(&json!([1, {"b": [false, null], "a": 1}, 3])), &mut out);
    assert_eq!(
        out,
        [
            "$[1].b[0]: expected true, got false",
            "$[1].b[1]: expected nothing, got null",
            "$[2]: expected nothing, got 3"
        ]
    );
    let mut same = Vec::new();
    differ("$", Some(&json!({"x": 1, "y": 2})), Some(&json!({"y": 2, "x": 1})), &mut same);
    assert!(same.is_empty());
}

#[test]
fn an_expected_fault_must_come_and_be_of_its_kind() {
    // A handler that says nothing, expected to trap: no fault came.
    let quiet = shipped("null");
    let mut files = quiet.files().clone();
    files.insert("quiet.json".into(), br#"{"fault": "trap"}"#.to_vec());
    let package = Package::from_files(files).unwrap();
    let compiled = sandbox().compile(&package).unwrap();
    let outcome = trial(&compiled, &package, &batches, 10_000).fixtures.remove(0);
    assert_eq!(outcome.differences, ["$: a trap fault was expected, and none came"]);
    assert!(!outcome.passed());
    // always-fails traps, but the fixture expects running out of fuel.
    let failing = shipped("always-fails");
    let mut files = failing.files().clone();
    files.insert("two.json".into(), br#"{"fault": "fuel"}"#.to_vec());
    let package = Package::from_files(files).unwrap();
    let compiled = sandbox().compile(&package).unwrap();
    let outcome = trial(&compiled, &package, &batches, 10_000).fixtures.remove(0);
    assert!(outcome.differences.is_empty() && outcome.fault.is_some() && !outcome.passed());
}
