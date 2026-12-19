//! The store: kept across a restart, a changed or cut file refused with its reason and without losing
//! the others, bounded, and never removing what is active or in use.

mod common;

use extend::limits::{ACTIVATIONS, IDS, REVISIONS};
use extend::store::{Record, Revision};
use extend::{Package, Store, sha256};
use serde_json::{Value, json};
use std::fs;
use std::path::{Path, PathBuf};

fn root(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("extend-store-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    dir
}

/// Version `n` of a package called `id`.
fn version(id: &str, n: u64) -> Package {
    let mut m = common::manifest("wasm", b"code");
    m["id"] = json!(id);
    m["version"] = json!(format!("1.0.{n}"));
    Package::from_files(common::files(&m, b"code")).unwrap()
}

fn never(_: u64) -> bool {
    false
}

/// Writes a record as the store signs it.
fn sign(root: &Path, file: &str, record: Value) {
    let text = json!({"sum": sha256(record.to_string().as_bytes()), "record": record});
    fs::write(root.join("ids").join(file), text.to_string()).unwrap();
}

#[test]
fn what_is_kept_is_there_after_a_restart() {
    let dir = root("restart");
    let mut store = Store::open(&dir).unwrap();
    let first = version("talker", 1);
    assert_eq!(store.add(&first, &never).unwrap(), 1);
    assert_eq!(store.add(&first, &never).unwrap(), 1);
    assert_eq!(store.add(&version("talker", 2), &never).unwrap(), 2);
    store.activate("talker", 2).unwrap();
    store.activate("talker", 1).unwrap();
    drop(store);
    // A write that never got to its rename leaves a temporary file; it is cleared.
    fs::write(dir.join("ids/.talker.json.tmp"), b"{").unwrap();
    let store = Store::open(&dir).unwrap();
    assert!(store.refused().is_empty());
    assert!(!dir.join("ids/.talker.json.tmp").exists());
    assert_eq!(store.ids().collect::<Vec<_>>(), ["talker"]);
    let record = store.record("talker").unwrap();
    assert_eq!(record.activations, [2, 1]);
    assert_eq!(record.active().unwrap().version, "1.0.1");
    assert_eq!(
        record.revision(2).unwrap(),
        &Revision {
            number: 2,
            digest: version("talker", 2).digest().into(),
            version: "1.0.2".into()
        }
    );
    assert_eq!(store.load("talker", 1).unwrap().digest(), first.digest());
    assert!(store.record("other").is_none());
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_changed_or_cut_file_is_refused_and_the_others_are_kept() {
    let dir = root("tamper");
    let mut store = Store::open(&dir).unwrap();
    for id in ["alpha", "bravo", "charlie", "delta"] {
        store.add(&version(id, 1), &never).unwrap();
    }
    drop(store);
    let text = fs::read_to_string(dir.join("ids/alpha.json")).unwrap();
    fs::write(dir.join("ids/alpha.json"), text.replace("1.0.1", "6.6.6")).unwrap();
    fs::write(dir.join("ids/bravo.json"), &text[..text.len() / 2]).unwrap();
    fs::rename(dir.join("ids/charlie.json"), dir.join("ids/echo.json")).unwrap();
    fs::write(dir.join("ids/Not An Id.json"), b"{}").unwrap();
    let store = Store::open(&dir).unwrap();
    let refused: Vec<String> = store.refused().iter().map(ToString::to_string).collect();
    assert_eq!(refused.len(), 4);
    assert_eq!(refused[0], "ids/Not An Id.json: not <id>.json");
    assert_eq!(refused[1], "ids/alpha.json: its sum does not match: it was changed or cut");
    assert!(refused[2].starts_with("ids/bravo.json: unreadable: "), "{}", refused[2]);
    assert_eq!(refused[3], "ids/echo.json: it is the record of \"charlie\"");
    assert_eq!(store.ids().collect::<Vec<_>>(), ["delta"]);
    // Changed content is refused when it is loaded.
    let digest = store.record("delta").unwrap().revisions[0].digest.clone();
    let content = dir.join("content").join(&digest);
    let mut bytes = fs::read(&content).unwrap();
    bytes[0] ^= 1;
    fs::write(&content, bytes).unwrap();
    let error = store.load("delta", 1).unwrap_err();
    assert_eq!(
        error.to_string(),
        format!("content/{digest}: its SHA-256 is not its name: it was changed or cut")
    );
    fs::remove_file(&content).unwrap();
    assert!(store.load("delta", 1).unwrap_err().file.starts_with("content/"));
    assert_eq!(store.load("delta", 2).unwrap_err().to_string(), "delta.json: no revision 2");
    assert_eq!(store.load("nobody", 1).unwrap_err().to_string(), "nobody.json: no such id");
    // Its content is gone, so the record is refused on the next start.
    let again = Store::open(&dir).unwrap();
    let delta = again.refused().iter().find(|e| e.file == "ids/delta.json").unwrap();
    assert_eq!(delta.message, "the content of revision 1 is missing");
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_record_that_breaks_its_own_rules_is_refused() {
    let dir = root("rules");
    let mut store = Store::open(&dir).unwrap();
    store.add(&version("kept", 1), &never).unwrap();
    let digest = store.record("kept").unwrap().revisions[0].digest.clone();
    let revision = |n: u64| json!({"number": n, "digest": digest, "version": "1.0.0"});
    let record = |id: &str, revisions: Vec<Value>, activations: Vec<u64>| json!({"id": id, "revisions": revisions, "activations": activations});
    sign(&dir, "a.json", record("a", vec![], vec![]));
    sign(&dir, "b.json", record("b", vec![revision(2), revision(1)], vec![]));
    sign(&dir, "c.json", record("c", (1..=REVISIONS as u64 + 1).map(revision).collect(), vec![]));
    sign(&dir, "d.json", record("d", vec![revision(1)], vec![1; ACTIVATIONS + 1]));
    sign(&dir, "e.json", record("e", vec![revision(1)], vec![5]));
    sign(
        &dir,
        "f.json",
        json!({"id": "f", "revisions": [revision(1)], "activations": [], "extra": 1}),
    );
    let store = Store::open(&dir).unwrap();
    let said: Vec<&str> = store.refused().iter().map(|e| e.message.as_str()).collect();
    assert_eq!(
        &said[..5],
        [
            "it has 1 to 16 revisions",
            "its revisions are not in order",
            "it has 1 to 16 revisions",
            "it remembers at most 64 activations",
            "its active revision 5 is not one of its revisions",
        ]
    );
    assert!(said[5].contains("unknown field `extra`"), "{}", said[5]);
    assert_eq!(store.ids().collect::<Vec<_>>(), ["kept"]);
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn revisions_are_bounded_and_what_is_active_or_in_use_stays() {
    let dir = root("bounded");
    let mut store = Store::open(&dir).unwrap();
    for n in 1..=REVISIONS as u64 {
        store.add(&version("x", n), &never).unwrap();
    }
    store.activate("x", 1).unwrap();
    let digest =
        |store: &Store, n: u64| store.record("x").unwrap().revision(n).unwrap().digest.clone();
    let numbers = |store: &Store| -> Vec<u64> {
        store.record("x").unwrap().revisions.iter().map(|r| r.number).take(3).collect()
    };
    // Revision 1 is active, so the oldest other one goes, and its content with it.
    let two = digest(&store, 2);
    assert_eq!(store.add(&version("x", 17), &never).unwrap(), 17);
    assert_eq!(numbers(&store), [1, 3, 4]);
    assert!(!dir.join("content").join(two).exists());
    // Revision 3 is in use, so 4 goes.
    assert_eq!(store.add(&version("x", 18), &|n| n == 3).unwrap(), 18);
    assert_eq!(numbers(&store), [1, 3, 5]);
    let error = store.add(&version("x", 19), &|_| true).unwrap_err();
    assert_eq!(error.to_string(), "x.json: all 16 revisions are active or in use");
    // Two revisions taking turns fill the history past its bound; the oldest turns go.
    for turn in 0..ACTIVATIONS + 6 {
        store.activate("x", [1, 3][turn % 2]).unwrap();
    }
    store.activate("x", 3).unwrap();
    let record: Record = store.record("x").unwrap().clone();
    assert_eq!((record.activations.len(), record.active().unwrap().number), (ACTIVATIONS, 3));
    assert_eq!(store.activate("x", 2).unwrap_err().to_string(), "x.json: no revision 2");
    assert_eq!(store.activate("y", 1).unwrap_err().to_string(), "y.json: no such id");
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn ids_are_bounded() {
    let dir = root("ids");
    let mut store = Store::open(&dir).unwrap();
    for n in 0..IDS {
        store.add(&version(&format!("id{n:03}"), 1), &never).unwrap();
    }
    let error = store.add(&version("one-more", 1), &never).unwrap_err();
    assert_eq!(error.to_string(), "one-more.json: the store keeps at most 256 ids");
    let digest = store.record("id000").unwrap().revisions[0].digest.clone();
    drop(store);
    sign(
        &dir,
        "zzz.json",
        json!({"id": "zzz", "revisions": [{"number": 1, "digest": digest, "version": "1.0.0"}], "activations": []}),
    );
    let store = Store::open(&dir).unwrap();
    assert_eq!(store.refused()[0].to_string(), "ids/zzz.json: more than 256 ids");
    assert_eq!(store.ids().count(), IDS);
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_store_that_can_not_be_written_says_so() {
    let dir = root("blocked");
    fs::create_dir_all(dir.parent().unwrap()).unwrap();
    fs::write(&dir, b"a file, not a folder").unwrap();
    assert!(Store::open(&dir).is_err());
    fs::remove_file(&dir).unwrap();
    let mut store = Store::open(&dir).unwrap();
    fs::remove_dir_all(dir.join("content")).unwrap();
    assert!(store.add(&version("x", 1), &never).is_err());
    fs::create_dir(dir.join("content")).unwrap();
    store.add(&version("x", 1), &never).unwrap();
    fs::remove_dir_all(dir.join("ids")).unwrap();
    assert!(store.activate("x", 1).unwrap_err().file.ends_with("x.json"));
    fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn content_another_record_names_stays() {
    let dir = root("shared");
    let mut store = Store::open(&dir).unwrap();
    store.add(&version("x", 1), &never).unwrap();
    let digest = store.record("x").unwrap().revisions[0].digest.clone();
    // A record written by hand that names the same content as x's first revision.
    let twin = json!({"id": "twin", "revisions": [{"number": 1, "digest": digest, "version": "1.0.1"}], "activations": []});
    sign(&dir, "twin.json", twin);
    let mut store = Store::open(&dir).unwrap();
    assert_eq!(store.ids().count(), 2);
    for n in 2..=REVISIONS as u64 + 1 {
        store.add(&version("x", n), &never).unwrap();
    }
    assert_eq!(store.record("x").unwrap().revisions[0].number, 2);
    assert!(dir.join("content").join(&digest).exists(), "twin still names it");
    fs::remove_dir_all(&dir).unwrap();
}

proptest::proptest! {
    #![proptest_config(proptest::prelude::ProptestConfig { cases: 128, ..Default::default() })]

    /// However revisions are activated, again and again, the active one is the last asked for, the
    /// history never holds the same one twice in a row, and the store reads the same after a restart.
    #[test]
    fn activating_what_is_active_changes_nothing(asked in proptest::collection::vec(1u64..=3, 1..40)) {
        let dir = root(&format!("again-{}", asked.iter().map(u64::to_string).collect::<String>()));
        let mut store = Store::open(&dir).unwrap();
        for n in 1..=3 {
            store.add(&version("again", n), &never).unwrap();
        }
        for &n in &asked {
            store.activate("again", n).unwrap();
            let record = store.record("again").unwrap();
            proptest::prop_assert_eq!(record.active().map(|r| r.number), Some(n));
            proptest::prop_assert!(record.activations.windows(2).all(|w| w[0] != w[1]), "{:?}", record.activations);
            proptest::prop_assert!(record.activations.len() <= ACTIVATIONS);
        }
        let before = store.record("again").unwrap().clone();
        drop(store);
        let again = Store::open(&dir).unwrap();
        proptest::prop_assert_eq!(again.record("again").unwrap(), &before);
        let _ = fs::remove_dir_all(&dir);
    }
}
