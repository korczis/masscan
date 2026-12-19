//! What the tests share: batches as docs/surfaces/handlers.md lays them out, a small reader of the
//! fixtures' pcaps (Ethernet, IPv4 and IPv6, TCP, UDP, ICMP, and DNS over UDP) that stands in for the
//! crate `packet` here, the shipped packages, and one sandbox per test binary.

#![allow(dead_code)]

use extend::{Manifest, Package, Sandbox, manifest::Input};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::net::Ipv4Addr;
use std::path::PathBuf;
use std::sync::OnceLock;

/// One record of a batch.
#[derive(Debug, Clone)]
pub struct Rec {
    pub kind: u16,
    pub flags: u16,
    pub number: u64,
    pub time: u64,
    pub captured: u32,
    pub length: u32,
    pub ethertype: u16,
    pub version: u8,
    pub proto: u8,
    pub ttl: u8,
    pub tcp: u8,
    pub sport: u16,
    pub dport: u16,
    pub src: [u8; 16],
    pub dst: [u8; 16],
    pub payload: u32,
    pub body: Vec<u8>,
}

impl Default for Rec {
    fn default() -> Self {
        Self {
            kind: 1,
            flags: 0,
            number: 1,
            time: 0,
            captured: 60,
            length: 60,
            ethertype: 0x0800,
            version: 4,
            proto: 6,
            ttl: 64,
            tcp: 0,
            sport: 1,
            dport: 2,
            src: [0; 16],
            dst: [0; 16],
            payload: 0,
            body: Vec::new(),
        }
    }
}

pub fn v4(address: [u8; 4]) -> [u8; 16] {
    let mut out = [0; 16];
    out[..4].copy_from_slice(&address);
    out
}

/// A batch of generation 1 in the layout of ABI 1.
pub fn batch(records: &[Rec]) -> Vec<u8> {
    let mut out = b"MPB1".to_vec();
    out.extend_from_slice(&(records.len() as u32).to_le_bytes());
    out.extend_from_slice(&1u64.to_le_bytes());
    out.extend_from_slice(&0u64.to_le_bytes());
    for r in records {
        let size = (112 + r.body.len()).div_ceil(8) * 8;
        let mut head = Vec::with_capacity(size);
        head.extend_from_slice(&(size as u32).to_le_bytes());
        head.extend_from_slice(&r.kind.to_le_bytes());
        head.extend_from_slice(&r.flags.to_le_bytes());
        head.extend_from_slice(&r.number.to_le_bytes());
        head.extend_from_slice(&r.time.to_le_bytes());
        head.extend_from_slice(&r.captured.to_le_bytes());
        head.extend_from_slice(&r.length.to_le_bytes());
        head.extend_from_slice(&1u16.to_le_bytes());
        head.extend_from_slice(&r.ethertype.to_le_bytes());
        head.extend_from_slice(&[0xff; 4]);
        head.extend_from_slice(&[r.version, r.proto, r.ttl, r.tcp]);
        head.extend_from_slice(&r.sport.to_le_bytes());
        head.extend_from_slice(&r.dport.to_le_bytes());
        head.extend_from_slice(&r.src);
        head.extend_from_slice(&r.dst);
        head.extend_from_slice(&0u64.to_le_bytes());
        head.extend_from_slice(&r.payload.to_le_bytes());
        head.extend_from_slice(&[0; 12]);
        head.extend_from_slice(&(r.body.len() as u32).to_le_bytes());
        head.extend_from_slice(&[0; 4]);
        head.extend_from_slice(&r.body);
        head.resize(size, 0);
        out.extend_from_slice(&head);
    }
    out
}

fn be(bytes: &[u8], at: usize, size: usize) -> u64 {
    bytes[at..at + size].iter().fold(0, |n, b| n << 8 | u64::from(*b))
}

fn le(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(bytes[at..at + 4].try_into().unwrap())
}

/// Time in nanoseconds, length on the wire, and the bytes captured.
type Frame<'a> = (u64, u32, &'a [u8]);

/// The frames of a little-endian pcap of Ethernet.
fn frames(pcap: &[u8]) -> Result<Vec<Frame<'_>>, String> {
    if pcap.len() < 24 || le(pcap, 0) != 0xa1b2_c3d4 || le(pcap, 20) != 1 {
        return Err("not a pcap of Ethernet".into());
    }
    let (mut at, mut out) = (24, Vec::new());
    while at < pcap.len() {
        let captured = le(pcap, at + 8) as usize;
        let time = u64::from(le(pcap, at)) * 1_000_000_000 + u64::from(le(pcap, at + 4)) * 1_000;
        out.push((time, le(pcap, at + 12), &pcap[at + 16..at + 16 + captured]));
        at += 16 + captured;
    }
    Ok(out)
}

/// A packet record of a frame, and the frame's transport payload.
fn decode(number: u64, time: u64, length: u32, frame: &[u8]) -> (Rec, &[u8]) {
    let ethertype = be(frame, 12, 2) as u16;
    let ip = &frame[14..];
    let mut r =
        Rec { number, time, length, captured: frame.len() as u32, ethertype, ..Rec::default() };
    let l4 = if ethertype == 0x86dd {
        (r.version, r.proto, r.ttl) = (6, ip[6], ip[7]);
        r.src.copy_from_slice(&ip[8..24]);
        r.dst.copy_from_slice(&ip[24..40]);
        &ip[40..]
    } else {
        (r.version, r.proto, r.ttl) = (4, ip[9], ip[8]);
        r.src = v4(ip[12..16].try_into().unwrap());
        r.dst = v4(ip[16..20].try_into().unwrap());
        &ip[usize::from(ip[0] & 0xf) * 4..]
    };
    let payload = match r.proto {
        6 => {
            (r.sport, r.dport, r.tcp) = (be(l4, 0, 2) as u16, be(l4, 2, 2) as u16, l4[13]);
            &l4[usize::from(l4[12] >> 4) * 4..]
        }
        17 => {
            (r.sport, r.dport) = (be(l4, 0, 2) as u16, be(l4, 2, 2) as u16);
            &l4[8..]
        }
        _ => &l4[8..],
    };
    r.payload = payload.len() as u32;
    (r, payload)
}

/// A name at `at`, following pointers, and where the name ends where it was written.
fn name(message: &[u8], mut at: usize) -> (String, usize) {
    let (mut labels, mut end) = (Vec::new(), None);
    loop {
        let size = usize::from(message[at]);
        if size & 0xc0 == 0xc0 {
            end = end.or(Some(at + 2));
            at = (size & 0x3f) << 8 | usize::from(message[at + 1]);
            continue;
        }
        if size == 0 {
            return (labels.join("."), end.unwrap_or(at + 1));
        }
        labels.push(String::from_utf8_lossy(&message[at + 1..at + 1 + size]).into_owned());
        at += 1 + size;
    }
}

/// The two types the fixtures ask for.
fn kind(code: u64) -> &'static str {
    if code == 28 { "AAAA" } else { "A" }
}

/// The body of a DNS record, in the form the brief gives.
fn dns(message: &[u8]) -> Value {
    let flags = be(message, 2, 2);
    let codes = ["NOERROR", "FORMERR", "SERVFAIL", "NXDOMAIN", "NOTIMP", "REFUSED"];
    let mut at = 12;
    let mut questions = Vec::new();
    for _ in 0..be(message, 4, 2) {
        let (asked, end) = name(message, at);
        questions.push(json!({"name": asked, "type": kind(be(message, end, 2)), "class": "IN"}));
        at = end + 4;
    }
    let mut answers = Vec::new();
    for _ in 0..be(message, 6, 2) {
        let (owner, end) = name(message, at);
        let size = be(message, end + 8, 2) as usize;
        let data = Ipv4Addr::from(<[u8; 4]>::try_from(&message[end + 10..end + 14]).unwrap());
        answers.push(json!({
            "name": owner, "type": kind(be(message, end, 2)), "class": "IN",
            "ttl": be(message, end + 4, 4), "data": data.to_string(),
        }));
        at = end + 10 + size;
    }
    json!({
        "id": be(message, 0, 2), "answer": flags & 0x8000 != 0, "opcode": (flags >> 11) & 0xf,
        "code": codes[(flags & 0xf) as usize], "truncated": flags & 0x200 != 0,
        "questions": questions, "answers": answers,
    })
}

/// What the crate `packet` will do for a trial, for the fixtures of the shipped packages: packets, or
/// DNS messages over UDP port 53, in batches of `batch-records`.
pub fn batches(manifest: &Manifest, pcap: &[u8]) -> Result<Vec<Vec<u8>>, String> {
    if !matches!(manifest.input, Input::Packet | Input::Dns) {
        return Err(format!(
            "this batcher makes packets and DNS messages, not {:?}",
            manifest.input
        ));
    }
    let mut records = Vec::new();
    for (i, (time, length, frame)) in frames(pcap)?.into_iter().enumerate() {
        let (mut r, payload) = decode(i as u64 + 1, time, length, frame);
        let dns_port = r.proto == 17 && (r.sport == 53 || r.dport == 53);
        if manifest.input == Input::Dns && dns_port {
            (r.kind, r.body) = (3, dns(payload).to_string().into_bytes());
        }
        if manifest.input != Input::Dns || dns_port {
            records.push(r);
        }
    }
    let most = manifest.budget.batch_records as usize;
    Ok(records.chunks(most).map(batch).collect())
}

pub fn handlers() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../handlers")
}

/// Every package under handlers/, by its folder's name, in name order.
pub fn shipped_ids() -> Vec<String> {
    let mut ids: Vec<String> = std::fs::read_dir(handlers())
        .unwrap()
        .filter_map(|e| e.ok())
        .filter(|e| e.path().join("manifest.yaml").is_file())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    ids.sort();
    ids
}

pub fn shipped(id: &str) -> Package {
    Package::from_dir(&handlers().join(id)).unwrap()
}

/// One sandbox for the whole test binary, so the Rhai guest is compiled once.
pub fn sandbox() -> &'static Sandbox {
    static SANDBOX: OnceLock<Sandbox> = OnceLock::new();
    SANDBOX.get_or_init(Sandbox::new)
}

/// A pcap with no packet.
pub fn empty_pcap() -> Vec<u8> {
    let mut out = 0xa1b2_c3d4u32.to_le_bytes().to_vec();
    out.extend_from_slice(&[2, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 0, 0, 1, 0, 0, 0]);
    out
}

/// A manifest as JSON, for a package of `runtime` whose code is `code`; tests change what they test.
pub fn manifest(runtime: &str, code: &[u8]) -> Value {
    let entry = format!("handler.{runtime}");
    json!({
        "schema": "masscan.extension/v1", "kind": "packet-handler", "id": "probe",
        "version": "0.1.0", "title": "A probe of the tests", "description": "It is made by a test.",
        "runtime": runtime, "abi": 1, "entry": entry, "sha256": extend::sha256(code),
        "input": "packet", "links": ["ethernet"], "prefilter": "", "state": "capture", "rights": [],
        "config": {"type": "object", "properties": {"most": {"type": "integer", "default": 3}}},
        "output": {"type": "object"},
        "budget": {"fuel": 50_000_000, "memory-pages": 64, "batch-records": 64, "batch-bytes": 65536,
                   "output-bytes": 4096, "queue-batches": 4},
        "fixtures": [{"pcap": "empty.pcap", "expect": "empty.json"}],
        "bench": "empty.pcap", "proofs": [],
    })
}

/// The files of a package with this manifest and code.
pub fn files(manifest: &Value, code: &[u8]) -> BTreeMap<String, Vec<u8>> {
    let entry = manifest["entry"].as_str().unwrap().to_string();
    BTreeMap::from([
        ("manifest.yaml".into(), serde_yaml_ng::to_string(manifest).unwrap().into_bytes()),
        (entry, code.to_vec()),
        ("empty.pcap".into(), empty_pcap()),
        ("empty.json".into(), b"[]".to_vec()),
    ])
}

/// A package of WebAssembly text, with `edit` applied to its manifest.
pub fn wat(text: &str, edit: impl FnOnce(&mut Value)) -> Package {
    let code = wat::parse_str(text).unwrap();
    let mut m = manifest("wasm", &code);
    edit(&mut m);
    Package::from_files(files(&m, &code)).unwrap()
}

/// A package of a Rhai script, with `edit` applied to its manifest.
pub fn rhai(script: &str, edit: impl FnOnce(&mut Value)) -> Package {
    let mut m = manifest("rhai", script.as_bytes());
    edit(&mut m);
    Package::from_files(files(&m, script.as_bytes())).unwrap()
}

/// A WAT module of ABI 1 whose `handle` runs `body` and then answers `answer`, kept at 2048.
pub fn module(body: &str, answer: &[u8]) -> String {
    let text: String = answer.iter().map(|b| format!("\\{b:02x}")).collect();
    let said = (2048u64 << 32) | answer.len() as u64;
    format!(
        r#"(module
  (memory (export "memory") 1)
  (data (i32.const 2048) "{text}")
  (func (export "abi") (result i32) i32.const 1)
  (func (export "alloc") (param i32) (result i32) i32.const 1024)
  (func (export "configure") (param i32 i32) (result i64) i64.const 0)
  (func (export "handle") (param i32 i32) (result i64) {body} i64.const {said}))"#
    )
}
