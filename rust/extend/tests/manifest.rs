//! Every check of the manifest table, each refused with what is wrong; the rights.

mod common;

use extend::manifest::{Input, Kind, Link, Manifest, Runtime, State};
use extend::{Error, rights};
use serde_json::{Value, json};

fn parse(m: &Value) -> Result<Manifest, Error> {
    Manifest::parse(&serde_yaml_ng::to_string(m).unwrap())
}

fn refused(edit: impl FnOnce(&mut Value)) -> String {
    let mut m = common::manifest("wasm", b"code");
    edit(&mut m);
    let error = parse(&m).unwrap_err();
    assert_eq!((error.file.as_str(), error.line), ("manifest.yaml", None));
    error.message
}

#[test]
fn a_good_manifest_is_read_whole() {
    let m = parse(&common::manifest("wasm", b"code")).unwrap();
    assert_eq!(
        (m.kind, m.runtime, m.input, m.state),
        (Kind::PacketHandler, Runtime::Wasm, Input::Packet, State::Capture)
    );
    assert_eq!((m.links.clone(), m.rights(), m.budget.fuel), (vec![Link::Ethernet], 0, 50_000_000));
    assert_eq!(m.settings(None).unwrap(), json!({"most": 3}));
    assert_eq!(m.settings(Some(&json!({"most": 9}))).unwrap(), json!({"most": 9}));
    assert_eq!((Input::Dns as u16, Link::Sll2 as u16, Runtime::Rhai.ending()), (3, 276, ".rhai"));
    let ids = common::shipped_ids();
    assert!(ids.len() >= 6, "{ids:?}");
    for id in ids {
        let text =
            std::fs::read_to_string(common::handlers().join(&id).join("manifest.yaml")).unwrap();
        assert_eq!(Manifest::parse(&text).unwrap().id, id);
    }
}

#[test]
fn yaml_errors_name_the_line() {
    let error = Manifest::parse("schema: masscan.extension/v1\nkind: [\n").unwrap_err();
    assert_eq!(error.file, "manifest.yaml");
    assert!(error.line.is_some());
    assert!(error.to_string().starts_with("manifest.yaml:"), "{error}");
    let text = serde_yaml_ng::to_string(&common::manifest("wasm", b"code")).unwrap();
    let error = Manifest::parse(&format!("{text}colour: blue\n")).unwrap_err();
    assert!(error.message.contains("unknown field `colour`"), "{error}");
    let error = Manifest::parse(&text.replace("packet-handler", "script")).unwrap_err();
    assert!(error.message.contains("unknown variant `script`"), "{error}");
    let plain = Error { file: "x".into(), line: None, message: "y".into() };
    assert_eq!(plain.to_string(), "x: y");
}

type Case = (Box<dyn FnOnce(&mut Value)>, &'static str);

#[test]
fn every_field_is_checked() {
    let cases: Vec<Case> = vec![
        (
            Box::new(|m| m["schema"] = json!("other/v2")),
            "schema is masscan.extension/v1, not other/v2",
        ),
        (Box::new(|m| m["id"] = json!("Upper")), "id \"Upper\" is not 1 to 64 of a-z, 0-9 and -"),
        (Box::new(|m| m["id"] = json!("x".repeat(65))), "is not 1 to 64"),
        (Box::new(|m| m["version"] = json!("1.2")), "version \"1.2\" is not major.minor.patch"),
        (Box::new(|m| m["version"] = json!("1.x.3")), "is not major.minor.patch"),
        (Box::new(|m| m["title"] = json!("two\nlines")), "title is one line of at most 100 bytes"),
        (
            Box::new(|m| m["description"] = json!(" ")),
            "description is one paragraph of at most 400 bytes",
        ),
        (Box::new(|m| m["abi"] = json!(2)), "abi is 1, not 2"),
        (
            Box::new(|m| m["state"] = json!("flow")),
            "state flow needs input flow: only flow input sees the end of a flow",
        ),
        (
            Box::new(|m| m["entry"] = json!("handler.rhai")),
            "entry \"handler.rhai\" is a file name that ends with .wasm",
        ),
        (Box::new(|m| m["entry"] = json!("../handler.wasm")), "is a file name"),
        (Box::new(|m| m["sha256"] = json!("ABC")), "sha256 is 64 lower-case hex digits"),
        (Box::new(|m| m["links"] = json!([])), "links names each link type once, at least one"),
        (Box::new(|m| m["links"] = json!(["raw", "raw"])), "links names each link type once"),
        (
            Box::new(|m| m["prefilter"] = json!("tcp\nudp")),
            "prefilter is one line of at most 1024 bytes",
        ),
        (Box::new(|m| m["rights"] = json!(["root"])), "rights: no right is called \"root\""),
        (Box::new(|m| m["rights"] = json!(["payload", "payload"])), "rights names each right once"),
        (
            Box::new(|m| m["config"] = json!({"type": "array"})),
            "config is a JSON Schema of type object",
        ),
        (Box::new(|m| m["output"] = json!({"type": "object", "minProperties": "x"})), "output: "),
        (
            Box::new(|m| m["config"]["properties"]["most"]["default"] = json!("x")),
            "config: its defaults: ",
        ),
        (Box::new(|m| m["budget"]["fuel"] = json!(0)), "budget.fuel is 1 to 20000000000, not 0"),
        (
            Box::new(|m| m["budget"]["memory-pages"] = json!(1025)),
            "budget.memory-pages is 1 to 1024, not 1025",
        ),
        (Box::new(|m| m["fixtures"] = json!([])), "fixtures lists at least one"),
        (
            Box::new(|m| m["fixtures"][0]["pcap"] = json!("a.cap")),
            "fixtures[0].pcap is a file name that ends with .pcap",
        ),
        (
            Box::new(|m| m["fixtures"][0]["expect"] = json!("a.txt")),
            "fixtures[0].expect is a file name that ends with .json",
        ),
        (Box::new(|m| m["fixtures"][0]["config"] = json!({"most": "x"})), "fixtures[0].config: "),
        (
            Box::new(|m| m["bench"] = json!("other.pcap")),
            "bench \"other.pcap\" is the pcap of one of the fixtures",
        ),
        (Box::new(|m| m["proofs"] = json!(["magic"])), "proofs: no claim \"magic\""),
        (Box::new(|m| m["proofs"] = json!(["read", "read"])), "proofs names each claim once"),
    ];
    for (edit, says) in cases {
        let message = refused(edit);
        assert!(message.contains(says), "{message:?} does not say {says:?}");
    }
}

#[test]
fn settings_are_an_object_with_defaults_checked_against_the_schema() {
    let mut raw = common::manifest("wasm", b"code");
    raw["config"]["additionalProperties"] = json!(false);
    let m = parse(&raw).unwrap();
    assert_eq!(m.settings(Some(&json!(3))).unwrap_err(), "settings are an object");
    assert!(m.settings(Some(&json!({"other": 1}))).is_err());
    let mut broken = m.clone();
    broken.config = json!({"type": "object", "minProperties": "x"});
    assert!(broken.settings(None).is_err());
}

#[test]
fn rights_have_names_and_need_both_the_ask_and_the_grant() {
    assert_eq!(rights::bits(&["payload"]), Ok(rights::PAYLOAD));
    assert_eq!(rights::bits::<&str>(&[]), Ok(0));
    assert_eq!(rights::bits(&["payload", "wire"]), Err("no right is called \"wire\"".into()));
    assert_eq!(rights::names(1 | 8), vec!["payload"]);
    assert!(rights::may(rights::PAYLOAD, 1, 1));
    assert!(!rights::may(rights::PAYLOAD, 1, 0));
    assert!(!rights::may(rights::PAYLOAD, 0, 1));
    assert!(!rights::may(0, 1, 1));
    let mut raw = common::manifest("wasm", b"code");
    raw["rights"] = json!(["payload"]);
    assert_eq!(parse(&raw).unwrap().rights(), rights::PAYLOAD);
}
