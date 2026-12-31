//! Admission, and every way a masscan can go wrong. The failures are played by a script that
//! stands in for masscan; nothing it prints is a scan's result.

mod common;

use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use common::{Dir, Server, engine, policy, real};
use serde_json::{Value, json};
use std::path::PathBuf;
use std::time::{Duration, Instant};

fn scan() -> Value {
    json!({"range": ["10.0.0.0/30"], "ports": "80", "wait": 0})
}

async fn ends(
    script: &str,
    change: impl FnOnce(&mut masscand::policy::Policy),
    input: Value,
) -> Value {
    let dir = Dir::new();
    let mut p = policy(&["10.0.0.0/24"]);
    change(&mut p);
    let e = engine(&dir, dir.fake(script), p).await;
    let mut answer = e.call("scan.run", input, "test", None).await.unwrap();
    answer["left"] = json!(
        std::fs::read_dir(e.store.get(answer["job"]["id"].as_str().unwrap()).unwrap().dir.clone())
            .unwrap()
            .count()
    );
    answer
}

#[tokio::test(flavor = "multi_thread")]
async fn the_operator_s_limits_refuse_before_anything_runs() {
    let dir = Dir::new();
    let e = engine(&dir, real(), policy(&["10.0.0.0/24"])).await;
    for (change, says) in [
        (json!({"range": ["10.0.1.0/30"]}), "--allow"),
        (json!({"range": ["10.0.0.0/23"]}), "--allow"),
        (json!({"rate": 5000}), "--max-rate"),
        (json!({"range": ["10.0.0.0/8"], "offline": true}), "--max-packets"),
        (json!({"redis": "10.9.9.9:6379", "offline": true}), "--allow"),
        (json!({"script": "x"}), "--allow-scripts"),
        (json!({"exclude": ["10.0.0.0/8"]}), "nothing to scan"),
    ] {
        let mut input = scan();
        input.as_object_mut().unwrap().extend(change.as_object().unwrap().clone());
        let fault = e.call("scan.run", input, "test", None).await.unwrap_err();
        assert!(fault.message.contains(says), "{change}: {fault:?}");
        assert_ne!(fault.code.name(), "internal");
    }
    let plan = e.call("scan.plan", scan(), "test", None).await.unwrap();
    assert_eq!((&plan["admitted"], &plan["transmits"]), (&json!(true), &json!(true)));
    assert!(e.store.list().is_empty(), "nothing was started");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_scan_is_judged_by_what_masscan_understood_not_by_what_was_said() {
    let dir = Dir::new();
    let e = engine(&dir, real(), policy(&[])).await;
    let call = async |id: &str, input: Value| e.call(id, input, "test", None).await;
    let plan = call("scan.plan", json!({"range": ["10.0.0.0/24"], "ports": "1-10", "exclude": ["10.0.0.0/25"], "retries": 1})).await.unwrap();
    assert_eq!((&plan["addresses"], &plan["probes"]), (&json!("128"), &json!("2560")));
    let plan =
        call("scan.plan", json!({"range": ["10.0.0.1-10.0.0.0"], "ports": "80"})).await.unwrap();
    assert_eq!(
        (&plan["admitted"], &plan["addresses"]),
        (&json!(false), &json!("0")),
        "a range written backwards is no target"
    );
    let cut =
        call("targets.list", json!({"range": ["10.0.0.0/16"], "ports": "80,443", "limit": 5}))
            .await
            .unwrap();
    assert_eq!((cut["targets"].as_array().unwrap().len(), &cut["truncated"]), (5, &json!(true)));
    let none = call(
        "targets.list",
        json!({"range": ["10.0.0.0/30"], "ports": "80", "exclude": ["10.0.0.0/8"]}),
    )
    .await;
    assert!(none.unwrap_err().message.contains("no targets"));
    let echo = call("config.echo", json!({"range": ["10.0.0.0/30"], "all": true})).await.unwrap();
    assert!(echo["text"].as_str().unwrap().contains("range = 10.0.0.0/30"));
    for topic in ["usage", "nmap", "help"] {
        assert!(
            !call("system.help", json!({"topic": topic})).await.unwrap()["text"]
                .as_str()
                .unwrap()
                .is_empty()
        );
    }
    let missing = call("no.such", json!({})).await.unwrap_err();
    assert_eq!(missing.code.name(), "not_found");
}

#[tokio::test(flavor = "multi_thread")]
async fn two_equal_requests_with_one_key_make_one_job() {
    let s = Server::offline().await;
    let mut input = scan();
    input["offline"] = json!(true);
    input["idempotency-key"] = json!("k");
    let (a, b) =
        tokio::join!(s.call("scan.start", input.clone()), s.call("scan.start", input.clone()));
    assert_eq!(a.json()["id"], b.json()["id"]);
    assert_eq!(s.engine.store.list().len(), 1);
    input["wait"] = json!(1);
    assert_eq!(s.call("scan.start", input).await.code(), "conflict");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_secret_is_used_and_not_kept() {
    let s = Server::offline().await;
    let mut input = scan();
    input["offline"] = json!(true);
    input["redis-pwd"] = json!("hunter2-hunter2");
    let id = s.call("scan.start", input).await.json()["id"].as_str().unwrap().to_owned();
    s.until(&id, "succeeded").await;
    let job = s.engine.store.get(&id).unwrap();
    let mut dirs = vec![job.dir.clone()];
    while let Some(dir) = dirs.pop() {
        for entry in std::fs::read_dir(dir).unwrap().flatten() {
            if entry.path().is_dir() {
                dirs.push(entry.path());
            } else {
                assert!(
                    !std::fs::read_to_string(entry.path()).unwrap_or_default().contains("hunter2"),
                    "{:?}",
                    entry.path()
                );
            }
        }
    }
}

/// From one source port they would take answers from each other. The caller's own port is kept, and
/// the plan names none, so two equal plans still have one fingerprint.
#[tokio::test(flavor = "multi_thread")]
async fn scans_at_once_use_source_ports_of_their_own() {
    let s = Server::offline().await;
    let scan = |port: Option<&str>| {
        let mut input = json!({"range": ["10.0.0.0/22"], "ports": "1-100", "offline": true, "rate": 500, "wait": 0, "seed": 7});
        if let Some(port) = port {
            input["adapter-port"] = json!([port]);
        }
        s.call("scan.start", input)
    };
    for own in [None, Some("41000")] {
        let (a, b) = tokio::join!(scan(own), scan(own));
        assert_eq!((a.status, b.status), (202, 202), "{a:?} {b:?}");
        let (a, b) = (a.json(), b.json());
        assert_eq!(a["plan"]["fingerprint"], b["plan"]["fingerprint"]);
        let mut ports = Vec::new();
        for id in [&a["id"], &b["id"]].map(|id| id.as_str().unwrap()) {
            s.until(id, "running").await;
            tokio::time::sleep(Duration::from_secs(1)).await;
            s.call("jobs.cancel", json!({"job": id})).await;
            let paused = s.engine.store.get(id).unwrap().work().join("paused.conf");
            let paused = std::fs::read_to_string(paused).unwrap();
            let port = paused.lines().find_map(|l| l.strip_prefix("adapter-port = "));
            ports.push(port.expect(&paused).to_owned());
        }
        match own {
            Some(own) => assert_eq!(ports, [own, own]),
            None => assert_ne!(ports[0], ports[1]),
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_paused_scan_is_resumed_where_it_stopped() {
    let s = Server::offline().await;
    let long = json!({"range": ["10.0.0.0/22"], "ports": "1-100", "offline": true, "rate": 1000, "wait": 0, "seed": 7, "idempotency-key": "once"});
    let id = s.call("scan.start", long).await.json()["id"].as_str().unwrap().to_owned();
    s.until(&id, "running").await;
    tokio::time::sleep(Duration::from_secs(2)).await;
    let view = s.call("jobs.cancel", json!({"job": id})).await.json();
    assert_eq!((&view["state"], &view["resumable"]), (&json!("cancelled"), &json!(true)), "{view}");
    let next = s.call("scan.resume", json!({"job": id})).await;
    assert_eq!(next.status, 202, "{next:?}");
    let next = next.json()["id"].as_str().unwrap().to_owned();
    let input = s.engine.store.get(&next).unwrap().input.clone();
    assert!(input["resume-index"].as_u64().unwrap() > 1 && input["seed"] == 7, "{input:?}");
    s.call("jobs.cancel", json!({"job": next})).await;
    let work = s.engine.store.get(&id).unwrap().work();
    std::fs::write(work.join("paused.conf"), "seed = 7\n").unwrap();
    let again =
        s.call("scan.resume", json!({"job": id})).await.json()["id"].as_str().unwrap().to_owned();
    let input = s.engine.store.get(&again).unwrap().input.clone();
    assert!(
        input.get("resume-index").is_none(),
        "stopped before the first probe, so nothing is skipped: {input:?}"
    );
    s.call("jobs.cancel", json!({"job": again})).await;
    let paused =
        s.call("jobs.artifact", json!({"job": id, "name": "paused.conf", "limit": 5})).await.json();
    assert_eq!((&paused["next"], &paused["encoding"]), (&json!(5), &json!("utf-8")));
    assert_eq!(s.call("jobs.artifact", json!({"job": id, "name": "nothing"})).await.status, 404);
    assert_eq!(
        s.raw("GET", &format!("/api/v1/jobs/{id}/artifacts/..%2Fjob.json"), &[], "").await.status,
        400
    );
}

/// The plan is judged against the operator's budget, so it has to be what masscan sends.
#[tokio::test(flavor = "multi_thread")]
async fn a_plan_counts_the_probes_masscan_sends() {
    let s = Server::offline().await;
    for (change, probes) in [
        (json!({}), 20),
        (json!({"retries": 2}), 60),
        (json!({"resume-count": 6, "retries": 1}), 12),
        (json!({"resume-index": 5}), 15),
        (json!({"shard": "2/3", "seed": 7}), 7),
    ] {
        let mut input = json!({"range": ["10.0.0.0/30"], "ports": "1-5", "offline": true, "rate": 1000, "wait": 0});
        input.as_object_mut().unwrap().extend(change.as_object().unwrap().clone());
        let job = s.call("scan.run", input).await.json()["job"].clone();
        assert_eq!(job["plan"]["probes"], probes.to_string(), "{change}: {job}");
        let part =
            ["resume-count", "resume-index", "shard"].iter().any(|k| change.get(k).is_some());
        assert_eq!(job["plan"]["whole"], !part, "{change}: {job}");
        assert_eq!(job["progress"]["sent"], probes, "{change}: {job}");
    }
    let none = json!({"range": ["10.0.0.0/30"], "ports": "80", "offline": true, "shard": "9/9", "seed": 7});
    let plan = s.call("scan.plan", none).await.json();
    assert_eq!((&plan["probes"], &plan["admitted"]), (&json!("0"), &json!(false)), "{plan}");
}

#[tokio::test(flavor = "multi_thread")]
async fn files_and_rotation_go_where_the_server_says() {
    let s = Server::offline().await;
    let mut input = scan();
    input["offline"] = json!(true);
    input["rotate"] = json!("hourly");
    assert!(s.call("scan.run", input.clone()).await.body.contains("rotation needs a file"));
    input["output-format"] = json!("binary");
    input.as_object_mut().unwrap().remove("rotate");
    let job = s.call("scan.run", input).await.json()["job"].clone();
    assert!(job["artifacts"].as_array().unwrap().contains(&json!("scan.binary")), "{job}");
    let empty = s.call("results.convert", json!({"job": job["id"]})).await;
    assert!(empty.status == 409 && empty.body.contains("nothing answered"), "{empty:?}");
    // The file an earlier, real scan wrote.
    let file = s.engine.store.get(job["id"].as_str().unwrap()).unwrap().work().join("scan.binary");
    let genuine = std::fs::read(common::root().join("tests/fixtures/lab.scan")).unwrap();
    std::fs::write(file, &genuine).unwrap();
    let convert = async |input: Value| s.call("results.convert", input).await.json();
    let xml = convert(json!({"job": job["id"], "output-format": "xml"})).await;
    assert!(
        xml["name"] == "converted.xml" && xml["content"].as_str().unwrap().contains("172.30.77.10"),
        "{xml}"
    );
    let lines = convert(json!({"data": BASE64.encode(&genuine)})).await;
    let found: Vec<Value> =
        lines["content"].as_str().unwrap().lines().filter_map(masscand::masscan::record).collect();
    let mut open: Vec<(&str, u64)> = found
        .iter()
        .filter(|r| r["kind"] == "status")
        .map(|r| (r["ip"].as_str().unwrap(), r["port"].as_u64().unwrap()))
        .collect();
    open.sort_unstable();
    assert_eq!(open, [("172.30.77.10", 80), ("172.30.77.10", 8080), ("172.30.77.11", 80)]);
    assert!(found.iter().any(|r| r["kind"] == "banner"), "{lines}");
    let kept =
        s.call("jobs.artifact", json!({"job": job["id"], "name": "scan.binary"})).await.json();
    assert_eq!((&kept["encoding"], &kept["size"]), (&json!("base64"), &json!(genuine.len())));
}

#[tokio::test(flavor = "multi_thread")]
async fn saved_results_are_converted_only_when_they_are_masscan_s() {
    let s = Server::offline().await;
    let id = s
        .call(
            "scan.run",
            json!({"range": ["10.0.0.0/30"], "ports": "80", "offline": true, "wait": 0}),
        )
        .await
        .json()["job"]["id"]
        .clone();
    for (input, code) in [
        (json!({"data": BASE64.encode("not a scan")}), "invalid_input"),
        (json!({"data": "***"}), "invalid_input"),
        (json!({}), "invalid_input"),
        (json!({"job": id}), "conflict"),
        (json!({"job": "20200101000000-000000000000"}), "not_found"),
    ] {
        assert_eq!(s.call("results.convert", input.clone()).await.code(), code, "{input}");
    }
    let parsed =
        s.call("system.capture_parse", json!({"data": BASE64.encode("not a capture")})).await;
    assert_eq!(parsed.status, 200, "{parsed:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn without_a_masscan_only_the_server_s_own_operations_work() {
    let dir = Dir::new();
    let e = engine(&dir, PathBuf::from("/no/such/masscan"), policy(&["10.0.0.0/24"])).await;
    let status = e.call("system.status", json!({}), "test", None).await.unwrap();
    assert!(status["missing"][0].as_str().unwrap().contains("/no/such/masscan"));
    assert_eq!(status["masscan"], Value::Null);
    assert_eq!(
        e.call("scan.plan", scan(), "test", None).await.unwrap_err().code.name(),
        "prerequisite_missing"
    );
    let blocked = e.operations().iter().filter(|o| o["available"] == false).count();
    assert!(blocked > 5 && blocked < e.operations().len());
    assert!(e.call("config.parse", json!({"text": "rate = 1"}), "test", None).await.is_ok());

    let dir = Dir::new();
    let old = dir.fake("");
    let text = std::fs::read_to_string(&old)
        .unwrap()
        .replace("--echo) ", "--echo) echo 'CONF: unknown config option: output-flush=true' >&2; ");
    std::fs::write(&old, text).unwrap();
    let e = engine(&dir, old, policy(&[])).await;
    assert!(
        e.operations().iter().any(|o| o["blocked"].as_str().is_some_and(|b| b.contains("too old")))
    );

    let dir = Dir::new();
    let e = engine(&dir, PathBuf::from("/bin/echo"), policy(&[])).await;
    assert!(
        e.operations()
            .iter()
            .any(|o| o["blocked"].as_str().is_some_and(|b| b.contains("not a masscan")))
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_failed_scan_says_why() {
    let none = |_: &mut masscand::policy::Policy| {};
    let r = ends("echo 'FAIL: permission denied' >&2; exit 1", none, scan()).await;
    assert_eq!(r["job"]["state"], "failed");
    assert!(r["job"]["reason"].as_str().unwrap().starts_with("prerequisite_missing"), "{r}");
    let r = ends("printf 'ERROR: no route\\r\\n' >&2; exit 0", none, scan()).await;
    assert!(
        r["job"]["reason"].as_str().unwrap().contains("no route"),
        "an error with exit status 0 is an error: {r}"
    );
    let r = ends("exit 3", none, scan()).await;
    assert!(r["job"]["reason"].as_str().unwrap().contains("exit status: 3"), "{r}");
    assert_eq!(r["job"]["partial"], true);
}

#[tokio::test(flavor = "multi_thread")]
async fn records_are_read_as_they_come_and_paged() {
    let dir = Dir::new();
    let line = r#"{"ip":"10.0.0.IP","timestamp":"1700000000","port":80,"proto":"tcp","rec_type":"status","data":{"status":"open","reason":"syn-ack","ttl":64}}"#;
    let script = format!(
        "for i in 1 2 3; do echo '{line}' | sed s/IP/$i/; done; echo; echo odd line; exit 0"
    );
    let s = Server::start(dir.fake(&script), policy(&["10.0.0.0/24"])).await;
    let r = s.call("scan.run", scan()).await.json();
    assert_eq!((r["records"].as_array().unwrap().len(), &r["job"]["records"]), (3, &json!(3)));
    let id = &r["job"]["id"];
    let page = s.call("jobs.results", json!({"job": id, "limit": 2})).await.json();
    assert_eq!(
        (page["records"].as_array().unwrap().len(), &page["total"], &page["next"]),
        (2, &json!(3), &json!(2))
    );
    let page = s.call("jobs.results", json!({"job": id, "ip": "10.0.0.2"})).await.json();
    assert_eq!((&page["records"][0]["ip"], &page["total"]), (&json!("10.0.0.2"), &json!(1)));
    assert_eq!(s.call("jobs.results", json!({"job": id, "port": 81})).await.json()["total"], 0);
    let one = json!({"job": id, "port": 80, "offset": 1, "limit": 1});
    let page = s.call("jobs.results", one).await.json();
    let ips: Vec<_> = page["records"].as_array().unwrap().iter().map(|r| &r["ip"]).collect();
    assert_eq!((ips, &page["total"]), (vec![&json!("10.0.0.2")], &json!(3)), "{page}");
    let events = s.call("jobs.stream", json!({"job": id})).await.events();
    assert!(events.iter().any(|(k, e)| k == "log" && e["data"]["line"] == "odd line"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_scan_that_will_not_stop_is_stopped() {
    let stubborn = "trap '' INT; while :; do sleep 0.2; done";
    let started = Instant::now();
    let mut input = scan();
    input["deadline-seconds"] = json!(1);
    let r = ends(stubborn, |_| {}, input).await;
    assert_eq!(
        (&r["job"]["state"], &r["job"]["reason"]),
        (&json!("interrupted"), &json!("the deadline passed"))
    );
    assert!(started.elapsed() < Duration::from_secs(20));
    let r = ends("while :; do echo a line of output; done", |p| p.max_output = 4096, scan()).await;
    assert_eq!(r["job"]["state"], "interrupted");
    assert!(r["job"]["reason"].as_str().unwrap().contains("4096 bytes"));
    let r = ends(
        "dd if=/dev/zero of=big bs=9000 count=1 2>/dev/null; echo x >&2; sleep 9",
        |p| p.max_output = 4096,
        scan(),
    )
    .await;
    assert_eq!(r["job"]["state"], "interrupted", "files count as output too");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_queued_job_can_be_cancelled_and_closing_leaves_nothing_running() {
    let dir = Dir::new();
    let mut p = policy(&["10.0.0.0/24"]);
    p.max_jobs = 1;
    let s = Server::start(dir.fake("sleep 60"), p).await;
    let start =
        async || s.call("scan.start", scan()).await.json()["id"].as_str().unwrap().to_owned();
    let first = start().await;
    s.until(&first, "running").await;
    let second = start().await;
    let view = s.call("jobs.cancel", json!({"job": second})).await.json();
    assert_eq!(view["reason"], "cancelled before it started");
    let third = start().await;
    tokio::time::timeout(Duration::from_secs(20), s.engine.close()).await.unwrap();
    // Nobody cancelled these two; the server went away, and their callers can tell.
    for (job, reason) in
        [(&first, "the server was stopped"), (&third, "the server was stopped before it started")]
    {
        let view = s.call("jobs.get", json!({"job": job})).await.json();
        assert_eq!((&view["state"], &view["reason"]), (&json!("interrupted"), &json!(reason)));
    }
    let late = s.call("scan.start", scan()).await;
    assert_eq!((late.status, &late.json()["error"]["code"]), (503, &json!("prerequisite_missing")));
    assert_eq!(
        s.raw("GET", "/readyz", &[], "").await.status,
        503,
        "nothing more should be sent here"
    );
}

/// The scope is checked again right before the start, on what masscan would really probe.
#[tokio::test(flavor = "multi_thread")]
async fn a_scope_that_changed_after_the_plan_stops_the_scan() {
    let dir = Dir::new();
    let fake = dir.fake("touch ../ran; exit 0");
    let text = std::fs::read_to_string(&fake)
        .unwrap()
        .replace("echo \"10.0.0.0/30\"", "echo \"10.9.0.0/30\"");
    std::fs::write(&fake, text).unwrap();
    let e = engine(&dir, fake, policy(&["10.0.0.0/24"])).await;
    let r = e.call("scan.run", scan(), "test", None).await.unwrap();
    assert!(r["job"]["reason"].as_str().unwrap().starts_with("scope_denied"), "{r}");
    let job = e.store.get(r["job"]["id"].as_str().unwrap()).unwrap();
    assert!(!job.dir.join("ran").exists(), "masscan was not started");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_masscan_that_answers_oddly_is_a_fault_not_an_answer() {
    let dir = Dir::new();
    let fake = dir.fake("case \"$last\" in --iflist|--benchmark) echo 'FAIL: odd' >&2; exit 7;; if) echo checked;; esac");
    let e = engine(&dir, fake, policy(&["10.0.0.0/24"])).await;
    let fault = e.call("system.adapters", json!({}), "test", None).await.unwrap_err();
    assert_eq!((fault.code.name(), fault.details[0].as_str()), ("failed", "FAIL: odd"));
    for input in [json!({"adapter": "eth0"}), json!({})] {
        let checked = e.call("system.adapter_check", input, "test", None).await.unwrap();
        assert_eq!(checked["text"], "checked\n");
    }
    let said = masscand::masscan::Masscan::probe(&dir.fake("")).await.unwrap();
    let slow = masscand::masscan::Masscan { path: dir.fake("sleep 9"), ..said };
    let fault = slow.ask(&["x".into()], &dir.0, 10, 1).await.unwrap_err();
    assert!(fault.message.contains("within 1 s"));
}

#[tokio::test(flavor = "multi_thread")]
async fn adapters_are_read_from_what_masscan_prints() {
    let dir = Dir::new();
    let list = "printf ' 0  eth0 \\t(No description available)\\n 1  any \\t(All (of them))\\n\\n' >&2; exit 0";
    let e = engine(&dir, dir.fake(list), policy(&[])).await;
    let found = e.call("system.adapters", json!({}), "test", None).await.unwrap();
    assert_eq!(
        found["adapters"],
        json!([
            {"index": 0, "name": "eth0", "description": "No description available"},
            {"index": 1, "name": "any", "description": "All (of them)"},
        ])
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn what_masscan_refuses_is_the_caller_s_fault_and_a_broken_answer_is_ours() {
    let s = Server::offline().await;
    let r = s.call("scan.plan", json!({"range": ["10.0.0.0/30"], "ports": "99999"})).await;
    assert_eq!((r.status, r.code().as_str()), (400, "invalid_input"));
    assert!(r.body.contains("bad target port"), "{r:?}");
    let mut input = scan();
    input["offline"] = json!(true);
    let id = s.call("scan.run", input).await.json()["job"]["id"].as_str().unwrap().to_owned();
    std::fs::write(s.engine.store.get(&id).unwrap().dir.join("records.ndjson"), "{\"x\":1}\n")
        .unwrap();
    let r = s.call("jobs.results", json!({"job": id})).await;
    assert_eq!(
        (r.status, r.code().as_str()),
        (500, "internal"),
        "an answer that breaks the contract is never sent"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stream_says_what_it_no_longer_has() {
    let dir = Dir::new();
    let s = Server::start(
        dir.fake("i=0; while [ $i -lt 10050 ]; do echo \"line $i\"; i=$((i+1)); done; exit 0"),
        policy(&["10.0.0.0/24"]),
    )
    .await;
    let id = s.call("scan.run", scan()).await.json()["job"]["id"].as_str().unwrap().to_owned();
    let events = s.call("jobs.stream", json!({"job": id})).await.events();
    assert_eq!(
        (events[0].0.as_str(), events[0].1["data"]["events"].as_u64()),
        ("missed", Some(53))
    );
    assert_eq!(events.len(), masscand::jobs::KEPT_EVENTS + 2);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_job_whose_directory_vanished_still_ends() {
    let dir = Dir::new();
    let e =
        engine(&dir, dir.fake("rm -rf \"$(dirname \"$PWD\")\"; exit 0"), policy(&["10.0.0.0/24"]))
            .await;
    let r = e.call("scan.run", scan(), "test", None).await.unwrap();
    assert_eq!(r["job"]["state"], "succeeded");
    let events = e.store.get(r["job"]["id"].as_str().unwrap()).unwrap();
    tokio::time::timeout(Duration::from_secs(5), async {
        while !events.events(0, 100).0.iter().any(|e| e.to_string().contains("could not be saved"))
        {
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_script_without_a_lua_library_is_a_missing_prerequisite() {
    let dir = Dir::new();
    let fake = dir.fake("");
    let text = std::fs::read_to_string(&fake).unwrap().replace("--echo) ", "--echo) grep -q script \"$2\" 2>/dev/null && { echo 'liblua: failed to load Lua shared library' >&2; kill -SEGV $$; }; ");
    std::fs::write(&fake, text).unwrap();
    let mut p = policy(&[]);
    p.allow_scripts = true;
    let e = engine(&dir, fake, p).await;
    let fault = e
        .call(
            "scan.plan",
            json!({"range": ["10.0.0.0/30"], "ports": "80", "script": "-- x"}),
            "test",
            None,
        )
        .await
        .unwrap_err();
    assert_eq!(fault.code.name(), "prerequisite_missing", "{fault:?}");
}

/// What masscan says of itself and of targets, and what the contract says of itself, each asked the
/// way a program would, with an answer known beforehand.
#[tokio::test(flavor = "multi_thread")]
async fn small_questions_have_known_answers() {
    let s = Server::offline().await;
    let ask = async |id: &str, input: Value| s.call(id, input).await.json();
    let two = json!({"range": ["10.0.0.4-10.0.0.9", "10.0.0.8/30"], "exclude": ["10.0.0.6"]});
    let merged = ask("targets.ranges", two.clone()).await;
    assert_eq!(merged["ranges"], json!(["10.0.0.4/31", "10.0.0.7-10.0.0.11"]), "{merged}");
    let blocks = ask("targets.cidr", two).await;
    assert_eq!(blocks["ranges"], json!(["10.0.0.4/31", "10.0.0.7/32", "10.0.0.8/30"]), "{blocks}");
    let version = ask("system.version", json!({})).await;
    assert!(version.to_string().contains("1.3.9"), "{version}");
    let told = ask("contract.operations", json!({})).await;
    let c = masscand::contract::Contract::get();
    let ids: Vec<&str> =
        told["operations"].as_array().unwrap().iter().map(|o| o["id"].as_str().unwrap()).collect();
    assert_eq!(ids, c.operations.iter().map(|o| o.id.as_str()).collect::<Vec<_>>());
    assert_eq!(told["fingerprint"], json!(c.fingerprint));
}
