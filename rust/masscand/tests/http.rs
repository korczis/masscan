//! The HTTP surface, through a running server and a plain socket.

mod common;

use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use common::{Dir, Server, TOKEN, policy, real, root, with_token};
use masscand::contract::Contract;
use serde_json::{Value, json};
use tokio::io::AsyncReadExt;

fn offline(wait: u64) -> Value {
    json!({"range": ["10.0.0.0/30"], "ports": "80,U:53", "offline": true, "wait": wait, "rate": 1000})
}

const JSON: (&str, &str) = ("Content-Type", "application/json");

#[tokio::test(flavor = "multi_thread")]
async fn a_scan_answers_with_its_job_and_records() {
    let s = Server::offline().await;
    let r = s.call("scan.run", offline(0)).await;
    assert_eq!(r.status, 200, "{r:?}");
    let (job, plan) = (&r.json()["job"], &r.json()["job"]["plan"]);
    assert_eq!((&job["state"], &job["caller"]), (&json!("succeeded"), &json!("http")));
    assert_eq!((&plan["probes"], &plan["transmits"]), (&json!("8"), &json!(false)));
    assert_eq!(job["progress"]["sent"], 8, "{job}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_started_job_is_followed_read_and_deleted() {
    let s = Server::offline().await;
    let r = s.call("scan.start", offline(1)).await;
    assert_eq!(r.status, 202);
    let id = r.json()["id"].as_str().unwrap().to_owned();
    assert_eq!(r.header("location").unwrap(), format!("/api/v1/jobs/{id}"));
    assert_eq!(
        s.call("jobs.delete", json!({"job": id})).await.code(),
        "conflict",
        "a running job is not deleted"
    );

    let first = s.call("jobs.events", json!({"job": id, "limit": 1})).await.json();
    assert_eq!((&first["cursor"], &first["finished"]), (&json!(1), &json!(false)));
    let (mut after, mut kinds) = (0, Vec::new());
    for page in 0.. {
        assert!(page < 200, "the job does not end: {kinds:?}");
        let page =
            s.call("jobs.events", json!({"job": id, "after": after, "wait-ms": 5000})).await.json();
        after = page["cursor"].as_u64().unwrap();
        kinds.extend(
            page["events"]
                .as_array()
                .unwrap()
                .iter()
                .map(|e| e["type"].as_str().unwrap().to_owned()),
        );
        if page["finished"] == true {
            break;
        }
    }
    assert!(["state", "progress", "log"].iter().all(|k| kinds.iter().any(|s| s == k)), "{kinds:?}");
    assert_eq!(s.call("jobs.get", json!({"job": id})).await.json()["state"], "succeeded");
    assert_eq!(s.call("jobs.results", json!({"job": id})).await.json()["total"], 0);

    // A finished job streams what it kept, though the call ends in the same poll it starts in.
    let events = s.call("jobs.stream", json!({"job": id})).await.events();
    assert_eq!(events.len() as u64, after + 1);
    assert_eq!(events.last().unwrap().0, "done");
    let events = s.call("jobs.stream", json!({"job": id, "after": after})).await.events();
    assert_eq!(events.len(), 1);

    // A client that lost the stream sends the last id it saw, as EventSource does when it
    // reconnects, and gets what came after it; a cursor in the address wins over the header.
    let path = format!("/api/v1/jobs/{id}/stream");
    let resumed = s.raw("GET", &path, &[("Last-Event-ID", "2")], "").await.events();
    assert_eq!(resumed.len() as u64, after - 2 + 1, "{resumed:?}");
    assert_eq!(resumed[0].1["seq"], 3);
    let named = s.raw("GET", &format!("{path}?after=1"), &[("Last-Event-ID", "2")], "").await;
    assert_eq!(named.events()[0].1["seq"], 2);
    for nonsense in ["", "two"] {
        let all = s.raw("GET", &path, &[("Last-Event-ID", nonsense)], "").await.events();
        assert_eq!(all.len() as u64, after + 1, "an id that is no number resumes nothing");
    }
    // A stream that starts something new has nothing to resume: the header changes nothing.
    let fresh = s
        .raw(
            "POST",
            "/api/v1/scans/stream",
            &[JSON, ("Last-Event-ID", "5")],
            &offline(0).to_string(),
        )
        .await
        .events();
    assert_eq!(fresh[0].1["seq"], 1);

    assert_eq!(s.call("jobs.delete", json!({"job": id})).await.json()["deleted"], id);
    assert_eq!(s.call("jobs.get", json!({"job": id})).await.status, 404);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stream_carries_every_event_and_then_the_answer() {
    let s = Server::offline().await;
    let r = s.call("scan.stream", offline(0)).await;
    assert_eq!((r.status, r.header("content-type")), (200, Some("text/event-stream")));
    assert_eq!(r.header("x-accel-buffering"), Some("no"));
    let events = r.events();
    let (last, done) = events.last().unwrap();
    assert_eq!((last.as_str(), &done["job"]["state"]), ("done", &json!("succeeded")));
    let seqs: Vec<u64> = events.iter().filter_map(|(_, e)| e["seq"].as_u64()).collect();
    assert_eq!(seqs, (1..=seqs.len() as u64).collect::<Vec<_>>(), "in order, none missing");
    assert!(r.body.starts_with("id: 1\nevent: state\n"));

    let r = s.call("scan.stream", json!({"range": ["10.0.0.0/30"], "ports": "80"})).await;
    assert_eq!(
        (r.status, r.code().as_str()),
        (403, "scope_denied"),
        "a refusal before the first event is a plain answer"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_capture_is_followed_as_named_frames_and_ends_with_where_it_stopped() {
    let mut p = policy(&[]);
    p.handlers = Some(root().join("handlers"));
    let s = Server::start(real(), p).await;
    let recording = std::fs::read(root().join("handlers/packet-meta/mixed.pcap")).unwrap();
    let input = json!({"data": BASE64.encode(recording), "handler": "packet-meta"});
    let session =
        s.call("capture.start", input).await.json()["session"].as_str().unwrap().to_owned();
    let r = s.call("stream.follow", json!({"session": session, "seconds": 5})).await;
    assert_eq!((r.status, r.header("content-type")), (200, Some("text/event-stream")));
    let events = r.events();
    let (last, done) = events.last().unwrap();
    assert_eq!(last, "done", "{}", r.body);
    assert_eq!(
        (&done["session"], &done["running"], &done["gap"]),
        (&json!(session), &json!(false), &json!(0))
    );
    let rest = &events[..events.len() - 1];
    assert_eq!(done["events"], rest.len());
    // Every frame has a name, and none is a name a handler wrote: the kind stays in the data.
    assert!(rest.iter().all(|(name, _)| name == "event"), "{}", r.body);
    let kinds: Vec<&str> = rest.iter().map(|(_, e)| e["kind"].as_str().unwrap()).collect();
    assert_eq!(
        (kinds[0], kinds[1], kinds[kinds.len() - 1]),
        ("masscan.session", "batch", "masscan.session")
    );
    let seqs: Vec<u64> = rest.iter().map(|(_, e)| e["seq"].as_u64().unwrap()).collect();
    assert_eq!(seqs, (1..=rest.len() as u64).collect::<Vec<_>>(), "in order, none missing");
    assert!(r.body.starts_with("id: 1\nevent: event\n"), "{}", r.body);

    // A reader that reconnects with the last id it saw reads on from the next one.
    let follow = format!("/api/v1/captures/{session}/follow");
    let again = s.raw("POST", &follow, &[JSON, ("Last-Event-ID", "2")], r#"{"seconds":5}"#).await;
    assert_eq!(again.events()[0].1["seq"], 3, "{again:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_closed_request_cancels_its_own_scan_and_no_other() {
    let s = Server::offline().await;
    let other = s.call("scan.start", offline(30)).await.json()["id"].as_str().unwrap().to_owned();
    let mut known = vec![other.clone()];
    for path in ["/api/v1/scans/stream", "/api/v1/scans/run"] {
        let mut stream = s.open("POST", path, &[JSON], &offline(30).to_string()).await;
        let job = s.running(|j| !known.contains(&j.id)).await;
        known.push(job.clone());
        if path.ends_with("stream") {
            assert!(stream.read(&mut [0; 16]).await.unwrap() > 0);
        }
        drop(stream);
        let view = s.until(&job, "cancelled").await;
        assert_eq!((&view["partial"], &view["reason"]), (&json!(true), &json!("cancelled")));
    }
    assert_eq!(s.engine.store.get(&other).unwrap().state(), "running");
    let view = s.call("jobs.cancel", json!({"job": other})).await.json();
    assert_eq!(view["state"], "cancelled");
    assert_eq!(
        s.call("jobs.cancel", json!({"job": other})).await.json()["state"],
        "cancelled",
        "cancelling twice is the same"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn jobs_are_listed_in_pages_newest_first() {
    let s = Server::offline().await;
    for _ in 0..3 {
        assert_eq!(s.call("scan.run", offline(0)).await.status, 200);
    }
    let page = s.call("jobs.list", json!({"limit": 2})).await.json();
    let ids: Vec<&str> =
        page["jobs"].as_array().unwrap().iter().map(|j| j["id"].as_str().unwrap()).collect();
    assert!(ids[0] > ids[1]);
    let rest = s.call("jobs.list", json!({"limit": 2, "after": page["next"]})).await.json();
    assert_eq!((rest["jobs"].as_array().unwrap().len(), &rest["next"]), (1, &Value::Null));
    assert_eq!(s.call("jobs.list", json!({"state": "failed"})).await.json()["jobs"], json!([]));
}

#[tokio::test(flavor = "multi_thread")]
async fn the_doors_are_closed_to_other_hosts_pages_and_tokens() {
    let s = Server::start(real(), with_token(policy(&[]))).await;
    let bearer = format!("Bearer {TOKEN}");
    let (good, jobs) = (("Authorization", bearer.as_str()), "/api/v1/jobs");
    assert_eq!(s.raw("GET", jobs, &[good], "").await.status, 200);
    assert_eq!(s.raw("GET", jobs, &[], "").await.code(), "unauthorized");
    for wrong in ["Bearer nope", "Basic eDp5", TOKEN] {
        assert_eq!(s.raw("GET", jobs, &[("Authorization", wrong)], "").await.status, 401);
    }
    for host in ["evil.example", "evil.example:80", "", "127.0.0.1.evil.example"] {
        assert_eq!(s.raw("GET", jobs, &[good, ("Host", host)], "").await.status, 403, "{host}");
    }
    for origin in ["http://evil.example", "null", "http://127.0.0.1:1"] {
        assert_eq!(
            s.raw("GET", jobs, &[good, ("Origin", origin)], "").await.status,
            403,
            "{origin}"
        );
    }
    let own = format!("http://{}", s.address);
    assert_eq!(s.raw("GET", jobs, &[good, ("Origin", &own)], "").await.status, 200);
    for (path, status) in [
        ("/", 200),
        ("/app.js", 200),
        ("/healthz", 200),
        ("/webmcp.json", 401),
        ("/openapi.json", 401),
        ("/mcp", 401),
        ("/none", 401),
    ] {
        assert_eq!(s.raw("GET", path, &[], "").await.status, status, "{path}");
    }
    let page = s.raw("GET", "/", &[], "").await;
    assert!(page.header("content-security-policy").unwrap().contains("frame-ancestors 'none'"));
    assert_eq!(page.header("x-content-type-options"), Some("nosniff"));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_body_is_json_says_so_and_fits() {
    let s = Server::offline().await;
    let post = |kind: &'static str, body: String| {
        let s = &s;
        async move { s.raw("POST", "/api/v1/scans", &[("Content-Type", kind)], &body).await }
    };
    for (kind, body, says) in [
        ("text/plain", offline(0).to_string(), "application/json"),
        ("application/x-www-form-urlencoded", "range=10.0.0.0/30".into(), "application/json"),
        ("application/json", "{".into(), "not JSON"),
        ("application/json", "[]".into(), "an object"),
        ("application/json", String::new(), "nothing to scan"),
        ("application/json", r#"{"range":["10.0.0.0/30"],"bogus":1}"#.into(), "does not fit"),
        ("application/json", " ".repeat((32 << 20) + 1), "larger than"),
    ] {
        let r = post(kind, body).await;
        assert_eq!(r.status, 400, "{r:?}");
        assert!(r.body.contains(says), "{says}: {r:?}");
    }
    assert_eq!(s.raw("GET", "/nowhere", &[], "").await.code(), "not_found");
    assert_eq!(s.raw("PUT", "/api/v1/jobs", &[], "").await.status, 405);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_surface_that_asked_is_recorded() {
    let s = Server::offline().await;
    for surface in ["web", "webmcp", "cli", "http", "made-up"] {
        let r = s
            .raw(
                "POST",
                "/api/v1/scans",
                &[JSON, ("X-Masscan-Surface", surface)],
                &offline(0).to_string(),
            )
            .await;
        assert_eq!(r.json()["caller"], if surface == "made-up" { "http" } else { surface });
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn the_server_describes_itself() {
    let s = Server::offline().await;
    let api = s.raw("GET", "/openapi.json", &[], "").await.json();
    assert_eq!(api["openapi"], "3.1.0");
    let tools = s.raw("GET", "/webmcp.json", &[], "").await.json();
    assert_eq!(tools["tools"].as_array().unwrap().len(), Contract::get().operations.len());
    assert_eq!(s.raw("GET", "/healthz", &[], "").await.body, "ok\n");
    let status = s.call("system.status", json!({})).await.json();
    assert_eq!(status["ready"], false, "no scope, so no scan can transmit");
    let all = s.call("contract.options", json!({})).await.json()["total"].as_u64().unwrap();
    let one = s.call("contract.options", json!({"name": "max-rate"})).await.json();
    assert_eq!((&one["total"], &one["options"][0]["name"]), (&json!(1), &json!("rate")));
    let refused = s.call("contract.options", json!({"use": "refused"})).await.json()["total"]
        .as_u64()
        .unwrap();
    assert!(0 < refused && refused < all);
}

/// Every reference of the document resolves, and every schema in it compiles.
#[test]
fn the_openapi_document_holds_together() {
    let api = masscand::http::openapi(Contract::get());
    let mut refs = Vec::new();
    fn walk(v: &Value, refs: &mut Vec<String>) {
        match v {
            Value::Object(m) => {
                refs.extend(m.get("$ref").and_then(Value::as_str).map(str::to_owned));
                m.values().for_each(|v| walk(v, refs));
            }
            Value::Array(a) => a.iter().for_each(|v| walk(v, refs)),
            _ => {}
        }
    }
    walk(&api, &mut refs);
    assert!(refs.len() > 20);
    for r in refs {
        assert!(api.pointer(r.trim_start_matches('#')).is_some(), "{r}");
    }
    for (path, item) in api["paths"].as_object().unwrap() {
        for spec in item.as_object().unwrap().values() {
            let declared =
                spec["parameters"].as_array().unwrap().iter().filter(|p| p["in"] == "path").count();
            assert_eq!(declared, path.matches('{').count(), "{path}");
        }
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_quiet_stream_is_kept_alive() {
    let dir = Dir::new();
    let fake = dir.fake("sleep 17");
    let s = Server::start(fake, policy(&["10.0.0.0/24"])).await;
    let r = s.call("scan.stream", json!({"range": ["10.0.0.0/30"], "ports": "80"})).await;
    assert!(r.body.contains(": still here\n\n"), "{r:?}");
    assert_eq!(r.events().last().unwrap().0, "done");
}
