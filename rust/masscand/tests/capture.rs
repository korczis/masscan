//! The packet runtime through the engine: a replay from upload to the stream, a handler replaced
//! while the capture runs, faults that do not stop it, retention, and every extension operation.
//! Every capture is a pcap of documentation addresses; nothing is sniffed and nothing is sent.

mod common;

use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use common::{Dir, engine, policy, real, root};
use masscand::engine::Engine;
use masscand::extensions::{Admission, ExtensionKind, Registry};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Duration;

fn handlers() -> std::path::PathBuf {
    root().join("handlers")
}

fn file(path: &str) -> Vec<u8> {
    std::fs::read(handlers().join(path)).unwrap()
}

/// An engine whose operator installed the shipped handlers.
async fn runtime(change: impl FnOnce(&mut masscand::policy::Policy)) -> (Dir, Arc<Engine>) {
    let dir = Dir::new();
    let mut p = policy(&[]);
    p.handlers = Some(handlers());
    change(&mut p);
    let e = engine(&dir, real(), p).await;
    (dir, e)
}

async fn call(e: &Arc<Engine>, op: &str, input: Value) -> Value {
    e.call(op, input, "test", None).await.unwrap_or_else(|f| panic!("{op}: {f:?}"))
}

async fn refused(e: &Arc<Engine>, op: &str, input: Value) -> masscand::fault::Fault {
    e.call(op, input, "test", None).await.expect_err(op)
}

/// Waits for a session to end, 20 s at most.
async fn ended(e: &Arc<Engine>, session: &str) -> Value {
    // Bounded, and generous: a loaded CI host runs the slow handlers of these tests at a crawl.
    for _ in 0..2400 {
        let view = call(e, "capture.status", json!({"session": session})).await;
        if view["state"] == "ended" {
            return view;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    panic!("{session} did not end");
}

/// Every event of a session's journal, read in pages of `limit`.
async fn events(e: &Arc<Engine>, session: &str, limit: u64) -> Vec<Value> {
    let (mut cursor, mut all) = (1, Vec::new());
    loop {
        let page = call(
            e,
            "stream.read",
            json!({"session": session, "cursor": cursor, "limit": limit, "max-bytes": 1 << 20}),
        )
        .await;
        assert_eq!(page["gap"], 0);
        all.extend(page["events"].as_array().unwrap().iter().cloned());
        cursor = page["cursor"].as_u64().unwrap();
        if page["more"] == false {
            return all;
        }
    }
}

/// What the handlers said, without the session's own events, as the fixtures write it.
fn said(events: &[Value]) -> Vec<Value> {
    events
        .iter()
        .filter(|e| !e["kind"].as_str().unwrap().starts_with("masscan."))
        .map(|e| {
            let mut said = json!({"kind": e["kind"], "severity": e["severity"], "record": e["record"], "fields": e["fields"]});
            if e["record"].is_null() {
                said.as_object_mut().unwrap().remove("record");
            }
            said
        })
        .collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_replay_goes_from_upload_through_the_handler_to_the_stream() {
    let (_dir, e) = runtime(|_| {}).await;
    let list = call(&e, "extensions.list", json!({})).await;
    let ids: Vec<&str> =
        list["extensions"].as_array().unwrap().iter().map(|x| x["id"].as_str().unwrap()).collect();
    let mut shipped: Vec<String> = std::fs::read_dir(handlers())
        .unwrap()
        .filter_map(|d| d.ok())
        .filter(|d| d.path().join("manifest.yaml").is_file())
        .map(|d| d.file_name().to_string_lossy().into_owned())
        .collect();
    shipped.sort();
    assert_eq!(
        ids, shipped,
        "every package of the operator's folder passed its fixtures and was installed"
    );
    assert!(ids.contains(&"http-observer"));
    assert!(list["extensions"].as_array().unwrap().iter().all(|x| x["active"] == 1));
    let input =
        json!({"filter": "udp port 53", "rules": [{"name": "names", "handler": "dns-observer"}]});
    let plan = call(&e, "capture.plan", input.clone()).await;
    let stages: Vec<&str> = plan["plan"]["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n["name"].as_str().unwrap())
        .collect();
    assert!(
        stages.contains(&"dns") && !stages.contains(&"streams"),
        "a DNS handler pays for no reassembly: {stages:?}"
    );
    assert_eq!(plan["rules"][0]["revision"], 1);
    let mut start = input;
    start["data"] = json!(BASE64.encode(file("dns-observer/lookups.pcap")));
    let started = call(&e, "capture.start", start).await;
    let session = started["session"].as_str().unwrap().to_owned();
    assert_eq!(
        (&started["stream"]["cursor"], &started["rules"][0]["generation"]),
        (&json!(1), &json!(1))
    );
    let view = ended(&e, &session).await;
    assert_eq!(view["reason"], "the capture ended");
    let all = events(&e, &session, 3).await;
    let expected: Value = serde_json::from_slice(&file("dns-observer/lookups.json")).unwrap();
    assert_eq!(
        Value::Array(said(&all)),
        expected,
        "what the fixture expects, independently of this server"
    );
    assert!(all.iter().filter(|x| !x["kind"].as_str().unwrap().starts_with("masscan.")).all(|x| x
        ["generation"]
        == 1
        && x["rule"] == "names"
        && x["untrusted"] == true));
    let seqs: Vec<u64> = all.iter().map(|x| x["seq"].as_u64().unwrap()).collect();
    assert_eq!(seqs, (1..=all.len() as u64).collect::<Vec<_>>(), "no event is lost or repeated");
    assert_eq!(
        (&all[0]["kind"], &all.last().unwrap()["fields"]["state"]),
        (&json!("masscan.session"), &json!("ended"))
    );
    let counters = &view["counters"];
    assert_eq!(counters["frames"], counters["matched"], "every frame was DNS");
    // A recording cannot know what a kernel or an interface dropped: that is said as null, never 0.
    assert_eq!(
        view["loss"],
        json!({"received": null, "kernel": null, "interface": null}),
        "{view}"
    );
    assert_eq!(call(&e, "capture.list", json!({})).await["captures"].as_array().unwrap().len(), 1);
    // A cursor past the end is refused; one at the end answers nothing at once.
    let end = view["stream"]["next"].as_u64().unwrap();
    let page = call(
        &e,
        "stream.read",
        json!({"session": session, "cursor": end, "limit": 10, "max-bytes": 1000}),
    )
    .await;
    assert_eq!((page["events"].as_array().unwrap().len(), &page["running"]), (0, &json!(false)));
    let fault = refused(
        &e,
        "stream.read",
        json!({"session": session, "cursor": end + 1, "limit": 10, "max-bytes": 1000}),
    )
    .await;
    assert!(fault.message.contains("past the stream's end"), "{fault:?}");
    // Following an ended session answers where it stopped, and streams what it read.
    let (send, mut receive) = tokio::sync::mpsc::channel(64);
    let followed = e
        .call(
            "stream.follow",
            json!({"session": session, "cursor": 1, "seconds": 2}),
            "test",
            Some(send),
        )
        .await
        .unwrap();
    assert_eq!(
        (&followed["events"], &followed["cursor"], &followed["running"]),
        (&json!(all.len()), &json!(end), &json!(false))
    );
    let mut streamed = 0;
    while receive.try_recv().is_ok() {
        streamed += 1;
    }
    assert_eq!(streamed, all.len());
}

#[tokio::test(flavor = "multi_thread")]
async fn http_messages_come_out_of_the_shared_reassembly_whole_or_marked_incomplete() {
    let (_dir, e) = runtime(|_| {}).await;
    let input = json!({"filter": "tcp port 80", "rules": [{"name": "web", "handler": "http-observer"}, {"name": "count", "handler": "null"}]});
    let plan = call(&e, "capture.plan", input.clone()).await;
    let stages: Vec<&str> = plan["plan"]["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n["name"].as_str().unwrap())
        .collect();
    assert!(["flows", "streams", "http"].iter().all(|s| stages.contains(s)), "{stages:?}");
    assert!(!stages.contains(&"dns"), "nothing asks for DNS: {stages:?}");
    let mut start = input;
    start["data"] = json!(BASE64.encode(file("http-observer/exchange.pcap")));
    let session = call(&e, "capture.start", start).await["session"].as_str().unwrap().to_owned();
    let view = ended(&e, &session).await;
    assert_eq!(view["counters"]["http_messages"], 4, "{view}");
    let all = events(&e, &session, 2).await;
    let expected: Value = serde_json::from_slice(&file("http-observer/exchange.json")).unwrap();
    // The last answer ends only when its connection does, in a batch of its own: its `record` counts
    // in that batch, while `packet` names the capture's packet whatever the batches were.
    let web: Vec<&Value> = all.iter().filter(|x| x["rule"] == "web").collect();
    let packets: Vec<u64> = web.iter().map(|x| x["packet"].as_u64().unwrap()).collect();
    assert_eq!(packets, [5, 6, 11, 15, 15], "each message's last packet in exchange.pcap");
    let strip = |v: &Value| {
        let mut v = v.clone();
        v.as_object_mut().unwrap().remove("record");
        v
    };
    let got: Vec<Value> = said(&all)
        .iter()
        .filter(|x| x["kind"].as_str().unwrap().starts_with("http-"))
        .map(strip)
        .collect();
    let want: Vec<Value> = expected.as_array().unwrap().iter().map(strip).collect();
    assert_eq!(got, want, "what the fixture writes from the bytes it sent");
    assert!(
        all.iter()
            .filter(|x| x["rule"] == "web")
            .all(|x| x["generation"] == 1 && x["untrusted"] == true)
    );
}

/// A package written here: a Rhai handler that says `word` for every record, slowly.
fn slow(id: &str, word: &str) -> BTreeMap<String, Vec<u8>> {
    let code = format!(
        "fn handle(records) {{ let n = 0; for i in 0..20000 {{ n += i; }} records.map(|r| #{{ kind: \"{word}\", record: r.index, fields: #{{}} }}) }}"
    );
    let manifest = format!(
        "schema: masscan.extension/v1\nkind: packet-handler\nid: {id}\nversion: 1.0.0\ntitle: Says {word} for every packet, slowly\n\
         description: A handler of the tests that takes its time.\nruntime: rhai\nabi: 1\nentry: handler.rhai\nsha256: {}\n\
         input: packet\nlinks: [ethernet]\nprefilter: \"\"\nstate: none\nrights: []\nconfig:\n  type: object\n  additionalProperties: false\n\
         output:\n  type: object\nbudget:\n  fuel: 2000000000\n  memory-pages: 256\n  batch-records: 1\n  batch-bytes: 1048576\n\
         output-bytes: 262144\n  queue-batches: 16\nfixtures:\n  - pcap: none.pcap\n    expect: none.json\nbench: none.pcap\nproofs: [generation]\n",
        extend::sha256(code.as_bytes())
    );
    let mut files = BTreeMap::new();
    files.insert(
        "manifest.yaml".into(),
        manifest.replace("\noutput-bytes", "\n  output-bytes").into_bytes(),
    );
    files.insert("handler.rhai".into(), code.into_bytes());
    files.insert("none.pcap".into(), file("packet-meta/mixed.pcap")[..24].to_vec());
    files.insert("none.json".into(), b"[]".to_vec());
    files
}

fn sent(files: &BTreeMap<String, Vec<u8>>) -> String {
    BASE64.encode(extend::package::pack(files))
}

/// The frames of `mixed.pcap` again and again, as one pcap of `count` packets.
fn many(count: usize) -> Vec<u8> {
    let mixed = file("packet-meta/mixed.pcap");
    let mut records = Vec::new();
    let mut at = 24;
    while at + 16 <= mixed.len() {
        let length = u32::from_le_bytes(mixed[at + 8..at + 12].try_into().unwrap()) as usize;
        records.push(&mixed[at..at + 16 + length]);
        at += 16 + length;
    }
    let mut out = mixed[..24].to_vec();
    for i in 0..count {
        out.extend_from_slice(records[i % records.len()]);
    }
    out
}

#[tokio::test(flavor = "multi_thread")]
async fn a_handler_is_replaced_while_the_capture_runs_at_one_boundary() {
    let (_dir, e) = runtime(|p| p.allow_handlers = true).await;
    for (id, word) in [("slow-one", "one"), ("slow-two", "two")] {
        let installed =
            call(&e, "extensions.install", json!({"package": sent(&slow(id, word))})).await;
        assert_eq!((&installed["id"], &installed["active"]), (&json!(id), &json!(1)));
    }
    let start =
        json!({"data": BASE64.encode(many(3000)), "rules": [{"name": "r", "handler": "slow-one"}]});
    let session = call(&e, "capture.start", start).await["session"].as_str().unwrap().to_owned();
    // Once the first generation spoke, it is replaced; the capture goes on.
    let first = call(
        &e,
        "stream.read",
        json!({"session": session, "cursor": 2, "limit": 1, "max-bytes": 4096, "wait-ms": 10000}),
    )
    .await;
    assert_eq!(first["events"][0]["kind"], "one");
    let stale =
        json!({"session": session, "rule": "r", "handler": "slow-two", "expected-generation": 7});
    let conflict = refused(&e, "bindings.upsert", stale).await;
    assert_eq!(conflict.code.name(), "conflict");
    let bound = call(
        &e,
        "bindings.upsert",
        json!({"session": session, "rule": "r", "handler": "slow-two", "expected-generation": 1}),
    )
    .await;
    assert_eq!((&bound["generation"], &bound["previous"]), (&json!(2), &json!(1)));
    assert_eq!(bound["steps"], json!(["validate", "compile", "instantiate", "warm", "publish"]));
    let running = call(&e, "capture.status", json!({"session": session})).await;
    assert_eq!(running["state"], "running", "replacing a handler does not stop the capture");
    ended(&e, &session).await;
    let all = events(&e, &session, 1000).await;
    let spoken: Vec<(u64, u64)> = all
        .iter()
        .filter(|x| x["kind"] == "one" || x["kind"] == "two")
        .map(|x| (x["generation"].as_u64().unwrap(), x["record"].as_u64().unwrap()))
        .collect();
    assert_eq!(spoken.len(), 3000, "every record was handled once");
    let boundary = spoken.iter().position(|(g, _)| *g == 2).expect("the second generation spoke");
    assert!(
        boundary > 0 && spoken[boundary..].iter().all(|(g, _)| *g == 2),
        "no record of generation 1 after the boundary"
    );
    // The boundary is one handler batch (one record here), not the buffer the record came in: the
    // old generation did not go on through the rest of a buffer of 1024 frames.
    assert!(
        boundary < masscand::capture::BUFFER_FRAMES,
        "generation 1 handled {boundary} records, a whole buffer, after it was replaced"
    );
    let words: Vec<bool> = all
        .iter()
        .filter(|x| x["kind"] == "one" || x["kind"] == "two")
        .map(|x| (x["kind"] == "two") == (x["generation"] == 2))
        .collect();
    assert!(words.iter().all(|w| *w), "each generation ran its own handler");
    assert!(
        all.iter().any(|x| x["kind"] == "masscan.reload" && x["fields"]["outcome"] == "published")
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_failed_reload_keeps_the_running_generation_and_faults_do_not_stop_a_capture() {
    let (_dir, e) = runtime(|_| {}).await;
    let start = json!({"data": BASE64.encode(file("packet-meta/mixed.pcap")),
                       "rules": [{"name": "meta", "handler": "packet-meta"}, {"name": "bad", "handler": "always-fails"}]});
    let session = call(&e, "capture.start", start).await["session"].as_str().unwrap().to_owned();
    let view = ended(&e, &session).await;
    let rules = view["rules"].as_array().unwrap();
    assert_eq!((&rules[1]["rule"], &rules[1]["faults"]), (&json!("bad"), &json!(1)));
    assert_eq!(rules[0]["faults"], 0);
    let all = events(&e, &session, 100).await;
    let expected: Value = serde_json::from_slice(&file("packet-meta/mixed.json")).unwrap();
    let meta: Vec<Value> =
        said(&all).into_iter().filter(|x| x["kind"] != "masscan.fault").collect();
    assert_eq!(Value::Array(meta), expected, "the good rule said what its fixture expects");
    let fault = all.iter().find(|x| x["kind"] == "masscan.fault").unwrap();
    assert_eq!(
        (&fault["rule"], &fault["fields"]["fault"]["kind"]),
        (&json!("bad"), &json!("trap"))
    );
    // Settings the manifest refuses: the reload fails at validate, and generation 1 stays.
    let wrong = json!({"session": session, "rule": "meta", "handler": "packet-meta", "config": {"x": 1}, "expected-generation": 1});
    let fault = refused(&e, "bindings.upsert", wrong).await;
    assert!(fault.message.contains("failed to validate"), "{fault:?}");
    let other = json!({"session": session, "rule": "meta", "handler": "dns-observer", "expected-generation": 1});
    assert!(refused(&e, "bindings.upsert", other).await.message.contains("takes packet"));
    let missing =
        json!({"session": session, "rule": "nobody", "handler": "null", "expected-generation": 1});
    assert_eq!(refused(&e, "bindings.upsert", missing).await.code.name(), "not_found");
    let after = call(&e, "capture.status", json!({"session": session})).await;
    assert_eq!(after["rules"][0]["generation"], 1);
    let last = events(&e, &session, 100).await;
    let reload = last.iter().rev().find(|x| x["kind"] == "masscan.reload").unwrap();
    assert_eq!(
        (&reload["fields"]["outcome"], &reload["fields"]["active"]),
        (&json!("refused"), &json!(1))
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn retention_is_bounded_and_a_gap_is_said_exactly() {
    let (_dir, e) = runtime(|_| {}).await;
    let start = json!({"data": BASE64.encode(file("dns-observer/lookups.pcap")), "handler": "dns-observer",
                       "retention": {"events": 2, "bytes": 1}});
    let started = call(&e, "capture.start", start).await;
    assert_eq!(
        started["stream"]["retention"],
        json!({"events": 2, "bytes": 65536}),
        "cut to what may hold one event"
    );
    let session = started["session"].as_str().unwrap().to_owned();
    let view = ended(&e, &session).await;
    let first = view["stream"]["first"].as_u64().unwrap();
    assert!(first > 1);
    let page = call(
        &e,
        "stream.read",
        json!({"session": session, "cursor": 1, "limit": 10, "max-bytes": 1 << 20}),
    )
    .await;
    assert_eq!(page["gap"], first - 1, "the events the journal let go, counted");
    assert_eq!(page["events"][0]["seq"], first);
    // Following from the start says the gap as an event of its own first.
    let (send, mut receive) = tokio::sync::mpsc::channel(64);
    let followed = e
        .call(
            "stream.follow",
            json!({"session": session, "cursor": 1, "seconds": 1}),
            "test",
            Some(send),
        )
        .await
        .unwrap();
    assert_eq!(followed["gap"], first - 1);
    assert_eq!(receive.recv().await.unwrap()["kind"], "masscan.gap");
}

#[tokio::test(flavor = "multi_thread")]
async fn stop_ends_a_running_capture_and_answers_once_it_ended() {
    let (_dir, e) = runtime(|_| {}).await;
    let start = json!({"data": BASE64.encode(many(60_000)), "handler": "null"});
    let session = call(&e, "capture.start", start).await["session"].as_str().unwrap().to_owned();
    let asked = std::time::Instant::now();
    let stopped = call(&e, "capture.stop", json!({"session": session})).await;
    assert_eq!(stopped["state"], "ended", "stop answers with the session ended");
    assert!(
        asked.elapsed() < Duration::from_secs(4),
        "stop answered when it ended, not at its bound: {:?}",
        asked.elapsed()
    );
    let all = events(&e, &session, 1000).await;
    let last = all.last().unwrap();
    assert_eq!(
        (&last["kind"], &last["fields"]["state"]),
        (&json!("masscan.session"), &json!("ended"))
    );
    assert!(
        stopped["counters"]["frames"].as_u64().unwrap() < 200_000,
        "it stopped before the end of its source"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn stop_abandons_what_a_slow_handler_has_not_handled_and_counts_it() {
    let (_dir, e) = runtime(|p| p.allow_handlers = true).await;
    call(&e, "extensions.install", json!({"package": sent(&slow("crawl", "step"))})).await;
    let start = json!({"data": BASE64.encode(many(3000)), "handler": "crawl"});
    let session = call(&e, "capture.start", start).await["session"].as_str().unwrap().to_owned();
    // The source is read long before the handler is done with it.
    for _ in 0..200 {
        if call(&e, "capture.status", json!({"session": session})).await["counters"]["frames"]
            == 3000
        {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    let asked = std::time::Instant::now();
    let stopped = call(&e, "capture.stop", json!({"session": session})).await;
    assert_eq!(stopped["state"], "ended", "{stopped}");
    assert_eq!(stopped["reason"], "stopped", "said even though the source had ended before it");
    assert!(asked.elapsed() < Duration::from_secs(4), "{:?}", asked.elapsed());
    let rule = &stopped["rules"][0];
    let (dropped, said) =
        (rule["dropped"].as_u64().unwrap(), rule["observations"].as_u64().unwrap());
    assert!(dropped > 0, "what was not handled is counted: {rule}");
    assert_eq!(
        dropped + said,
        3000,
        "each record is handled or counted dropped, never both: {rule}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn an_event_too_long_to_keep_is_replaced_by_one_that_says_so() {
    let (_dir, e) = runtime(|p| p.allow_handlers = true).await;
    let mut big = slow("big", "said");
    // The guest bounds what a handler says to 64 KiB, the same as an event: what passes it whole
    // and is then made too long by the envelope (rule, generation, seq, time) is the case.
    let code = "fn handle(records) { let s = \"\"; for i in 0..65440 { s += \"y\"; } [#{ kind: \"huge\", record: 0, fields: #{ s: s } }] }";
    let manifest = String::from_utf8(big["manifest.yaml"].clone()).unwrap();
    let old = manifest.lines().find(|l| l.starts_with("sha256:")).unwrap().to_owned();
    let manifest = manifest
        .replace(&old, &format!("sha256: {}", extend::sha256(code.as_bytes())))
        .replace("output-bytes: 262144", "output-bytes: 1048576");
    big.insert("manifest.yaml".into(), manifest.into_bytes());
    big.insert("handler.rhai".into(), code.as_bytes().to_vec());
    call(&e, "extensions.install", json!({"package": sent(&big)})).await;
    let start = json!({"data": BASE64.encode(many(1)), "handler": "big"});
    let session = call(&e, "capture.start", start).await["session"].as_str().unwrap().to_owned();
    let view = ended(&e, &session).await;
    let all = events(&e, &session, 100).await;
    let kinds: Vec<&Value> = all.iter().map(|x| &x["kind"]).collect();
    assert_eq!(view["stream"]["refused"], 1, "{kinds:?}");
    let stand_in = all.iter().find(|x| x["kind"] == "masscan.refused").unwrap();
    assert_eq!(
        (
            &stand_in["rule"],
            &stand_in["generation"],
            &stand_in["fields"]["kind"],
            &stand_in["fields"]["most"]
        ),
        (&json!("big-1"), &json!(1), &json!("huge"), &json!(65536)),
        "{stand_in}"
    );
    assert!(stand_in["fields"]["bytes"].as_u64().unwrap() > 65_536);
    assert!(all.iter().all(|x| x["kind"] != "huge"));
}

#[tokio::test(flavor = "multi_thread")]
async fn asking_again_for_the_handler_that_runs_changes_nothing() {
    let (_dir, e) = runtime(|_| {}).await;
    let start =
        json!({"data": BASE64.encode(many(30_000)), "handler": "talkers", "config": {"ports": 3}});
    let session = call(&e, "capture.start", start).await["session"].as_str().unwrap().to_owned();
    let rule = "talkers-1";
    // A retry after a lost answer: the same handler and settings, even with a generation since gone.
    for expected in [1, 0, 7] {
        let again = json!({"session": session, "rule": rule, "handler": "talkers", "config": {"ports": 3}, "expected-generation": expected});
        let same = call(&e, "bindings.upsert", again).await;
        assert_eq!(
            (&same["generation"], &same["previous"], &same["steps"], &same["retired"]),
            (&json!(1), &json!(1), &json!(["unchanged"]), &json!([])),
            "{same}"
        );
        assert_eq!(same["bound"]["handler"], "talkers");
    }
    // Other settings are another handler: a new generation, from the generation that runs.
    let other = json!({"session": session, "rule": rule, "handler": "talkers", "config": {"ports": 4}, "expected-generation": 1});
    let changed = call(&e, "bindings.upsert", other).await;
    assert_eq!((&changed["generation"], &changed["previous"]), (&json!(2), &json!(1)), "{changed}");
    let reloads: Vec<Value> = events(&e, &session, 1000)
        .await
        .into_iter()
        .filter(|x| x["kind"] == "masscan.reload")
        .collect();
    assert_eq!(reloads.len(), 1, "nothing that changed nothing is said as a reload: {reloads:?}");
    call(&e, "capture.stop", json!({"session": session})).await;
}

/// `slow` with one line of its manifest changed.
fn slow_with(id: &str, from: &str, to: &str) -> BTreeMap<String, Vec<u8>> {
    let mut files = slow(id, "w");
    let manifest = String::from_utf8(files["manifest.yaml"].clone()).unwrap();
    assert!(manifest.contains(from), "{from}");
    files.insert("manifest.yaml".into(), manifest.replace(from, to).into_bytes());
    files
}

#[tokio::test(flavor = "multi_thread")]
async fn a_handler_reads_the_capture_s_link_and_lets_its_queue_wait() {
    let (_dir, e) = runtime(|p| p.allow_handlers = true).await;
    call(
        &e,
        "extensions.install",
        json!({"package": sent(&slow_with("rawonly", "links: [ethernet]", "links: [raw]"))}),
    )
    .await;
    call(
        &e,
        "extensions.install",
        json!({"package": sent(&slow_with("impatient", "queue-batches: 16", "queue-batches: 2"))}),
    )
    .await;
    let data = BASE64.encode(file("packet-meta/mixed.pcap"));
    let fault = refused(&e, "capture.start", json!({"data": data, "handler": "rawonly"})).await;
    assert_eq!(fault.message, "rawonly reads raw, and the capture's link type is 1");
    // The queue is as long as the least patient handler allows, and the plan says so too.
    let plan = call(&e, "capture.plan", json!({"handler": "impatient"})).await;
    assert_eq!(plan["limits"]["queue-batches"], 2);
    let started = call(
        &e,
        "capture.start",
        json!({"data": BASE64.encode(many(20_000)), "handler": "talkers"}),
    )
    .await;
    assert_eq!(started["limits"]["queue-batches"], 16);
    let session = started["session"].as_str().unwrap();
    let rule = started["rules"][0]["rule"].clone();
    for (handler, says) in [
        (
            "impatient",
            "talkers-1 queues 16 batches, and impatient lets at most 2 wait; start a capture for it",
        ),
        ("rawonly", "rawonly reads raw, and the capture's link type is 1"),
    ] {
        let other =
            json!({"session": session, "rule": rule, "handler": handler, "expected-generation": 1});
        assert_eq!(refused(&e, "bindings.upsert", other).await.message, says);
    }
    call(&e, "capture.stop", json!({"session": session})).await;
}

#[tokio::test(flavor = "multi_thread")]
async fn a_reader_that_resumes_behind_what_it_holds_is_told_which_events_are_repeats() {
    let (_dir, e) = runtime(|_| {}).await;
    let start = json!({"data": BASE64.encode(file("dns-observer/lookups.pcap")), "handler": "dns-observer"});
    let session = call(&e, "capture.start", start).await["session"].as_str().unwrap().to_owned();
    ended(&e, &session).await;
    let page =
        call(&e, "stream.read", json!({"session": session, "cursor": 1, "held": 3, "limit": 4}))
            .await;
    let marks: Vec<(u64, bool)> = page["events"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| (x["seq"].as_u64().unwrap(), x["duplicate"] == true))
        .collect();
    assert_eq!(marks, [(1, true), (2, true), (3, false), (4, false)]);
    let fresh = call(&e, "stream.read", json!({"session": session, "cursor": 1, "limit": 2})).await;
    assert!(
        fresh["events"].as_array().unwrap().iter().all(|x| x.get("duplicate").is_none()),
        "without held nothing is a repeat"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn what_a_capture_asks_for_is_checked_before_it_starts() {
    let (_dir, e) = runtime(|_| {}).await;
    let data = BASE64.encode(file("dns-observer/lookups.pcap"));
    let cases = [
        (json!({"data": data, "handler": "nobody"}), "not_found", "no handler nobody"),
        (json!({"data": data}), "invalid_input", "names its handler"),
        (json!({"data": data, "handler": "null", "filter": "port"}), "invalid_input", ""),
        (
            json!({"data": data, "handler": "null", "rules": [{"handler": "null", "filter": "host example.com"}]}),
            "invalid_input",
            "",
        ),
        (
            json!({"data": BASE64.encode(b"not a capture"), "handler": "null"}),
            "invalid_input",
            "cannot be read",
        ),
        (json!({"data": data, "handler": "null@9"}), "not_found", ""),
        (
            json!({"data": data, "rules": (0..65).map(|_| json!({"handler": "null"})).collect::<Vec<_>>()}),
            "invalid_input",
            "more than 64",
        ),
    ];
    for (input, code, says) in cases {
        let fault = refused(&e, "capture.start", input.clone()).await;
        assert_eq!(fault.code.name(), code, "{fault:?}");
        assert!(
            fault.message.contains(says) || fault.details.iter().any(|d| d.contains(says)),
            "{fault:?}"
        );
    }
    assert!(
        call(&e, "capture.list", json!({})).await["captures"].as_array().unwrap().is_empty(),
        "nothing started"
    );
    let fault =
        refused(&e, "capture.status", json!({"session": "c1766140000000-0123456789ab"})).await;
    assert_eq!(fault.code.name(), "not_found");
    let plan = refused(&e, "capture.plan", json!({"handler": "null", "config": {"x": 1}})).await;
    assert_eq!(plan.code.name(), "invalid_input");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_right_comes_only_from_the_operator() {
    let mut files = slow("peeker", "peek");
    let manifest = String::from_utf8(files["manifest.yaml"].clone())
        .unwrap()
        .replace("rights: []", "rights: [payload]");
    files.insert("manifest.yaml".into(), manifest.into_bytes());
    let (_dir, e) = runtime(|p| p.allow_handlers = true).await;
    let fault = refused(&e, "extensions.install", json!({"package": sent(&files)})).await;
    assert_eq!(fault.code.name(), "scope_denied");
    assert_eq!(fault.details, ["payload"]);
    let (_dir, e) = runtime(|p| {
        p.allow_handlers = true;
        p.handler_rights = extend::rights::PAYLOAD;
    })
    .await;
    call(&e, "extensions.install", json!({"package": sent(&files)})).await;
    let start = json!({"data": BASE64.encode(file("packet-meta/mixed.pcap")), "handler": "peeker"});
    let started = call(&e, "capture.start", start).await;
    assert_eq!(started["rules"][0]["payload"], true);
    // A replacement may not run with other payload bytes than the rule was started with.
    let session = started["session"].as_str().unwrap();
    let other = json!({"session": session, "rule": started["rules"][0]["rule"], "handler": "null", "expected-generation": 1});
    let fault = refused(&e, "bindings.upsert", other).await;
    assert_eq!(fault.code.name(), "invalid_input");
    assert!(
        fault.message.contains("runs with payload bytes, and null asks to run without them"),
        "{}",
        fault.message
    );
    // Without --allow-handlers a sent package is refused, and the operator's own still installs.
    let (_dir, e) = runtime(|_| {}).await;
    assert_eq!(
        refused(&e, "extensions.install", json!({"package": sent(&files)})).await.code.name(),
        "scope_denied"
    );
    // Checking it would run its code too.
    assert_eq!(
        refused(&e, "extensions.validate", json!({"package": sent(&files)})).await.code.name(),
        "scope_denied"
    );
    assert_eq!(call(&e, "extensions.install", json!({"package": "null"})).await["active"], 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn extensions_are_validated_activated_and_rolled_back_as_new_activations() {
    let (_dir, e) = runtime(|p| p.allow_handlers = true).await;
    let checked = call(&e, "extensions.validate", json!({"package": "dns-observer"})).await;
    assert_eq!((&checked["id"], &checked["passed"]), (&json!("dns-observer"), &json!(true)));
    let mut changed = slow("null", "x");
    let manifest = String::from_utf8(changed["manifest.yaml"].clone())
        .unwrap()
        .replace("version: 1.0.0", "version: 2.0.0");
    changed.insert("manifest.yaml".into(), manifest.into_bytes());
    let two = call(&e, "extensions.install", json!({"package": sent(&changed)})).await;
    assert_eq!((&two["active"], two["revisions"].as_array().unwrap().len()), (&json!(2), 2));
    let back = call(&e, "extensions.rollback", json!({"id": "null"})).await;
    assert_eq!((&back["active"], &back["activations"]), (&json!(1), &json!([1, 2, 1])));
    let again = call(&e, "extensions.activate", json!({"id": "null", "revision": 2})).await;
    assert_eq!(again["activations"], json!([1, 2, 1, 2]));
    assert_eq!(
        refused(&e, "extensions.activate", json!({"id": "null", "revision": 9})).await.code.name(),
        "not_found"
    );
    assert_eq!(
        refused(&e, "extensions.rollback", json!({"id": "talkers"})).await.code.name(),
        "conflict"
    );
    assert_eq!(
        refused(&e, "extensions.rollback", json!({"id": "nobody"})).await.code.name(),
        "not_found"
    );
    // A sent package that fails its own fixtures is checked, and not kept.
    let mut wrong = slow("wrong", "w");
    wrong.insert("none.json".into(), br#"[{"kind": "never"}]"#.to_vec());
    let validated = call(&e, "extensions.validate", json!({"package": sent(&wrong)})).await;
    assert_eq!(validated["passed"], false);
    let fault = refused(&e, "extensions.install", json!({"package": sent(&wrong)})).await;
    assert!(fault.message.contains("failed its own fixtures"), "{fault:?}");
    for bad in ["!!", BASE64.encode(b"not a package").as_str()] {
        assert_eq!(
            refused(&e, "extensions.validate", json!({"package": bad})).await.code.name(),
            "invalid_input"
        );
    }
    let mut broken = slow("broken", "b");
    broken.insert("handler.rhai".into(), b"fn handle(records) { (".to_vec());
    let manifest = String::from_utf8(broken["manifest.yaml"].clone()).unwrap();
    let manifest = manifest.replace(
        &extend::sha256(slow("broken", "b")["handler.rhai"].as_slice()),
        &extend::sha256(b"fn handle(records) { ("),
    );
    broken.insert("manifest.yaml".into(), manifest.into_bytes());
    // Rhai is compiled inside the guest, so a syntax error is a trap of its first fixture: validation
    // says so and does not pass, and an install of it is refused.
    let checked = call(&e, "extensions.validate", json!({"package": sent(&broken)})).await;
    assert_eq!(checked["passed"], false);
    let fault = &checked["trial"]["fixtures"][0]["fault"];
    assert_eq!(fault["kind"], "trap");
    assert!(fault["detail"].as_str().unwrap().contains("Script is incomplete"), "{fault}");
    let refused_install =
        refused(&e, "extensions.install", json!({"package": sent(&broken)})).await;
    assert!(refused_install.message.contains("failed its own fixtures"), "{refused_install:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn without_an_operator_folder_an_id_names_nothing() {
    let (_dir, e) = runtime(|p| p.handlers = None).await;
    assert!(
        call(&e, "extensions.list", json!({})).await["extensions"].as_array().unwrap().is_empty()
    );
    assert_eq!(
        refused(&e, "extensions.validate", json!({"package": "null"})).await.code.name(),
        "not_found"
    );
}

/// Every kind of the registry has a first-party package that validates, and a copy broken in its
/// manifest is refused with its file and line.
#[test]
fn every_kind_has_a_package_that_validates_and_a_broken_one_that_is_named() {
    let dir = Dir::new();
    let runtime = masscand::capture::Runtime::new(&dir.0.join("store")).unwrap();
    let registry = Registry::new(vec![&runtime as &dyn ExtensionKind]);
    for kind in registry.kinds() {
        let package = extend::Package::from_dir(&handlers().join(kind.example())).unwrap();
        let checked = registry.validate(package.files().clone()).unwrap();
        assert!(checked.passed, "{}: {}", kind.kind(), checked.report);
        assert_eq!(checked.kind, kind.kind());
        let mut broken = package.files().clone();
        let manifest = String::from_utf8(broken["manifest.yaml"].clone())
            .unwrap()
            .replace("abi: 1", "abi: [1");
        broken.insert("manifest.yaml".into(), manifest.into_bytes());
        let fault = registry.validate(broken).err().unwrap();
        assert!(fault.message.starts_with("manifest.yaml:8: "), "{}", fault.message);
        let mut unknown = package.files().clone();
        unknown.insert("manifest.yaml".into(), b"schema: x\nkind: daemon\n".to_vec());
        assert_eq!(
            registry.validate(unknown).err().unwrap().message,
            "manifest.yaml:2: kind daemon is not one of packet-handler"
        );
    }
    let mut none = BTreeMap::new();
    assert_eq!(
        registry.validate(none.clone()).err().unwrap().message,
        "manifest.yaml: there is none"
    );
    none.insert("manifest.yaml".into(), b"id: x\n".to_vec());
    assert_eq!(registry.validate(none).err().unwrap().message, "manifest.yaml: it names no kind");
}

/// A broken package in the operator's folder stops the start, naming the folder, file and line.
#[test]
fn a_broken_package_in_the_operator_s_folder_stops_the_start() {
    struct Nobody;
    impl Admission for Nobody {
        fn rights(&self) -> u64 {
            0
        }
        fn retained(&self) -> u64 {
            1
        }
    }
    let dir = Dir::new();
    let folder = dir.0.join("handlers");
    std::fs::create_dir_all(folder.join("a")).unwrap();
    for (name, bytes) in extend::Package::from_dir(&handlers().join("null")).unwrap().files() {
        std::fs::write(folder.join("a").join(name), bytes).unwrap();
    }
    std::fs::write(folder.join("not-a-folder"), b"").unwrap();
    let runtime = masscand::capture::Runtime::new(&dir.0.join("store")).unwrap();
    assert_eq!(runtime.load(&folder, &Nobody).unwrap().len(), 1);
    std::fs::create_dir_all(folder.join("b")).unwrap();
    std::fs::write(
        folder.join("b/manifest.yaml"),
        b"schema: masscan.extension/v1\nkind: packet-handler\nid: [\n",
    )
    .unwrap();
    let fault = runtime.load(&folder, &Nobody).unwrap_err();
    assert!(fault.message.contains("/b/manifest.yaml:"), "{}", fault.message);
    assert!(
        runtime
            .load(&dir.0.join("nothing"), &Nobody)
            .unwrap_err()
            .message
            .starts_with("--handlers")
    );
    // What a caller may retain bounds what it may hold.
    assert!(Nobody.hold(&[(1, 2)]).unwrap_err().message.contains("1 bytes"));
    assert_eq!(Nobody.hold(&[(1, 1)]).unwrap(), 1);
}

#[tokio::test(flavor = "multi_thread")]
async fn after_a_trap_the_same_generation_goes_on_with_a_fresh_instance() {
    let (_dir, e) = runtime(|p| p.allow_handlers = true).await;
    // Counts its batches in the capture's state and fails on the second: a fresh instance after
    // the trap starts counting again.
    let code = "fn handle(records) { let n = (state.n ?? 0) + 1; state.n = n; if n == 2 { throw \"second\"; } [#{ kind: \"count\", record: 0, fields: #{ n: n } }] }";
    let mut files = slow_with("counter", "state: none", "state: capture");
    let manifest = String::from_utf8(files["manifest.yaml"].clone()).unwrap();
    let old = manifest.lines().find(|l| l.starts_with("sha256:")).unwrap().to_owned();
    let manifest = manifest.replace(&old, &format!("sha256: {}", extend::sha256(code.as_bytes())));
    files.insert("manifest.yaml".into(), manifest.into_bytes());
    files.insert("handler.rhai".into(), code.as_bytes().to_vec());
    call(&e, "extensions.install", json!({"package": sent(&files)})).await;
    let start = json!({"data": BASE64.encode(many(3)), "handler": "counter"});
    let session = call(&e, "capture.start", start).await["session"].as_str().unwrap().to_owned();
    ended(&e, &session).await;
    let all = events(&e, &session, 100).await;
    let counts: Vec<&Value> =
        all.iter().filter(|x| x["kind"] == "count").map(|x| &x["fields"]["n"]).collect();
    assert_eq!(counts, [&json!(1), &json!(1)], "{all:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_damaged_recording_ends_its_capture_and_a_damaged_package_is_named() {
    let (_dir, e) = runtime(|p| p.allow_handlers = true).await;
    let mut cut = file("packet-meta/mixed.pcap");
    cut.truncate(cut.len() - 5);
    let start = json!({"data": BASE64.encode(&cut), "handler": "packet-meta"});
    let session = call(&e, "capture.start", start).await["session"].as_str().unwrap().to_owned();
    let view = ended(&e, &session).await;
    assert!(view["reason"].as_str().unwrap().starts_with("the capture is damaged: "), "{view}");
    // A fixture recording that is cut short fails the package's own check.
    let mut files = slow("cutfixture", "w");
    files.insert("none.pcap".into(), cut);
    let checked = call(&e, "extensions.validate", json!({"package": sent(&files)})).await;
    assert_eq!(checked["passed"], false, "{checked}");
    // A module that is no WebAssembly does not compile, and the refusal names its file.
    let mut junk: BTreeMap<String, Vec<u8>> = ["manifest.yaml", "quiet.pcap", "quiet.json"]
        .iter()
        .map(|name| (name.to_string(), file(&format!("null/{name}"))))
        .collect();
    let module = b"\0asm\x01\0\0\0 not a module".to_vec();
    let manifest = String::from_utf8(junk["manifest.yaml"].clone()).unwrap();
    let old = manifest.lines().find(|l| l.starts_with("sha256:")).unwrap().to_owned();
    let manifest = manifest
        .replace(&old, &format!("sha256: {}", extend::sha256(&module)))
        .replace("id: null", "id: junk");
    junk.insert("manifest.yaml".into(), manifest.into_bytes());
    junk.insert("handler.wasm".into(), module);
    let fault = refused(&e, "extensions.validate", json!({"package": sent(&junk)})).await;
    assert_eq!(fault.code.name(), "invalid_input");
    assert!(fault.message.starts_with("handler.wasm: "), "{fault:?}");
}

/// The first frame of `mixed.pcap` (Ethernet, IPv4) as one pcap of another link type, with the
/// header that link type puts before the IP packet.
fn on_link(link: u32) -> Vec<u8> {
    let mixed = file("packet-meta/mixed.pcap");
    let length = u32::from_le_bytes(mixed[32..36].try_into().unwrap()) as usize;
    let ip = &mixed[40 + 14..40 + length];
    let head: Vec<u8> = match link {
        0 | 108 => 2u32.to_le_bytes().to_vec(),
        113 => [&[0u8; 14][..], &[8, 0]].concat(),
        276 => [&[8u8, 0][..], &[0; 18]].concat(),
        _ => Vec::new(),
    };
    let frame = [head, ip.to_vec()].concat();
    let mut out = mixed[..20].to_vec();
    out.extend(link.to_le_bytes());
    out.extend(&mixed[24..32]);
    out.extend((frame.len() as u32).to_le_bytes());
    out.extend((frame.len() as u32).to_le_bytes());
    out.extend(frame);
    out
}

#[tokio::test(flavor = "multi_thread")]
async fn filters_find_the_ip_packet_behind_every_link_type_a_handler_reads() {
    let (_dir, e) = runtime(|_| {}).await;
    for link in [101, 12, 14, 0, 108, 113, 276] {
        // A filter that names Ethernet fields keeps nothing where there is no Ethernet header.
        for (filter, matched) in [("ip", 1), ("ip6", 0), ("ether host 02:00:00:00:00:01", 0)] {
            let start = json!({"data": BASE64.encode(on_link(link)), "filter": filter,
                               "rules": [{"name": "m", "handler": "packet-meta", "filter": filter}]});
            let session =
                call(&e, "capture.start", start).await["session"].as_str().unwrap().to_owned();
            let view = ended(&e, &session).await;
            assert_eq!(view["counters"]["matched"], matched, "link {link}, {filter}: {view}");
        }
    }
    // A frame shorter than its link's header keeps nothing either.
    let mut short = on_link(113);
    let cut = short.len() - 30;
    short.truncate(cut);
    short[32..40].copy_from_slice(&[10, 0, 0, 0, 10, 0, 0, 0]);
    let start = json!({"data": BASE64.encode(&short), "filter": "ip", "handler": "packet-meta"});
    let session = call(&e, "capture.start", start).await["session"].as_str().unwrap().to_owned();
    assert_eq!(ended(&e, &session).await["counters"]["matched"], 0);
    let start = json!({"data": BASE64.encode(on_link(147)), "handler": "packet-meta"});
    let fault = refused(&e, "capture.start", start).await;
    assert_eq!(fault.details, ["link type 147 is not read"], "{fault:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_rule_without_a_handler_too_many_rules_and_an_unknown_handler_are_refused() {
    let (_dir, e) = runtime(|_| {}).await;
    let data = BASE64.encode(file("packet-meta/mixed.pcap"));
    for op in ["capture.plan", "capture.start"] {
        let with = |more: Value| {
            let mut input = more.as_object().cloned().unwrap();
            if op == "capture.start" {
                input.insert("data".into(), json!(data));
            }
            Value::Object(input)
        };
        // Neither a handler nor rules: nothing to run.
        let fault = refused(&e, op, with(json!({}))).await;
        assert_eq!(fault.message, "a rule names its handler", "{op}: {fault:?}");
        // A rule without its handler, and more rules than a pipeline runs, the contract refuses.
        let fault = refused(&e, op, with(json!({"rules": [{"name": "a"}]}))).await;
        assert_eq!(fault.message, format!("the input does not fit {op}"));
        let many: Vec<Value> = (0..=packet::pipeline::RULES)
            .map(|i| json!({"name": format!("r{i}"), "handler": "packet-meta"}))
            .collect();
        let fault = refused(&e, op, with(json!({"rules": many}))).await;
        assert_eq!(fault.message, format!("the input does not fit {op}"));
        let fault = refused(&e, op, with(json!({"handler": "nosuch"}))).await;
        assert_eq!((fault.code.name(), fault.message.as_str()), ("not_found", "no handler nosuch"));
    }
    let fault = refused(&e, "extensions.rollback", json!({"id": "nosuch"})).await;
    assert_eq!((fault.code.name(), fault.message.as_str()), ("not_found", "no handler nosuch"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_flow_handler_gets_each_flow_s_start_and_end_and_its_pin_ends_with_it() {
    let (_dir, e) = runtime(|p| p.allow_handlers = true).await;
    let mut flows = slow_with("flows", "input: packet", "input: flow");
    let manifest = String::from_utf8(flows["manifest.yaml"].clone()).unwrap();
    flows.insert(
        "manifest.yaml".into(),
        manifest.replace("state: none", "state: flow").into_bytes(),
    );
    call(&e, "extensions.install", json!({"package": sent(&flows)})).await;
    let start = json!({"data": BASE64.encode(file("packet-meta/mixed.pcap")), "handler": "flows"});
    let session = call(&e, "capture.start", start).await["session"].as_str().unwrap().to_owned();
    let view = ended(&e, &session).await;
    let said = events(&e, &session, 1000).await;
    let flows = view["counters"]["flows"].as_u64().unwrap();
    assert!(flows > 0, "{view}");
    // One record when a flow starts and one when it ends: every pin is released at its end.
    let records = said.iter().filter(|x| x["kind"] == "w").count() as u64;
    assert_eq!(records, 2 * flows, "{view}");
    let rules = &view["rules"][0];
    assert_eq!(rules["pinned"], 0, "{rules}");
    assert_eq!(rules["observations"], 2 * flows, "{rules}");
}

/// What is left when the server stopped between keeping a revision and activating it: an id with
/// revisions and none active. Its name alone is refused; a named revision runs.
#[tokio::test(flavor = "multi_thread")]
async fn an_id_whose_activation_was_never_written_runs_only_by_its_revision() {
    let dir = Dir::new();
    let mut p = policy(&[]);
    p.allow_handlers = true;
    let e = engine(&dir, real(), p.clone()).await;
    call(&e, "extensions.install", json!({"package": sent(&slow("halfway", "w"))})).await;
    drop(e);
    let file = dir.0.join("state/extensions/ids/halfway.json");
    let signed: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    let mut record = signed["record"].clone();
    record["activations"] = json!([]);
    let sum = extend::sha256(record.to_string().as_bytes());
    std::fs::write(&file, json!({"sum": sum, "record": record}).to_string()).unwrap();
    let e = engine(&dir, real(), p).await;
    let fault = refused(&e, "capture.plan", json!({"handler": "halfway"})).await;
    assert_eq!(
        (fault.code.name(), fault.message.as_str()),
        ("not_found", "halfway has no active revision")
    );
    let plan = call(&e, "capture.plan", json!({"handler": "halfway@1"})).await;
    assert_eq!(plan["rules"][0]["revision"], 1, "{plan}");
}

/// `count` UDP datagrams of one host, each from its own source port: as many flows.
fn ports(count: u16) -> Vec<u8> {
    let mixed = file("packet-meta/mixed.pcap");
    let (mut at, mut frames) = (24, Vec::new());
    while at + 16 <= mixed.len() {
        let length = u32::from_le_bytes(mixed[at + 8..at + 12].try_into().unwrap()) as usize;
        frames.push(&mixed[at..at + 16 + length]);
        at += 16 + length;
    }
    let udp = frames.iter().find(|f| f.len() > 16 + 23 && f[16 + 23] == 17).unwrap();
    let mut out = mixed[..24].to_vec();
    for port in 0..count {
        let mut frame = udp.to_vec();
        frame[16 + 34..16 + 36].copy_from_slice(&(10_000 + port).to_be_bytes());
        frame[16 + 40..16 + 42].copy_from_slice(&[0, 0]); // no UDP checksum, as IPv4 allows
        // A microsecond apart: no flow goes idle while the recording lasts.
        frame[4..8].copy_from_slice(&u32::from(port).to_le_bytes());
        out.extend(frame);
    }
    out
}

/// Each generation pins the flows it met first, and holds on while they last. At most so many
/// generations drain at once; a replacement past them is refused, and the active one stays.
#[tokio::test(flavor = "multi_thread")]
async fn a_replacement_past_the_generations_that_may_drain_is_refused() {
    let (_dir, e) = runtime(|p| p.allow_handlers = true).await;
    for id in ["pin-a", "pin-b"] {
        let mut files = slow_with(id, "input: packet", "input: flow");
        let manifest = String::from_utf8(files["manifest.yaml"].clone()).unwrap();
        files.insert(
            "manifest.yaml".into(),
            manifest.replace("state: none", "state: flow").into_bytes(),
        );
        call(&e, "extensions.install", json!({"package": sent(&files)})).await;
    }
    let rules = json!([{"name": "r", "handler": "pin-a"}]);
    let start = json!({"data": BASE64.encode(ports(12_000)), "rules": rules});
    let session = call(&e, "capture.start", start).await["session"].as_str().unwrap().to_owned();
    let pinned = async || {
        let view = call(&e, "capture.status", json!({"session": session})).await;
        view["rules"][0]["pinned"].as_u64().unwrap()
    };
    let (mut generation, mut seen) = (1, 0);
    let mut refused = None;
    for _ in 0..8 {
        // Work is admitted a batch at a time, as the handler takes it: the generation that runs
        // takes a batch of new flows, and pins them, before it is replaced.
        for _ in 0..6000 {
            if pinned().await > seen {
                break;
            }
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        seen = pinned().await;
        let handler = ["pin-a", "pin-b"][generation as usize % 2];
        let next = json!({"session": session, "rule": "r", "handler": handler, "expected-generation": generation});
        match e.call("bindings.upsert", next, "test", None).await {
            Ok(bound) => generation = bound["generation"].as_u64().unwrap(),
            Err(fault) => {
                refused = Some(fault);
                break;
            }
        }
    }
    let busy = refused.expect("a replacement is refused before the eighth generation");
    assert_eq!(busy.code.name(), "conflict");
    assert_eq!(busy.message, "as many generations drain as may; try again when they are done");
    let view = call(&e, "capture.status", json!({"session": session})).await;
    assert_eq!(view["rules"][0]["generation"], generation, "the active one stays");
    assert!(view["rules"][0]["pinned"].as_u64().unwrap() > 0, "{view}");
    call(&e, "capture.stop", json!({"session": session})).await;
}

/// A revision a running session holds is not the one a new install drops to make room.
#[tokio::test(flavor = "multi_thread")]
async fn a_revision_a_session_holds_outlives_the_installs_that_make_room() {
    let (_dir, e) = runtime(|p| p.allow_handlers = true).await;
    call(&e, "extensions.install", json!({"package": sent(&slow("kept", "w0"))})).await;
    let start = json!({"data": BASE64.encode(many(3000)), "handler": "kept@1"});
    let session = call(&e, "capture.start", start).await["session"].as_str().unwrap().to_owned();
    for word in 1..=extend::limits::REVISIONS {
        call(
            &e,
            "extensions.install",
            json!({"package": sent(&slow("kept", &format!("w{word}")))}),
        )
        .await;
    }
    let numbers = |v: &Value| -> Vec<u64> {
        v["revisions"].as_array().unwrap().iter().map(|r| r["number"].as_u64().unwrap()).collect()
    };
    let list = call(&e, "extensions.list", json!({})).await;
    let kept = list["extensions"].as_array().unwrap().iter().find(|x| x["id"] == "kept").unwrap();
    let numbers = numbers(kept);
    assert!(numbers.contains(&1), "the held revision stays: {numbers:?}");
    assert!(!numbers.contains(&2), "the oldest free one went: {numbers:?}");
    call(&e, "capture.stop", json!({"session": session})).await;
}

/// So many sessions run at once; one past them is refused while all run, and an ended one makes
/// room.
#[tokio::test(flavor = "multi_thread")]
async fn a_session_past_the_ones_that_may_run_is_refused_while_all_run() {
    let (_dir, e) = runtime(|p| p.allow_handlers = true).await;
    call(&e, "extensions.install", json!({"package": sent(&slow("idle", "w"))})).await;
    let data = BASE64.encode(many(3000));
    let mut sessions = Vec::new();
    for _ in 0..masscand::capture::SESSIONS {
        let started = call(&e, "capture.start", json!({"data": data, "handler": "idle"})).await;
        sessions.push(started["session"].as_str().unwrap().to_owned());
    }
    let fault = refused(&e, "capture.start", json!({"data": data, "handler": "idle"})).await;
    assert_eq!(fault.code.name(), "conflict");
    assert_eq!(
        fault.message,
        format!("{} sessions run already; stop one first", masscand::capture::SESSIONS)
    );
    for session in &sessions {
        call(&e, "capture.stop", json!({"session": session})).await;
    }
    ended(&e, &sessions[0]).await;
    call(&e, "capture.start", json!({"data": data, "handler": "idle"})).await;
}

/// A package the store kept from before that no longer passes its own fixtures (an earlier server
/// judged it, or its file was changed) is refused when a capture would warm it, naming the step.
#[tokio::test(flavor = "multi_thread")]
async fn a_kept_package_that_fails_its_fixtures_is_refused_at_warming() {
    let dir = Dir::new();
    let store = dir.0.join("store");
    let mut stale = slow("stale", "w");
    stale.insert("none.json".into(), br#"[{"kind": "never"}]"#.to_vec());
    let package = extend::Package::from_files(stale).unwrap();
    let mut kept = extend::Store::open(&store).unwrap();
    let revision = kept.add(&package, &|_| false).unwrap();
    kept.activate("stale", revision).unwrap();
    drop(kept);
    let runtime = Arc::new(masscand::capture::Runtime::new(&store).unwrap());
    let input = json!({"handler": "stale"});
    let fault = runtime
        .start(input.as_object().unwrap(), file("packet-meta/mixed.pcap"), &policy(&[]))
        .unwrap_err();
    assert_eq!(fault.message, "stale@1 failed to warm");
    assert!(fault.details[0].contains("never"), "the trial says what differed: {fault:?}");
    assert!(runtime.list().is_empty(), "nothing started");
}

/// A fixture longer than one buffer is read in turns, and every packet of it reaches the handler.
#[test]
fn a_fixture_longer_than_a_buffer_is_batched_whole() {
    let package = extend::Package::from_files(slow("long", "w")).unwrap();
    let count = masscand::capture::BUFFER_FRAMES * 2 + 1;
    let batches = masscand::capture::batcher(package.manifest(), &many(count)).unwrap();
    // One record a batch, and every frame of mixed.pcap is a packet.
    assert_eq!(batches.len(), count);
}

/// A handler is installed while a session of another one holds its own: only the revisions of the
/// id being installed count as in use.
#[tokio::test(flavor = "multi_thread")]
async fn a_handler_is_installed_beside_a_session_of_another() {
    let (_dir, e) = runtime(|p| p.allow_handlers = true).await;
    let start =
        json!({"data": BASE64.encode(file("packet-meta/mixed.pcap")), "handler": "packet-meta"});
    let session = call(&e, "capture.start", start).await["session"].as_str().unwrap().to_owned();
    ended(&e, &session).await;
    let installed =
        call(&e, "extensions.install", json!({"package": sent(&slow("beside", "w"))})).await;
    assert_eq!((&installed["id"], &installed["active"]), (&json!("beside"), &json!(1)));
    let view = call(&e, "capture.status", json!({"session": session})).await;
    assert_eq!(view["rules"][0]["bound"]["handler"], "packet-meta", "the session keeps its own");
}

/// Every operation of the packet runtime is one of the contract, so a request reaches it.
#[test]
fn every_operation_of_the_runtime_is_one_of_the_contract() {
    let contract = masscand::contract::Contract::get();
    for op in masscand::capture::Op::ALL {
        assert!(contract.operations.iter().any(|o| o.id == op.id()), "{}", op.id());
        assert_eq!(masscand::capture::Op::of(op.id()), Some(op));
    }
    assert_eq!(masscand::capture::Op::of("scan.run"), None);
}
