//! The sandbox with real WebAssembly: what each fault is, that a fault spoils the batch and the
//! instance, and the shipped modules.

mod common;

use common::{Rec, batch, module, rhai, sandbox, shipped, v4, wat};
use extend::{Fault, FaultKind, Observation, Sandbox, Severity};
use serde_json::{Value, json};
use std::sync::atomic::{AtomicBool, Ordering};

fn one() -> Vec<u8> {
    batch(&[Rec::default()])
}

/// The fault a package's module gives on one batch, from compiling to handling.
fn fault(package: &extend::Package) -> Fault {
    let run = || -> Result<Vec<Observation>, Fault> {
        let mut instance = sandbox().compile(package)?.instantiate(1000)?;
        instance.configure(None)?;
        instance.handle(&one())
    };
    run().unwrap_err()
}

fn said(body: &str, answer: &[u8]) -> Fault {
    fault(&wat(&module(body, answer), |_| {}))
}

#[test]
fn null_says_nothing_and_packet_meta_counts() {
    let compiled = sandbox().compile(&shipped("null")).unwrap();
    let mut instance = compiled.instantiate(1000).unwrap();
    instance.configure(None).unwrap();
    assert_eq!(instance.handle(&batch(&[Rec::default(), Rec::default()])).unwrap(), vec![]);
    assert_eq!(compiled.manifest().id, "null");

    let compiled = sandbox().compile(&shipped("packet-meta")).unwrap();
    let mut instance = compiled.instantiate(1000).unwrap();
    instance.configure(Some(&json!({}))).unwrap();
    let r = |proto: u8, length: u32| Rec { proto, length, ..Rec::default() };
    let flow = Rec { kind: 2, length: 7, body: br#"{"event":"start"}"#.to_vec(), ..Rec::default() };
    let records = [r(6, 100), r(6, 60), r(17, 80), r(1, 70), r(58, 90), r(47, 50), flow];
    let seen = instance.handle(&batch(&records)).unwrap();
    let fields = json!({"records": 7, "bytes": 457, "tcp": 2, "udp": 1, "icmp": 2, "other": 2});
    assert_eq!(
        serde_json::to_value(&seen).unwrap(),
        json!([{"kind": "batch", "severity": "info", "fields": fields}])
    );
    // Not a batch at all: the module says so, and the host shows it as the handler's failure.
    let bad = instance.handle(b"not a batch, but long enough to be read").unwrap_err();
    assert_eq!((bad.kind, bad.detail.as_str()), (FaultKind::Trap, "not a batch"));
}

#[test]
fn fuel_stops_an_endless_loop() {
    let spent = said("(loop br 0)", b"[]");
    assert_eq!(spent.kind, FaultKind::Fuel);
}

#[test]
fn the_epoch_stops_an_endless_loop_that_still_has_fuel() {
    let package =
        wat(&module("(loop br 0)", b"[]"), |m| m["budget"]["fuel"] = json!(20_000_000_000u64));
    let compiled = sandbox().compile(&package).unwrap();
    let mut instance = compiled.instantiate(2).unwrap();
    instance.configure(None).unwrap();
    let done = AtomicBool::new(false);
    let fault = std::thread::scope(|scope| {
        scope.spawn(|| {
            while !done.load(Ordering::Relaxed) {
                std::thread::sleep(std::time::Duration::from_millis(5));
                sandbox().tick();
            }
        });
        let fault = instance.handle(&one()).unwrap_err();
        done.store(true, Ordering::Relaxed);
        fault
    });
    assert_eq!(fault.kind, FaultKind::Time);
}

#[test]
fn memory_beyond_the_budget_is_refused() {
    let grow = "i32.const 100 memory.grow i32.const -1 i32.eq (if (then unreachable))";
    assert_eq!(said(grow, b"[]").kind, FaultKind::Memory);
    // Asking for it at the start is refused as well: such a module never runs.
    let text = module("", b"[]")
        .replace("(memory (export \"memory\") 1)", "(memory (export \"memory\") 65)");
    let big = sandbox().compile(&wat(&text, |_| {})).err().unwrap();
    assert_eq!(big.kind, FaultKind::Memory);
}

#[test]
fn an_answer_longer_than_output_bytes_is_refused() {
    let long = vec![b' '; 5000];
    let fault = said("", &long);
    assert_eq!(
        (fault.kind, fault.detail.as_str()),
        (FaultKind::OutputSize, "5000 bytes, output-bytes is 4096")
    );
}

#[test]
fn a_lying_pointer_or_length_is_refused() {
    let text = module("", b"[]")
        .replace(&format!("i64.const {}", (2048u64 << 32) | 2), "i64.const 0x7fff00000000000a");
    let lie = fault(&wat(&text, |_| {}));
    assert_eq!(
        (lie.kind, lie.detail.as_str()),
        (FaultKind::Abi, "the answer lies outside its memory")
    );
    let text = module("", b"[]").replace(
        "(param i32) (result i32) i32.const 1024",
        "(param i32) (result i32) i32.const 65530",
    );
    let fault = fault(&wat(&text, |_| {}));
    assert_eq!(
        (fault.kind, fault.detail.as_str()),
        (FaultKind::Abi, "alloc gave room outside its memory")
    );
}

#[test]
fn a_module_that_does_not_keep_abi_1_is_refused() {
    let refused = |text: String| sandbox().compile(&wat(&text, |_| {})).err().unwrap();
    let import = module("", b"[]").replace("(module", "(module (import \"env\" \"clock\" (func)) ");
    let fault = refused(import);
    assert_eq!(fault.kind, FaultKind::Abi);
    assert!(fault.detail.contains("env.clock"), "{}", fault.detail);
    let two = refused(
        module("", b"[]").replace("(result i32) i32.const 1)", "(result i32) i32.const 2)"),
    );
    assert_eq!(two.detail, "abi() answers 2, not 1");
    let missing = refused(module("", b"[]").replace("(export \"handle\")", ""));
    assert_eq!(missing.detail, "handle is not exported as ABI 1 says");
    let narrow = refused(module("", b"[]").replace(
        "(func (export \"configure\") (param i32 i32) (result i64) i64.const 0)",
        "(func (export \"configure\") (param i32 i32) (result i32) i32.const 0)",
    ));
    assert_eq!(narrow.detail, "configure is not exported as ABI 1 says");
    let global = refused(
        module("", b"[]")
            .replace("(func (export \"abi\")", "(global (export \"abi\") i32 (i32.const 1)) (func"),
    );
    assert_eq!(global.detail, "abi is not exported as ABI 1 says");
    let hidden = refused(module("", b"[]").replace("(memory (export \"memory\") 1)", "(memory 1)"));
    assert_eq!(hidden.detail, "memory is not exported");
    // Not WebAssembly, and too large to be compiled at all.
    let mut m = common::manifest("wasm", b"not wasm");
    let garbage = extend::Package::from_files(common::files(&m, b"not wasm")).unwrap();
    assert_eq!(sandbox().compile(&garbage).err().unwrap().kind, FaultKind::Abi);
    let huge = vec![0u8; extend::limits::MODULE_BYTES + 1];
    m["sha256"] = json!(extend::sha256(&huge));
    let huge = extend::Package::from_files(common::files(&m, &huge)).unwrap();
    assert_eq!(
        sandbox().compile(&huge).err().unwrap().detail,
        "a module has at most 4194304 bytes"
    );
}

#[test]
fn every_answer_is_checked_before_any_observation_is_given() {
    let kind = |answer: &str| said("", answer.as_bytes());
    assert_eq!(kind("not json").kind, FaultKind::NotJson);
    assert_eq!(said("", &[0xff, 0xfe]).kind, FaultKind::NotJson);
    assert_eq!(kind(r#"{"a": 1}"#).detail, "the answer is not an array");
    assert_eq!(
        kind(r#"{"error": "it broke"}"#),
        Fault { kind: FaultKind::Trap, detail: "it broke".into() }
    );
    let bad_kind =
        kind(r#"[{"kind": "x", "severity": "info"}, {"kind": "Not An Id", "severity": "info"}]"#);
    assert_eq!(
        (bad_kind.kind, bad_kind.detail.as_str()),
        (FaultKind::Schema, "observation 1: kind \"Not An Id\" is not an id")
    );
    assert_eq!(
        kind(r#"[{"kind": "x", "severity": "info", "record": 1}]"#).detail,
        "observation 0: the batch has 1 records"
    );
    assert!(
        kind(r#"[{"kind": "x", "severity": "loud"}]"#)
            .detail
            .starts_with("observation 0: unknown variant")
    );
    assert!(
        kind(r#"[{"kind": "x", "severity": "info", "extra": 1}]"#).detail.contains("unknown field")
    );
    let strict =
        wat(&module("", br#"[{"kind": "x", "severity": "info", "fields": {"n": "text"}}]"#), |m| {
            m["output"] = json!({"type": "object", "properties": {"n": {"type": "integer"}}});
        });
    let fault = fault(&strict);
    assert_eq!(fault.kind, FaultKind::Schema);
    assert!(fault.detail.starts_with("observation 0: fields: "), "{}", fault.detail);
    let good = r#"[{"kind": "seen", "severity": "alert", "record": 0, "fields": {"n": 1}}, {"kind": "batch", "severity": "warning"}]"#;
    let compiled = sandbox().compile(&wat(&module("", good.as_bytes()), |_| {})).unwrap();
    let mut instance = compiled.instantiate(10).unwrap();
    instance.configure(None).unwrap();
    let seen = instance.handle(&one()).unwrap();
    let n = serde_json::Map::from_iter([("n".to_string(), json!(1))]);
    let first =
        Observation { kind: "seen".into(), severity: Severity::Alert, record: Some(0), fields: n };
    let second = Observation {
        kind: "batch".into(),
        severity: Severity::Warning,
        record: None,
        fields: Default::default(),
    };
    assert_eq!(seen, vec![first, second]);
}

#[test]
fn a_fault_spoils_the_instance_and_a_new_one_starts_clean() {
    let trap = said("unreachable", b"[]");
    assert_eq!(trap.kind, FaultKind::Trap);
    assert!(trap.detail.contains("unreachable"), "{}", trap.detail);
    let package =
        wat(&module("local.get 1 i32.const 200 i32.gt_u (if (then unreachable))", b"[]"), |_| {});
    let compiled = sandbox().compile(&package).unwrap();
    let mut instance = compiled.instantiate(10).unwrap();
    instance.configure(None).unwrap();
    let small = one();
    let large = batch(&[Rec::default(), Rec::default()]);
    assert_eq!(instance.handle(&small).unwrap(), vec![]);
    let first = instance.handle(&large).unwrap_err();
    assert_eq!(instance.handle(&small).unwrap_err(), first);
    assert_eq!(instance.configure(None).unwrap_err(), first);
    let mut fresh = compiled.instantiate(10).unwrap();
    fresh.configure(None).unwrap();
    assert_eq!(fresh.handle(&small).unwrap(), vec![]);
}

#[test]
fn settings_and_batches_are_checked_by_the_host() {
    let package = wat(&module("", b"[]"), |m| m["config"]["additionalProperties"] = json!(false));
    let compiled = sandbox().compile(&package).unwrap();
    let mut instance = compiled.instantiate(10).unwrap();
    assert_eq!(instance.handle(&one()).unwrap_err().detail, "a batch before configure");
    let mut instance = compiled.instantiate(10).unwrap();
    let wrong = instance.configure(Some(&json!({"most": "many"}))).unwrap_err();
    assert_eq!(wrong.kind, FaultKind::Schema);
    let mut instance = compiled.instantiate(10).unwrap();
    assert_eq!(
        instance.configure(Some(&json!([1]))).unwrap_err().detail,
        "config: settings are an object"
    );
    let mut instance = compiled.instantiate(10).unwrap();
    instance.configure(Some(&json!({"most": 5}))).unwrap();
    let records: Vec<Rec> = (0..600).map(|_| Rec::default()).collect();
    let fault = instance.handle(&batch(&records)).unwrap_err();
    assert_eq!(fault.detail, "a batch of 67224 bytes, the budget is 65536");
    // A module whose configure answers text refuses its settings.
    let text = module("", b"[]").replace(
        "(result i64) i64.const 0)",
        &format!("(result i64) i64.const {})", (2048u64 << 32) | 2),
    );
    let compiled = sandbox().compile(&wat(&text, |_| {})).unwrap();
    let fault = compiled.instantiate(10).unwrap().configure(None).unwrap_err();
    assert_eq!(fault, Fault { kind: FaultKind::Trap, detail: "configure: []".into() });
}

#[test]
fn faults_and_observations_have_names() {
    let fault = Fault { kind: FaultKind::OutputSize, detail: "x".into() };
    assert_eq!(
        serde_json::to_value(&fault).unwrap(),
        json!({"kind": "output-size", "detail": "x"})
    );
    let back: Fault = serde_json::from_value(json!({"kind": "not-json", "detail": ""})).unwrap();
    assert_eq!(back.kind, FaultKind::NotJson);
    let made = Sandbox::default();
    made.tick();
    let compiled = made.compile(&wat(&module("", b"[]"), |_| {})).unwrap();
    assert!(compiled.clone().instantiate(1).is_ok());
}

/// The Rhai guest: what a script sees, what it keeps, and what stops it.
mod rhai_guest {
    use super::*;

    fn run(script: &str, state: &str, batches: &[Vec<u8>]) -> Vec<Result<Value, Fault>> {
        let package = rhai(script, |m| {
            m["state"] = json!(state);
            if state == "flow" {
                m["input"] = json!("flow");
            }
            m["budget"]["fuel"] = json!(500_000_000);
        });
        let compiled = sandbox().compile(&package).unwrap();
        let mut instance = compiled.instantiate(10_000).unwrap();
        instance.configure(Some(&json!({"most": 2}))).unwrap();
        let mut out = Vec::new();
        for b in batches {
            out.push(instance.handle(b).map(|seen| serde_json::to_value(seen).unwrap()));
        }
        out
    }

    const COUNT: &str = r#"
        fn handle(records) {
            state.batches = (state.batches ?? 0) + 1;
            if records.len() > 1 { throw "two records are too many"; }
            [#{ kind: "count", fields: #{ batches: state.batches, most: config.most } }]
        }"#;

    fn count(n: i64) -> Result<Value, Fault> {
        Ok(json!([{"kind": "count", "severity": "info", "fields": {"batches": n, "most": 2}}]))
    }

    #[test]
    fn a_record_is_a_map_of_every_field() {
        let script = r#"
            fn handle(records) {
                let r = records[0];
                let p = records[1];
                [#{ kind: "record", record: 0, fields: #{
                    index: r.index, kind: r.kind, number: r.number, time: r.time, captured: r.captured,
                    length: r.length, link: r.link, ethertype: r.ethertype, vlan: r.vlan,
                    version: r.version, proto: r.proto, ttl: r.ttl, flags: r.flags, sport: r.sport,
                    dport: r.dport, src: r.src, dst: r.dst, flow: r.flow,
                    payload_length: r.payload_length, seq: r.seq, ack: r.ack, problems: r.problems,
                    cut: r.cut, reverse: r.reverse, incomplete: r.incomplete, uncertain: r.uncertain,
                    data: r.data, payload: p.payload.len(), six: p.src, none: records[2].src,
                    other: records[2].kind
                } }]
            }"#;
        let mut six = [0u8; 16];
        six[..4].copy_from_slice(&[0x20, 0x01, 0x0d, 0xb8]);
        six[15] = 1;
        let flow = Rec {
            kind: 2,
            flags: 0b1011,
            number: 9,
            time: 77,
            captured: 1500,
            length: 1514,
            tcp: 0x12,
            sport: 443,
            dport: 50000,
            src: v4([192, 0, 2, 1]),
            dst: v4([198, 51, 100, 2]),
            payload: 1200,
            body: br#"{"event": "end", "packets": [12, 9]}"#.to_vec(),
            ..Rec::default()
        };
        let packet = Rec { version: 6, src: six, body: vec![1, 2, 3], ..Rec::default() };
        let odd = Rec { kind: 9, version: 0, body: b"{}".to_vec(), ..Rec::default() };
        let seen = run(script, "none", &[batch(&[flow, packet, odd])]).remove(0).unwrap();
        let expected = json!({
            "index": 0, "kind": "flow", "number": 9, "time": 77, "captured": 1500, "length": 1514,
            "link": 1, "ethertype": 2048, "vlan": -1, "version": 4, "proto": 6, "ttl": 64,
            "flags": "SA", "sport": 443, "dport": 50000, "src": "192.0.2.1", "dst": "198.51.100.2",
            "flow": 0, "payload_length": 1200, "seq": 0, "ack": 0, "problems": 0, "cut": true,
            "reverse": true, "incomplete": false, "uncertain": true,
            "data": {"event": "end", "packets": [12, 9]}, "payload": 3, "six": "2001:db8::1",
            "none": "", "other": "",
        });
        assert_eq!(seen[0]["fields"], expected);
    }

    #[test]
    fn state_lives_as_the_manifest_says_and_dies_with_a_fault() {
        let one = super::one();
        let two = batch(&[Rec::default(), Rec::default()]);
        let kept = run(COUNT, "capture", &[one.clone(), one.clone(), two.clone(), one.clone()]);
        assert_eq!(kept[..2], [count(1), count(2)]);
        let fault = kept[2].clone().unwrap_err();
        assert_eq!(fault.kind, FaultKind::Trap);
        assert!(fault.detail.contains("two records are too many"), "{}", fault.detail);
        assert_eq!(kept[3], Err(fault));
        // A new instance starts with an empty state.
        assert_eq!(run(COUNT, "flow", std::slice::from_ref(&one)), [count(1)]);
        // With state none every batch starts anew.
        assert_eq!(
            run(COUNT, "none", &[one.clone(), one.clone(), one]),
            [count(1), count(1), count(1)]
        );
    }

    #[test]
    fn a_script_that_does_not_compile_or_has_no_handle_is_refused_at_configure() {
        for (script, says) in [
            ("fn handle(records) { [", "configure: "),
            ("fn other(x) { x }", "no fn handle(records)"),
            (r#"fn handle(r) { eval("1") }"#, "'eval' is disabled"),
        ] {
            let compiled = sandbox().compile(&rhai(script, |_| {})).unwrap();
            let fault = compiled.instantiate(10_000).unwrap().configure(None).unwrap_err();
            assert_eq!(fault.kind, FaultKind::Trap);
            assert!(fault.detail.contains(says), "{}", fault.detail);
        }
        let mut m = common::manifest("rhai", &[0xff]);
        m["sha256"] = json!(extend::sha256(&[0xff]));
        let package = extend::Package::from_files(common::files(&m, &[0xff])).unwrap();
        assert_eq!(sandbox().compile(&package).err().unwrap().detail, "the script is not UTF-8");
    }

    #[test]
    fn limits_stop_a_script() {
        let fault = |script: &str| run(script, "none", &[super::one()]).remove(0).unwrap_err();
        assert_eq!(fault("fn handle(records) { loop {} }").kind, FaultKind::Fuel);
        let long = fault(r#"fn handle(records) { let s = "x"; loop { s += s; } }"#);
        assert!(long.detail.contains("Length of string"), "{}", long.detail);
        let many = fault("fn handle(records) { let a = [1]; loop { a += a; } }");
        assert!(many.detail.contains("Size of array"), "{}", many.detail);
        let deep = fault("fn down(n) { down(n + 1) } fn handle(records) { down(0) }");
        assert!(deep.detail.contains("Stack overflow"), "{}", deep.detail);
        let not_array = fault("fn handle(records) { 42 }");
        assert!(not_array.detail.contains("not an array"), "{}", not_array.detail);
        let not_map = fault("fn handle(records) { [1] }");
        assert!(not_map.detail.contains("is a map"), "{}", not_map.detail);
        let bad = batch(&[Rec { kind: 3, body: b"{not json".to_vec(), ..Rec::default() }]);
        let fault = run("fn handle(records) { [] }", "none", &[bad]).remove(0).unwrap_err();
        assert!(fault.detail.starts_with("record 0: "), "{}", fault.detail);
    }

    #[test]
    fn a_batch_the_guest_can_not_read_is_refused_by_it() {
        let short = |b: &[u8]| {
            run("fn handle(records) { [] }", "none", &[b.to_vec()]).remove(0).unwrap_err().detail
        };
        assert_eq!(short(b"MPB1"), "not a batch");
        let mut cut = batch(&[Rec::default()]);
        cut.truncate(100);
        assert_eq!(short(&cut), "record 0 has a bad length");
        let mut long_body = batch(&[Rec::default()]);
        long_body[24 + 104] = 200;
        assert_eq!(short(&long_body), "record 0 has a body longer than itself");
        let mut extra = batch(&[Rec::default()]);
        extra.extend_from_slice(&[0; 8]);
        assert_eq!(short(&extra), "bytes after the last record");
    }
}
