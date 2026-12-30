//! The GraphQL surface, through a running server: its types, its translation of the contract's
//! names, its refusals, and its subscriptions.

mod common;

use common::{Response, Server, TOKEN, policy, real, with_token};
use masscand::contract::{Contract, camel};
use serde_json::{Value, json};
use tokio::io::AsyncReadExt;

const JSON: (&str, &str) = ("Content-Type", "application/json");
const EVENTS: (&str, &str) = ("Accept", "text/event-stream");

async fn post(s: &Server, headers: &[(&str, &str)], query: &str, variables: Value) -> Response {
    let body = json!({"query": query, "variables": variables}).to_string();
    s.raw("POST", "/graphql", &[&[JSON], headers].concat(), &body).await
}

/// The data of a query that must succeed.
async fn ask(s: &Server, query: &str, variables: Value) -> Value {
    let answer = post(s, &[], query, variables).await;
    assert_eq!(answer.status, 200, "{answer:?}");
    assert_eq!(answer.json().get("errors"), None, "{answer:?}");
    answer.json()["data"].clone()
}

/// The first error of a query that must fail.
async fn refused(s: &Server, query: &str) -> Value {
    let answer = post(s, &[], query, json!({})).await;
    assert_eq!(answer.status, 200, "{answer:?}");
    answer.json()["errors"][0].clone()
}

const SCAN: &str = r#"range: "10.0.0.0/30", ports: "80", offline: true, wait: 0, rate: 1000"#;

#[tokio::test(flavor = "multi_thread")]
async fn the_schema_is_typed_from_the_contract() {
    let s = Server::offline().await;
    let of = "name ofType { name kind ofType { name ofType { name } } }";
    let query = format!(
        "{{ scan: __type(name: \"ScanRunInput\") {{ inputFields {{ name description type {{ kind {of} }} }} }}
            words: __type(name: \"BannerTypes\") {{ enumValues {{ name description }} }}
            wait: __type(name: \"Wait\") {{ kind description }}
            plan: __type(name: \"Plan\") {{ fields {{ name type {{ kind {of} }} }} }} }}"
    );
    let told = ask(&s, &query, json!({})).await;
    let fields = told["scan"]["inputFields"].as_array().unwrap();
    let c = Contract::get();
    let scan = c.operation("scan.run").unwrap();
    let want = scan.input.keys().chain(c.accepted(scan).map(|o| &o.name)).map(|n| camel(n));
    let names = fields.iter().map(|f| f["name"].as_str().unwrap().to_owned());
    assert_eq!(names.collect::<Vec<_>>(), want.collect::<Vec<_>>());
    let field = |name: &str| fields.iter().find(|f| f["name"] == name).unwrap();
    assert!(fields.iter().all(|f| f["description"].as_str().is_some_and(|d| !d.is_empty())));
    for (name, ty) in [
        ("rate", "Float"),
        ("offline", "Boolean"),
        ("retries", "Int"),
        ("topPorts", "TopPorts"),
        ("wait", "Wait"),
        ("outputFormat", "OutputFormat"),
    ] {
        assert_eq!(field(name)["type"]["name"], ty, "{name}");
    }
    assert_eq!(field("range")["type"]["kind"], "LIST");
    assert_eq!(field("range")["type"]["ofType"]["ofType"]["name"], "String");
    assert!(
        told["words"]["enumValues"]
            .as_array()
            .unwrap()
            .contains(&json!({"name": "dns_ver", "description": "`dns-ver`"}))
    );
    assert_eq!(told["wait"]["kind"], "SCALAR");
    assert_eq!(told["wait"]["description"], "an integer from 0 to 86400, or `\"forever\"`");
    let plan = told["plan"]["fields"].as_array().unwrap();
    let nullable =
        |name: &str| plan.iter().find(|f| f["name"] == name).unwrap()["type"]["kind"] != "NON_NULL";
    assert_eq!((nullable("refusal"), nullable("probes")), (true, false));
    let sdl = s.raw("GET", "/schema.graphql", &[], "").await;
    assert!(sdl.body.contains("type Subscription {"), "{sdl:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_query_speaks_graphql_and_masscan_hears_the_contract() {
    let s = Server::offline().await;
    let cidr = ask(&s, "{ targetsCidr(input: {range: \"10.0.0.0/30\"}) { ranges } }", json!({}));
    assert_eq!(cidr.await["targetsCidr"]["ranges"], json!(["10.0.0.0/30"]), "a list of one");

    let query = "query($in: ConfigEchoInput) { configEcho(input: $in) { text } }";
    let given = json!({"in": {
        "range": ["10.0.0.0/30"], "ports": "80", "outputFormat": "ndjson", "scanTypes": ["udp"],
        "bannerTypes": ["dns_ver"], "httpUserAgent": "mine", "all": null,
        "helloString": {"port": 80, "data": "aGk="},
    }});
    let text = ask(&s, query, given).await["configEcho"]["text"].as_str().unwrap().to_owned();
    for line in ["output-format = ndjson", "http-user-agent = mine", "hello-string[80] = aGk="] {
        assert!(text.contains(line), "{line}: {text}");
    }

    let parsed = "{ configParse(text: \"range = 10.0.0.0/30\\nrate = 5\\nnope = 1\\n\") { options skipped { line name } } }";
    let parsed = &ask(&s, parsed, json!({})).await["configParse"];
    assert_eq!(parsed["options"], json!({"range": ["10.0.0.0/30"], "rate": 5}));
    assert_eq!(parsed["skipped"], json!([{"line": 3, "name": "nope"}]));
    let help = ask(
        &s,
        "{ systemHelp(topic: usage) { text } systemHelp2: systemHelp { text } }",
        json!({}),
    );
    assert_ne!(help.await["systemHelp"], json!(null));
}

/// A script that fails has no value, and that is an answer and no fault of the server.
#[tokio::test(flavor = "multi_thread")]
async fn a_script_without_a_value_is_answered() {
    let s = Server::offline().await;
    let run = "mutation { scriptRun(source: \"throw 1\") { state value error { message } } }";
    let ended = &ask(&s, run, json!({})).await["scriptRun"];
    assert_eq!((&ended["state"], &ended["value"]), (&json!("failed"), &json!(null)), "{ended}");
    assert!(ended["error"]["message"].is_string(), "{ended}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_mutation_scans_and_the_jobs_are_queries() {
    let s = Server::offline().await;
    let run = format!(
        "mutation {{ scanRun(input: {{{SCAN}, outputFormat: binary}}) {{ truncated records {{ ip }}
           job {{ id state caller reason plan {{ probes transmits }} }} }} }}"
    );
    let told = ask(&s, &run, json!({})).await["scanRun"].clone();
    let job = &told["job"];
    assert_eq!((&job["state"], &job["caller"]), (&json!("succeeded"), &json!("graphql")));
    assert_eq!((&job["plan"]["probes"], &job["reason"]), (&json!("4"), &json!(null)));
    assert_eq!(told["records"], json!([]));
    let query = "query($id: String!) {
        jobsList(state: succeeded, limit: 1) { jobs { id } next }
        jobsGet(job: $id) { operation created }
        jobsEvents(job: $id, limit: 2) { events { seq type data } cursor }
        jobsArtifact(job: $id, name: \"scan.binary\") { encoding size } }";
    let seen = ask(&s, query, json!({"id": job["id"]})).await;
    assert_eq!(seen["jobsList"], json!({"jobs": [{"id": job["id"]}], "next": null}));
    assert!(seen["jobsGet"]["created"].as_u64().unwrap() > 1 << 40, "a Long holds milliseconds");
    assert_eq!(seen["jobsEvents"]["events"][0]["type"], "state");
    // Nothing answers offline, so the file is empty; GraphQL spells `utf-8` without its dash.
    assert_eq!(seen["jobsArtifact"], json!({"encoding": "utf_8", "size": 0}));
    let gone = format!("mutation {{ jobsDelete(job: {}) {{ deleted }} }}", job["id"]);
    assert_eq!(ask(&s, &gone, json!({})).await["jobsDelete"]["deleted"], job["id"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_refusal_is_the_same_one_with_its_facts() {
    let s = Server::offline().await;
    let live = "mutation { scanStart(input: {range: \"10.0.0.0/30\", ports: \"80\"}) { id } }";
    let error = refused(&s, live).await;
    assert_eq!(error["extensions"]["code"], "scope_denied", "{error}");
    assert_eq!(
        (&error["extensions"]["retry"], &error["path"]),
        (&json!(false), &json!(["scanStart"]))
    );
    let error =
        refused(&s, "{ targetsList(input: {range: \"10.0.0.0/30\", limit: 0}) { truncated } }")
            .await;
    assert_eq!(error["extensions"]["code"], "invalid_input", "{error}");
    assert!(error["extensions"]["details"][0].as_str().unwrap().contains("limit"), "{error}");
    for (wrong, says) in [
        ("{ jobsGet { id } }", "job"),
        ("{ systemStatus { nope } }", "nope"),
        ("{ jobsList(state: asleep) { next } }", "asleep"),
        ("{ systemStatus", "expected"),
    ] {
        let message = refused(&s, wrong).await["message"].to_string();
        assert!(message.contains(says), "{wrong}: {message}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn a_subscription_tells_each_event_and_then_the_end() {
    let s = Server::offline().await;
    let follow = format!(
        "subscription {{ scanStream(input: {{{SCAN}}}) {{ event {{ seq type data }} done {{ job {{ id state }} }} }} }}"
    );
    let told = post(&s, &[EVENTS], &follow, json!({})).await;
    assert_eq!(told.header("content-type"), Some("text/event-stream"));
    let (frames, last) = told.body.trim_end().rsplit_once("\n\n").unwrap();
    assert_eq!(last, "event: complete\ndata:");
    let data = frames.split("\n\n").map(|f| f.strip_prefix("event: next\ndata: ").unwrap());
    let data: Vec<Value> = data.map(|d| serde_json::from_str(d).unwrap()).collect();
    let said: Vec<&Value> = data.iter().map(|d| &d["data"]["scanStream"]).collect();
    let (done, events) = said.split_last().unwrap();
    assert_eq!(
        (&done["event"], &done["done"]["job"]["state"]),
        (&json!(null), &json!("succeeded"))
    );
    let order: Vec<u64> = events.iter().map(|e| e["event"]["seq"].as_u64().unwrap()).collect();
    assert_eq!(order, (1..=order.len() as u64).collect::<Vec<_>>());

    // A finished job tells everything in one breath; nothing of it is lost.
    let id = &done["done"]["job"]["id"];
    let again = format!(
        "subscription {{ jobsStream(job: {id}) {{ event {{ seq }} done {{ truncated }} }} }}"
    );
    let again = post(&s, &[EVENTS], &again, json!({})).await;
    assert_eq!(again.body.matches("\"seq\":").count(), order.len());
    assert_eq!(again.body.matches("\"truncated\":false").count(), 1);

    let refused = post(
        &s,
        &[EVENTS],
        "subscription { scanStream(input: {range: \"10.0.0.0/30\", ports: \"80\"}) { done { truncated } } }",
        json!({}),
    );
    assert!(refused.await.body.contains("\"code\":\"scope_denied\""));
    let query = post(&s, &[EVENTS], "{ systemStatus { name } }", json!({})).await;
    assert_eq!(
        query.body,
        "event: next\ndata: {\"data\":{\"systemStatus\":{\"name\":\"masscand\"}}}\n\nevent: complete\ndata: \n\n"
    );
    let plain = post(&s, &[], &follow, json!({})).await.json();
    assert!(
        plain["errors"][0]["message"].as_str().unwrap().contains("not supported on this"),
        "{plain}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_closed_subscription_cancels_its_scan() {
    let s = Server::offline().await;
    let follow = "subscription { scanStream(input: {range: \"10.0.0.0/30\", ports: \"80\", offline: true, wait: 30}) { event { seq } } }";
    let body = json!({"query": follow}).to_string();
    let mut stream = s.open("POST", "/graphql", &[JSON, EVENTS], &body).await;
    let job = s.running(|_| true).await;
    assert!(stream.read(&mut [0; 16]).await.unwrap() > 0);
    drop(stream);
    assert_eq!(s.until(&job, "cancelled").await["caller"], "graphql");
}

#[tokio::test(flavor = "multi_thread")]
async fn the_door_is_the_same_and_a_query_has_bounds() {
    let s = Server::start(real(), with_token(policy(&[]))).await;
    let status = "{ systemStatus { name } }";
    assert_eq!(post(&s, &[], status, json!({})).await.status, 401);
    assert_eq!(s.raw("GET", "/schema.graphql", &[], "").await.status, 401);
    let bearer = format!("Bearer {TOKEN}");
    let good = ("Authorization", bearer.as_str());
    assert_eq!(post(&s, &[good], status, json!({})).await.status, 200);
    let foreign = post(&s, &[good, ("Origin", "http://evil.example")], status, json!({})).await;
    assert_eq!(foreign.code(), "scope_denied");
    let form = s.raw("POST", "/graphql", &[good, ("Content-Type", "text/plain")], status).await;
    assert_eq!(form.code(), "invalid_input");
    let shape = s.raw("POST", "/graphql", &[good, JSON], "{\"query\": 3}").await;
    assert_eq!((shape.status, shape.code()), (400, "invalid_input".into()));

    let many = (0..600).map(|i| format!("a{i}: systemStatus {{ name }} ")).collect::<String>();
    let many = post(&s, &[good], &format!("{{ {many} }}"), json!({})).await.json();
    assert!(many["errors"][0]["message"].as_str().unwrap().contains("complex"), "{many}");
    let deep = format!(
        "{{ __type(name: \"Job\") {{ name {} }} }}",
        "ofType { name ".repeat(25) + "}".repeat(25).as_str()
    );
    let deep = post(&s, &[good], &deep, json!({})).await.json();
    assert!(deep["errors"][0]["message"].as_str().unwrap().contains("deep"), "{deep}");
}
