//! Packages from folders and from files: names, sizes, the code's digest, the fixtures, the digest.

mod common;

use common::{files, manifest};
use extend::Package;
use extend::limits::{FILE_BYTES, FILES};
use extend::package::{pack, unpack};
use serde_json::json;
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

fn folder(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("extend-package-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn good() -> BTreeMap<String, Vec<u8>> {
    files(&manifest("wasm", b"code"), b"code")
}

fn refused(files: BTreeMap<String, Vec<u8>>) -> String {
    Package::from_files(files).unwrap_err().to_string()
}

#[test]
fn a_package_is_read_from_a_folder_or_from_files_alike() {
    let from_dir = common::shipped("talkers");
    let from_files = Package::from_files(from_dir.files().clone()).unwrap();
    assert_eq!(from_dir.digest(), from_files.digest());
    assert_eq!(from_dir.manifest().id, "talkers");
    assert!(from_dir.code().starts_with(b"// Notices"));
    assert!(from_dir.file("scan.pcap").is_some() && from_dir.file("nothing").is_none());
    // The digest covers names as well as contents.
    let mut renamed = good();
    let code = renamed.remove("empty.json").unwrap();
    renamed.insert("empty.json".into(), code.clone());
    renamed.insert("README.md".into(), Vec::new());
    assert_ne!(
        Package::from_files(renamed).unwrap().digest(),
        Package::from_files(good()).unwrap().digest()
    );
    assert_eq!(Package::from_files(good()).unwrap().digest(), extend::sha256(&pack(&good())));
}

#[test]
fn a_folder_holds_plain_files_within_the_limits() {
    let dir = folder("sub");
    for (name, content) in good() {
        fs::write(dir.join(name), content).unwrap();
    }
    assert!(Package::from_dir(&dir).is_ok());
    fs::create_dir(dir.join("fixtures")).unwrap();
    assert_eq!(
        Package::from_dir(&dir).unwrap_err().to_string(),
        "fixtures: a package holds plain files and no folder or link"
    );
    fs::remove_dir(dir.join("fixtures")).unwrap();
    fs::write(dir.join("big.bin"), vec![0; FILE_BYTES as usize + 1]).unwrap();
    assert!(
        Package::from_dir(&dir).unwrap_err().to_string().starts_with("big.bin: a file has at most")
    );
    fs::remove_file(dir.join("big.bin")).unwrap();
    for n in 0..FILES {
        fs::write(dir.join(format!("extra{n}.txt")), b"").unwrap();
    }
    assert!(
        Package::from_dir(&dir).unwrap_err().message.starts_with("a package has at most 64 files")
    );
    fs::remove_dir_all(&dir).unwrap();
    assert!(Package::from_dir(&dir).is_err());
}

#[test]
fn names_sizes_and_the_whole_are_bounded() {
    let mut many = good();
    for n in 0..FILES {
        many.insert(format!("f{n}"), Vec::new());
    }
    assert_eq!(refused(many), "package: a package has at most 64 files");
    for name in ["../up", "a/b", ".hidden", "", "with space"] {
        let mut bad = good();
        bad.insert(name.into(), Vec::new());
        assert!(refused(bad).ends_with("no path"), "{name}");
    }
    let mut big = good();
    big.insert("big".into(), vec![0; FILE_BYTES as usize + 1]);
    assert_eq!(refused(big), "big: a file has at most 8388608 bytes");
    let mut whole = good();
    for n in 0..5 {
        whole.insert(format!("part{n}"), vec![0; 7 << 20]);
    }
    assert_eq!(refused(whole), "package: a package has at most 16777216 bytes");
}

#[test]
fn the_manifest_its_code_and_its_fixtures_must_be_there() {
    let mut no_manifest = good();
    no_manifest.remove("manifest.yaml");
    assert_eq!(refused(no_manifest), "manifest.yaml: missing");
    let mut binary = good();
    binary.insert("manifest.yaml".into(), vec![0xff]);
    assert_eq!(refused(binary), "manifest.yaml: not UTF-8");
    let mut no_code = good();
    no_code.remove("handler.wasm");
    assert_eq!(refused(no_code), "handler.wasm: missing");
    let mut other_code = good();
    other_code.insert("handler.wasm".into(), b"other".to_vec());
    assert!(refused(other_code).starts_with("handler.wasm: its SHA-256 is "));
    let mut no_pcap = good();
    no_pcap.remove("empty.pcap");
    assert_eq!(refused(no_pcap), "empty.pcap: missing");
    let mut no_expect = good();
    no_expect.remove("empty.json");
    assert_eq!(refused(no_expect), "empty.json: missing");
    let mut not_json = good();
    not_json.insert("empty.json".into(), b"[\n1,\n".to_vec());
    let error = Package::from_files(not_json).unwrap_err();
    assert_eq!((error.file.as_str(), error.line), ("empty.json", Some(3)));
    let mut object = good();
    object.insert("empty.json".into(), json!({}).to_string().into_bytes());
    let said = "empty.json: the expected observations are an array, or {\"fault\": <kind>}";
    assert_eq!(refused(object), said);
    for wrong in
        [json!({"fault": "sleepy"}), json!({"fault": "trap", "also": 1}), json!({"fault": 1})]
    {
        let mut files = good();
        files.insert("empty.json".into(), wrong.to_string().into_bytes());
        assert_eq!(refused(files), said, "{wrong}");
    }
    let mut trap = good();
    trap.insert("empty.json".into(), json!({"fault": "trap"}).to_string().into_bytes());
    Package::from_files(trap).unwrap();
}

#[test]
fn an_archive_is_read_back_with_every_length_checked() {
    let files = good();
    assert_eq!(unpack(&pack(&files)).unwrap(), files);
    let whole = pack(&files);
    assert_eq!(unpack(&whole[..whole.len() - 1]).unwrap_err(), "the archive ends inside a file");
    assert_eq!(unpack(&[1, 0]).unwrap_err(), "the archive ends inside a file");
    let mut bad_name = 1u32.to_le_bytes().to_vec();
    bad_name.extend_from_slice(&[0xff, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert_eq!(unpack(&bad_name).unwrap_err(), "a name is not UTF-8");
    let one = pack(&BTreeMap::from([("a".to_string(), vec![1])]));
    assert_eq!(unpack(&[one.clone(), one].concat()).unwrap_err(), "a name comes twice");
}
