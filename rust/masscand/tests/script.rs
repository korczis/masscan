//! Scripts: what they can do, what they cannot, and how they end.

mod common;

use common::{Dir, Server, engine, policy, real, root};
use masscand::contract::Contract;
use masscand::engine::Engine;
use masscand::script::{LIBRARY, check, definitions, functions, library};
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::sync::Arc;
use std::time::{Duration, Instant};

async fn offline(dir: &Dir) -> Arc<Engine> {
    engine(dir, real(), policy(&[])).await
}

async fn ran(e: &Arc<Engine>, source: &str, params: Value) -> Value {
    let input = json!({"source": source, "params": params, "deadline-seconds": 60});
    e.call("script.run", input, "test", None).await.unwrap()
}

#[tokio::test(flavor = "multi_thread")]
async fn a_script_calls_operations_and_answers_with_its_value() {
    let dir = Dir::new();
    let e = offline(&dir).await;
    let source = "
        let plan = scan_plan(#{ range: params.range, ports: \"80\", rate: 50, adapter_port: [\"40000\"] });
        print(`${plan.probes} probes`);
        debug(plan.rate);
        sleep(1);
        sleep(-1);
        system_status();
        #{ probes: plan.probes, nothing: (), list: [1, 2.5, 'c', true] }";
    let done = ran(&e, source, json!({"range": ["10.0.0.0/30"]})).await;
    assert_eq!((&done["state"], &done["error"]), (&json!("succeeded"), &json!(null)), "{done}");
    assert_eq!(done["value"], json!({"probes": "4", "nothing": null, "list": [1, 2.5, "c", true]}));
    assert_eq!(done["output"][0], "4 probes");
    assert!(done["output"][1].as_str().unwrap().starts_with("4:9: 50"), "{done}");
    let calls: Vec<_> = done["calls"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["operation"].as_str().unwrap())
        .collect();
    assert_eq!(calls, ["scan.plan", "system.status"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_refusal_can_be_caught_and_says_what_every_surface_says() {
    let dir = Dir::new();
    let e = offline(&dir).await;
    let caught = "let code = (); try { jobs_get(#{ job: \"0000000000000000\" }); } catch (e) { code = e.code; } code";
    let done = ran(&e, caught, json!({})).await;
    assert_eq!(done["calls"][0]["ok"], false, "{done}");
    assert_eq!(done["value"], done["calls"][0]["error"]);

    let done =
        ran(&e, "let x = 1;\nscan_plan(#{ range: [\"10.0.0.0/30\"], rats: 5 })", json!({})).await;
    assert_eq!(
        (&done["state"], &done["error"]["code"], &done["error"]["line"]),
        (&json!("failed"), &json!("invalid_input"), &json!(2))
    );
    assert!(done["error"]["message"].as_str().unwrap().contains("rats"), "{done}");
    for (source, says) in
        [("throw \"enough\"", "enough"), ("no_such()", "no_such"), ("[1][5]", "Array")]
    {
        let done = ran(&e, source, json!({})).await;
        assert_eq!(
            (&done["state"], &done["error"]["code"]),
            (&json!("failed"), &json!(null)),
            "{done}"
        );
        assert!(done["error"]["message"].as_str().unwrap().contains(says), "{done}");
    }
    let fault =
        e.call("script.run", json!({"source": "let x = ;"}), "test", None).await.unwrap_err();
    assert_eq!(fault.code.name(), "invalid_input");
    assert!(fault.details[0].starts_with("1:9: "), "{fault:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_script_holds_no_right_its_caller_has_not() {
    let dir = Dir::new();
    let e = offline(&dir).await;
    let scan = "scan_run(#{ range: [\"10.0.0.0/30\"], ports: \"80\" })";
    let done = ran(&e, scan, json!({})).await;
    assert_eq!(done["error"]["code"], "scope_denied", "{done}");
    assert!(e.store.list().is_empty(), "nothing was started");
    // The language alone reaches neither a file, nor a clock, nor another script, nor itself.
    for source in ["import \"x\" as x;", "eval(\"1\")"] {
        assert!(
            e.call("script.run", json!({"source": source}), "test", None).await.is_err(),
            "{source}"
        );
    }
    for source in ["timestamp()", "open_file(\"/etc/passwd\")", "script_run(#{ source: \"1\" })"] {
        assert_eq!(ran(&e, source, json!({})).await["state"], "failed", "{source}");
    }
    assert_eq!(
        ran(&e, "params.x = 1", json!({"x": 0})).await["state"],
        "failed",
        "params are constant"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_script_ends_at_its_limits() {
    let dir = Dir::new();
    let e = offline(&dir).await;
    for source in [
        "let s = \"x\"; loop { s += s; }",
        "let a = [1]; loop { a += a; }",
        "fn f(n) { f(n + 1) } f(0)",
        "for i in 0..2000 { targets_cidr(#{ range: [\"10.0.0.1\"] }); }",
    ] {
        let done = ran(&e, source, json!({})).await;
        assert_eq!(done["state"], "failed", "{source}: {}", done["error"]);
        assert!(done["calls"].as_array().unwrap().len() <= 1000);
    }
    let done = ran(&e, "for i in 0..2000 { print(\"0123456789\".pad_and_print()); } fn pad_and_print() { let s = this; s.pad(1000, \" \"); s }", json!({})).await;
    assert_eq!(
        (&done["state"], &done["truncated"]),
        (&json!("succeeded"), &json!(true)),
        "{}",
        done["error"]
    );
    assert!(done["output"].as_array().unwrap().len() < 1100);

    let wait =
        json!({"source": "try { sleep(60000) } catch { } print(\"never\")", "deadline-seconds": 1});
    let spin = json!({"source": "try { loop { } } catch { }", "deadline-seconds": 1});
    let long = "#{ range: [\"10.0.0.0/24\"], ports: \"80\", offline: true, rate: 50, wait: 0 }";
    let scan = json!({"source": format!("try {{ scan_run({long}) }} catch {{ }} print(\"never\")"), "deadline-seconds": 1});
    for input in [wait, spin, scan] {
        let began = Instant::now();
        let done = e.call("script.run", input, "test", None).await.unwrap();
        assert_eq!(
            (&done["state"], &done["output"]),
            (&json!("interrupted"), &json!([])),
            "{done}"
        );
        assert!(began.elapsed() < Duration::from_secs(20));
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_script_nobody_waits_for_ends() {
    let dir = Dir::new();
    let e = offline(&dir).await;
    let all = e.scripts.available_permits();
    for source in ["sleep(60000)", "loop { }"] {
        let call = e.call("script.run", json!({"source": source}), "test", None);
        assert!(tokio::time::timeout(Duration::from_millis(300), call).await.is_err());
        tokio::time::timeout(Duration::from_secs(20), async {
            while e.scripts.available_permits() < all {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .expect(source);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stream_shows_a_script_at_work() {
    let s = Server::offline().await;
    let source = "print(\"one\"); targets_cidr(#{ range: [\"10.0.0.0/31\"] }).ranges";
    let events = s.call("script.stream", json!({"source": source})).await.events();
    let kinds: Vec<&str> = events.iter().map(|(kind, _)| kind.as_str()).collect();
    assert_eq!(kinds, ["print", "call", "done"], "{events:?}");
    assert_eq!((&events[0].1["seq"], &events[0].1["data"]["text"]), (&json!(1), &json!("one")));
    assert_eq!(events[1].1["data"]["operation"], "targets.cidr");
    assert_eq!(events[2].1["value"], json!(["10.0.0.0/31"]));
}

#[test]
fn a_check_finds_what_would_only_fail_at_run_time() {
    let c = Contract::get();
    let source = "
fn mine(x) { scan_plan(#{ rnage: x, adapter_port: [] }) }
mine(1);
nobody_has(2);
let f = Fn(\"mine\");
scan_run(params);
print([1, 2].len() + 1);
sleep(5);";
    let found = check(c, source);
    assert_eq!(found["valid"], true);
    let said: Vec<(i64, &str)> = found["findings"]
        .as_array()
        .unwrap()
        .iter()
        .map(|f| (f["line"].as_i64().unwrap(), f["message"].as_str().unwrap()))
        .collect();
    assert_eq!(
        said.iter().copied().collect::<BTreeSet<_>>(),
        BTreeSet::from([(2, "scan_plan takes no rnage"), (4, "there is no function nobody_has")])
    );
    assert_eq!(
        found["operations"],
        json!([{"id": "scan.plan", "effect": "process"}, {"id": "scan.run", "effect": "network"}])
    );
    let broken = check(c, "let a = 1;\nlet = 2;");
    assert_eq!(
        (&broken["valid"], &broken["findings"][0]["severity"], &broken["findings"][0]["line"]),
        (&json!(false), &json!("error"), &json!(2))
    );
}

#[test]
fn every_operation_is_a_function() {
    let c = Contract::get();
    let all = functions(c);
    let named: BTreeSet<&str> = all.iter().filter_map(|f| f["operation"].as_str()).collect();
    let left: Vec<&str> =
        c.operations.iter().map(|o| o.id.as_str()).filter(|o| !named.contains(o)).collect();
    assert_eq!(left, ["script.run", "script.stream"], "a script does not start another");
    let plan = all.iter().find(|f| f["name"] == "scan_plan").unwrap();
    let rate = plan["inputs"].as_array().unwrap().iter().find(|i| i["name"] == "rate").unwrap();
    assert_eq!((&rate["type"], &rate["required"]), (&json!("number"), &json!(false)));
    assert!(!rate["description"].as_str().unwrap().is_empty());
    let text = definitions(c);
    assert!(
        text.contains("\nfn scan_plan(input: Map);\n") && text.contains("\nfn sleep(ms: int);\n")
    );
    assert!(text.contains("/// Required: job"), "{text}");
}

#[tokio::test(flavor = "multi_thread")]
async fn every_script_of_the_library_runs() {
    let files = std::fs::read_dir(root().join("examples/scripts")).unwrap();
    let files: BTreeSet<String> = files
        .map(|f| f.unwrap().file_name().into_string().unwrap())
        .filter(|f| f.ends_with(".rhai"))
        .collect();
    assert_eq!(files, LIBRARY.iter().map(|(name, _)| format!("{name}.rhai")).collect());
    let dir = Dir::new();
    let e = offline(&dir).await;
    for script in library() {
        let (name, source) = (&script["name"], script["source"].as_str().unwrap());
        assert!(
            script["title"].as_str().unwrap().len() > 5
                && script["summary"].as_str().unwrap().len() > 20,
            "{name}"
        );
        assert!(!script["params"].as_object().unwrap().is_empty(), "{name} says what it takes");
        let checked = check(Contract::get(), source);
        assert_eq!((&checked["valid"], &checked["findings"]), (&json!(true), &json!([])), "{name}");
        let done = ran(&e, source, script["params"].clone()).await;
        assert_eq!(done["state"], "succeeded", "{name}: {}", done["error"]);
        assert!(!done["value"].is_null(), "{name}");
    }
    let listed = e.call("script.library", json!({}), "test", None).await.unwrap();
    let known = e.call("script.functions", json!({}), "test", None).await.unwrap();
    let checked = e.call("script.check", json!({"source": "1"}), "test", None).await.unwrap();
    assert_eq!(listed["scripts"].as_array().unwrap().len(), LIBRARY.len());
    assert!(known["functions"].as_array().unwrap().len() > 30);
    assert_eq!(checked, json!({"valid": true, "findings": [], "operations": []}));
}
