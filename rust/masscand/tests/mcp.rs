//! MCP in both generations, over HTTP and over standard input and output.

mod common;

use common::{Dir, Server, engine, policy, real};
use masscand::contract::Contract;
use masscand::mcp::{LEGACY, MODERN, stdio};
use serde_json::{Value, json};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, duplex, split};

fn modern(method: &str, params: Value) -> Value {
    let mut params = params;
    params["_meta"]["io.modelcontextprotocol/protocolVersion"] = json!(MODERN);
    json!({"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
}

fn legacy(method: &str, params: Value) -> Value {
    json!({"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
}

async fn ask(s: &Server, method: &str, params: Value) -> Value {
    let name = params["name"].as_str().or(params["uri"].as_str()).unwrap_or_default().to_owned();
    let headers =
        [("MCP-Protocol-Version", MODERN), ("Mcp-Method", method), ("Mcp-Name", name.as_str())];
    s.mcp(&headers, &modern(method, params)).await.json()
}

#[tokio::test(flavor = "multi_thread")]
async fn the_current_revision_is_answered_statelessly() {
    let s = Server::offline().await;
    let found = &ask(&s, "server/discover", json!({})).await["result"];
    assert_eq!(
        (&found["resultType"], &found["supportedVersions"][0]),
        (&json!("complete"), &json!(MODERN))
    );
    assert_eq!(found["_meta"]["io.modelcontextprotocol/serverInfo"]["name"], "masscand");
    let listed = &ask(&s, "tools/list", json!({})).await["result"];
    assert_eq!(listed["tools"].as_array().unwrap().len(), Contract::get().operations.len());
    assert_eq!(listed["cacheScope"], "public");
    let called = &ask(
        &s,
        "tools/call",
        json!({"name": "masscan_targets_cidr", "arguments": {"range": ["10.0.0.0/30"]}}),
    )
    .await["result"];
    assert_eq!(
        (&called["isError"], &called["structuredContent"]),
        (&json!(false), &json!({"ranges": ["10.0.0.0/30"]}))
    );
    let text: Value = serde_json::from_str(called["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(text, called["structuredContent"], "the text says the same");
}

#[tokio::test(flavor = "multi_thread")]
async fn readable_operations_are_resources_too() {
    let s = Server::offline().await;
    let listed = ask(&s, "resources/list", json!({})).await["result"]["resources"]
        .as_array()
        .unwrap()
        .clone();
    assert!(listed.len() > 3);
    for r in listed {
        let read = ask(&s, "resources/read", json!({"uri": r["uri"]})).await;
        let text: Value =
            serde_json::from_str(read["result"]["contents"][0]["text"].as_str().unwrap()).unwrap();
        assert!(text.get("error").is_none(), "{text}");
        assert_eq!(read["result"]["cacheScope"], "private");
    }
    let old = s
        .mcp(&[], &legacy("resources/read", json!({"uri": "masscan://system/status"})))
        .await
        .json();
    assert!(old["result"].get("ttlMs").is_none() && old["result"].get("resultType").is_none());
    assert_eq!(
        ask(&s, "resources/read", json!({"uri": "masscan://no/such"})).await["error"]["code"],
        -32602
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_handshake_revisions_still_work() {
    let s = Server::offline().await;
    for version in LEGACY {
        let r = s.mcp(&[], &legacy("initialize", json!({"protocolVersion": version}))).await.json();
        assert_eq!(r["result"]["protocolVersion"], version);
        let headers = [("MCP-Protocol-Version", version)];
        assert!(
            s.mcp(&headers, &legacy("tools/list", json!({}))).await.json()["result"]["tools"]
                .is_array()
        );
    }
    let r =
        s.mcp(&[], &legacy("initialize", json!({"protocolVersion": "1999-01-01"}))).await.json();
    assert_eq!(r["result"]["protocolVersion"], LEGACY[0], "the server offers its own");
    assert_eq!(s.mcp(&[], &legacy("ping", json!({}))).await.json()["result"], json!({}));
    let told = s.mcp(&[], &json!({"jsonrpc": "2.0", "method": "notifications/initialized"})).await;
    assert_eq!((told.status, told.body.as_str()), (202, ""));
}

#[tokio::test(flavor = "multi_thread")]
async fn what_does_not_fit_the_protocol_is_refused_with_its_code() {
    let s = Server::offline().await;
    let list = modern("tools/list", json!({}));
    let call = modern("tools/call", json!({"name": "masscan_jobs_list"}));
    let version = ("MCP-Protocol-Version", MODERN);
    let mut future = list.clone();
    future["params"]["_meta"]["io.modelcontextprotocol/protocolVersion"] = json!("2099-01-01");
    type Case<'a> = (&'a str, Vec<(&'a str, &'a str)>, Value, u16, i64);
    let cases: Vec<Case> = vec![
        ("no method header", vec![version], list.clone(), 400, -32020),
        ("no version header", vec![("Mcp-Method", "tools/list")], list.clone(), 400, -32020),
        ("another method", vec![version, ("Mcp-Method", "tools/call")], list, 400, -32020),
        (
            "another tool",
            vec![version, ("Mcp-Method", "tools/call"), ("Mcp-Name", "masscan_scan_run")],
            call,
            400,
            -32020,
        ),
        (
            "a version to come",
            vec![("MCP-Protocol-Version", "2099-01-01"), ("Mcp-Method", "tools/list")],
            future,
            400,
            -32022,
        ),
        (
            "an unknown header version",
            vec![("MCP-Protocol-Version", "2000-01-01")],
            legacy("tools/list", json!({})),
            400,
            -32022,
        ),
        ("no such method", vec![], legacy("tools/fly", json!({})), 404, -32601),
        (
            "discover without the new revision",
            vec![],
            legacy("server/discover", json!({})),
            404,
            -32601,
        ),
        ("no such tool", vec![], legacy("tools/call", json!({"name": "rm"})), 200, -32602),
        ("not a request", vec![], json!({"id": 1}), 400, -32600),
        ("a batch", vec![], json!([legacy("ping", json!({}))]), 400, -32600),
    ];
    for (about, headers, message, status, code) in cases {
        let r = s.mcp(&headers, &message).await;
        assert_eq!(
            (r.status, r.json()["error"]["code"].as_i64()),
            (status, Some(code)),
            "{about}: {r:?}"
        );
    }
    let r = s.raw("POST", "/mcp", &[("Content-Type", "application/json")], "{").await;
    assert_eq!((r.status, r.json()["error"]["code"].as_i64()), (400, Some(-32700)));
    assert_eq!(s.raw("GET", "/mcp", &[], "").await.status, 405);
    let foreign = s.mcp(&[("Origin", "http://evil.example")], &legacy("ping", json!({}))).await;
    assert_eq!(foreign.status, 403);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_tool_refuses_in_words_the_model_can_read() {
    let s = Server::offline().await;
    let scan = json!({"name": "masscan_scan_start", "arguments": {"range": ["10.0.0.0/30"], "ports": "80"}});
    let r = ask(&s, "tools/call", scan).await;
    assert_eq!(r["result"]["isError"], true);
    assert!(r["result"].get("structuredContent").is_none());
    assert!(r["result"]["content"][0]["text"].as_str().unwrap().contains("scope_denied"));
}

#[tokio::test(flavor = "multi_thread")]
async fn progress_is_streamed_when_it_is_asked_for() {
    let s = Server::offline().await;
    let arguments = json!({"range": ["10.0.0.0/30"], "ports": "80", "offline": true, "wait": 0});
    let mut params = json!({"name": "masscan_scan_stream", "arguments": arguments});
    let plain = s.mcp(&[], &legacy("tools/call", params.clone())).await;
    assert_eq!(plain.header("content-type"), Some("application/json"));
    assert_eq!(plain.json()["result"]["structuredContent"]["job"]["state"], "succeeded");
    params["_meta"] = json!({"progressToken": "t"});
    let r = s.mcp(&[], &legacy("tools/call", params.clone())).await;
    assert_eq!(r.header("content-type"), Some("text/event-stream"));
    let events = r.events();
    let (last, told) = events.split_last().unwrap();
    assert_eq!(last.1["result"]["structuredContent"]["job"]["state"], "succeeded");
    assert!(told.len() > 3);
    let steps: Vec<u64> =
        told.iter().map(|(_, e)| e["params"]["progress"].as_u64().unwrap()).collect();
    assert!(steps.is_sorted() && told.iter().all(|(_, e)| e["params"]["progressToken"] == "t"));
    params["arguments"]["offline"] = json!(false);
    let r = s.mcp(&[], &legacy("tools/call", params)).await;
    assert_eq!(r.events()[0].1["result"]["isError"], true);
}

#[tokio::test(flavor = "multi_thread")]
async fn over_standard_streams_requests_run_side_by_side_and_can_be_cancelled() {
    let dir = Dir::new();
    let engine = engine(&dir, real(), policy(&[])).await;
    let (ours, theirs) = duplex(1 << 20);
    let (input, output) = split(theirs);
    let serving = tokio::spawn(stdio(engine.clone(), input, output));
    let (read, mut write) = split(ours);
    let mut lines = BufReader::new(read).lines();
    let scan = json!({"range": ["10.0.0.0/30"], "ports": "80", "offline": true, "wait": 30});
    let slow = json!({"jsonrpc": "2.0", "id": "slow", "method": "tools/call", "params": {"name": "masscan_scan_stream", "arguments": scan, "_meta": {"progressToken": 7}}});
    let told = json!({"jsonrpc": "2.0", "method": "notifications/initialized"});
    write.write_all(format!("{slow}\n\n{told}\nnonsense\n").as_bytes()).await.unwrap();
    let mut next = async || -> Value {
        let line = tokio::time::timeout(Duration::from_secs(20), lines.next_line()).await;
        serde_json::from_str(&line.expect("a message within 20 s").unwrap().unwrap()).unwrap()
    };
    let (mut refused, mut running) = (false, false);
    while !(refused && running) {
        let m = next().await;
        refused |= m["error"]["code"] == -32600;
        running |= m["params"]["message"].as_str().is_some_and(|t| t.contains("\"running\""));
    }
    write.write_all(format!("{}\n", legacy("ping", json!({}))).as_bytes()).await.unwrap();
    while next().await["id"] != 1 {}
    let stop = json!({"jsonrpc": "2.0", "method": "notifications/cancelled", "params": {"requestId": "slow"}});
    write.write_all(format!("{stop}\n").as_bytes()).await.unwrap();
    let job = engine.store.list()[0].clone();
    tokio::time::timeout(Duration::from_secs(20), job.wait(u64::MAX)).await.unwrap();
    assert_eq!(job.state(), "cancelled");
    write.write_all(format!("{}\n", legacy("tools/fly", json!({}))).as_bytes()).await.unwrap();
    while next().await["error"]["code"] != -32601 {}
    write.shutdown().await.unwrap();
    tokio::time::timeout(Duration::from_secs(5), serving).await.unwrap().unwrap().unwrap();
}

#[tokio::test(flavor = "multi_thread")]
async fn streams_are_held_open_only_so_many_at_once_and_refused_before_their_call() {
    let s = Server::offline().await;
    let held: Vec<_> =
        (0..masscand::engine::STREAMS).map(|_| s.engine.open_stream().unwrap()).collect();
    let scan = json!({"range": ["10.0.0.0/30"], "ports": "80", "offline": true, "rate": 1000});
    let json = ("Content-Type", "application/json");
    let events = ("Accept", "text/event-stream");
    let api = s.raw("POST", "/api/v1/scans/stream", &[json, events], &scan.to_string()).await;
    assert_eq!(api.status, 503, "{api:?}");
    assert!(api.body.contains("64 streams are open"), "{}", api.body);
    // A request with a progress token is answered as a stream; it is refused as one.
    let params =
        json!({"name": "masscan_scan_stream", "arguments": scan, "_meta": {"progressToken": 1}});
    let mcp = s.mcp(&[], &legacy("tools/call", params)).await;
    assert_eq!(mcp.status, 503, "{mcp:?}");
    let query = json!({"query": "subscription { systemStatus { ready } }"});
    let graph = s.raw("POST", "/graphql", &[json, events], &query.to_string()).await;
    assert_eq!(graph.status, 503, "{graph:?}");
    assert!(s.engine.store.list().is_empty(), "no refused stream started its call");
    drop(held);
    let api = s.raw("POST", "/api/v1/scans/stream", &[json, events], &scan.to_string()).await;
    assert_eq!(api.status, 200, "a turn given back is taken again: {api:?}");
    assert_eq!(s.engine.streams.available_permits(), masscand::engine::STREAMS, "and given back");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_standard_streams_connection_has_at_most_so_many_requests_under_way() {
    let dir = Dir::new();
    let engine = engine(&dir, real(), policy(&[])).await;
    let scan = json!({"range": ["10.0.0.0/30"], "ports": "80", "offline": true, "wait": 60});
    let job = engine.call("scan.start", scan, "test", None).await.unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let (ours, theirs) = duplex(1 << 20);
    let (input, output) = split(theirs);
    let serving = tokio::spawn(stdio(engine.clone(), input, output));
    let (read, mut write) = split(ours);
    let mut lines = BufReader::new(read).lines();
    let follow = |id: usize| json!({"jsonrpc": "2.0", "id": id, "method": "tools/call", "params": {"name": "masscan_jobs_stream", "arguments": {"job": job}}});
    let mut asked = String::new();
    for id in 0..=masscand::mcp::IN_FLIGHT {
        asked.push_str(&format!("{}\n", follow(id)));
    }
    write.write_all(asked.as_bytes()).await.unwrap();
    let over = loop {
        let line = tokio::time::timeout(Duration::from_secs(30), lines.next_line()).await;
        let m: Value =
            serde_json::from_str(&line.expect("an answer within 30 s").unwrap().unwrap()).unwrap();
        if m["error"]["code"] == -32000 {
            break m;
        }
    };
    assert_eq!(over["id"], masscand::mcp::IN_FLIGHT, "the one past the bound is refused");
    assert!(over["error"]["message"].as_str().unwrap().contains("64 requests are under way"));
    engine.call("jobs.cancel", json!({"job": job}), "test", None).await.unwrap();
    // Once they ended, a request is taken again.
    let mut answered = 0;
    while answered < masscand::mcp::IN_FLIGHT {
        let line = tokio::time::timeout(Duration::from_secs(30), lines.next_line()).await;
        let m: Value = serde_json::from_str(&line.unwrap().unwrap().unwrap()).unwrap();
        answered += usize::from(m.get("result").is_some() || m.get("error").is_some());
    }
    write.write_all(format!("{}\n", follow(999)).as_bytes()).await.unwrap();
    loop {
        let line = tokio::time::timeout(Duration::from_secs(30), lines.next_line()).await;
        let m: Value = serde_json::from_str(&line.unwrap().unwrap().unwrap()).unwrap();
        if m["id"] == 999 {
            assert!(m.get("result").is_some(), "{m}");
            break;
        }
    }
    write.shutdown().await.unwrap();
    tokio::time::timeout(Duration::from_secs(10), serving).await.unwrap().unwrap().unwrap();
}
