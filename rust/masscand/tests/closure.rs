//! The contract against its two neighbours: the names masscan's source parses, and the surfaces
//! generated from it. Each gate is also shown to refuse the defect it exists for.

mod common;

use common::{Server, real, root};
use masscand::contract::{Contract, OPERATIONS, OPTIONS, SWITCHES, Use, closure};
use masscand::{http, mcp};
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::process::Command;

fn sources() -> (String, String) {
    let read = |name: &str| std::fs::read_to_string(root().join("src").join(name)).unwrap();
    (read("main-conf.c"), read("main-surfaces.c"))
}

#[test]
fn every_name_masscan_parses_is_in_the_contract_and_nothing_else_is() {
    let (conf, door) = sources();
    let (names, gaps) = closure(Contract::get(), &conf, &door);
    assert_eq!(gaps, Vec::<String>::new());
    assert!(names > 290, "the reader of the source found only {names} names");
}

#[test]
fn a_new_option_in_the_source_is_refused() {
    let (conf, door) = sources();
    let grown = conf.replace(
        "config_parameters[] = {",
        "config_parameters[] = {\n    {\"brand-new\", SET_x, 0, {\"newer\",0}},",
    );
    let (_, gaps) = closure(Contract::get(), &grown, &door);
    assert_eq!(gaps.len(), 2, "{gaps:?}");
    let grown = door.replace("\"--mcp\"", "\"--grpc\"");
    let (_, gaps) = closure(Contract::get(), &conf, &grown);
    assert_eq!(
        gaps,
        [
            "masscan parses grpc, the contract does not name it",
            "the contract names mcp, masscan does not parse it"
        ]
    );
}

/// Every long name of the contract is known to the masscan that was built, not only to its source.
#[test]
fn the_built_masscan_knows_every_configuration_name() {
    let dir = common::Dir::new();
    let mut unknown = Vec::new();
    for o in Contract::get().options.iter().filter(|o| o.reach == Use::Input && !o.pseudo) {
        let mut input = serde_json::Map::new();
        input.insert(o.name.clone(), common::example(o));
        let prepared = Contract::get().prepare(&input, "/nowhere").unwrap();
        std::fs::write(dir.0.join("c"), &prepared.conf).unwrap();
        let said = Command::new(real())
            .args(&prepared.argv)
            .args(["-c", "c", "--echo"])
            .current_dir(&dir.0)
            .output()
            .unwrap();
        let err = String::from_utf8_lossy(&said.stderr);
        if !masscand::masscan::complaints(&err).is_empty() {
            unknown.push(format!("{}: {err}", o.name));
        }
    }
    assert_eq!(unknown, Vec::<String>::new());
}

#[test]
fn every_operation_is_on_every_surface_once() {
    let c = Contract::get();
    let ids: BTreeSet<String> = c.operations.iter().map(|o| o.id.clone()).collect();
    let api = http::openapi(c);
    let routes =
        api["paths"].as_object().unwrap().values().flat_map(|p| p.as_object().unwrap().values());
    let in_api: Vec<String> =
        routes.map(|r| r["operationId"].as_str().unwrap().to_owned()).collect();
    let name = |t: &Value| t["_meta"]["masscan/operation"].as_str().unwrap().to_owned();
    let in_mcp: Vec<String> = mcp::tools(c).iter().map(name).collect();
    let in_page: Vec<String> = http::webmcp(c)["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["route"]["id"].as_str().unwrap().to_owned())
        .collect();
    for (surface, names) in [("openapi", in_api), ("mcp", in_mcp), ("webmcp", in_page)] {
        assert_eq!(names.len(), ids.len(), "{surface}");
        assert_eq!(names.into_iter().collect::<BTreeSet<_>>(), ids, "{surface}");
    }
    let tools: BTreeSet<String> = c.operations.iter().map(|o| o.tool()).collect();
    assert_eq!(tools.len(), ids.len(), "two operations share a tool name");
    let commands: BTreeSet<String> = c.operations.iter().map(|o| o.command()).collect();
    assert_eq!(commands.len(), ids.len(), "two operations share a command");
}

/// The parameters of a surface are the contract's options, all of them.
#[test]
fn every_input_option_is_a_parameter_of_a_scan_on_every_surface() {
    let c = Contract::get();
    let want: BTreeSet<&str> =
        c.options.iter().filter(|o| o.is_input()).map(|o| o.name.as_str()).collect();
    assert!(want.len() > 80);
    let missing = |properties: &Value| -> Vec<String> {
        want.iter().filter(|n| properties.get(**n).is_none()).map(|n| (*n).to_owned()).collect()
    };
    let api = http::openapi(c);
    let body = &api["paths"]["/api/v1/scans"]["post"]["requestBody"]["content"]["application/json"]
        ["schema"];
    assert_eq!(missing(&body["properties"]), Vec::<String>::new());
    for tools in [mcp::tools(c), http::webmcp(c)["tools"].as_array().unwrap().clone()] {
        let tool = tools.iter().find(|t| t["name"] == "masscan_scan_start").unwrap();
        assert_eq!(missing(&tool["inputSchema"]["properties"]), Vec::<String>::new());
    }
}

/// An answer is checked against its operation's schema, so an operation nobody handles fails here.
#[tokio::test(flavor = "multi_thread")]
async fn every_operation_has_a_handler_that_keeps_its_contract() {
    let s = Server::offline().await;
    let start = json!({"range": ["10.0.0.0/30"], "ports": "80", "offline": true, "wait": 0, "output-format": "binary"});
    let mut seen = 0;
    for op in &Contract::get().operations {
        let mut input = op.example.clone().unwrap_or_else(|| json!({}));
        if op.required.iter().any(|r| r == "job") {
            let job = s.engine.call("scan.start", start.clone(), "test", None).await.unwrap()["id"]
                .as_str()
                .unwrap()
                .to_owned();
            s.until(&job, "succeeded").await;
            input["job"] = json!(job);
        }
        if op.id == "jobs.artifact" {
            input["name"] = json!("scan.binary");
        }
        let answer = s.engine.call(&op.id, input, "test", None).await;
        match (op.id.as_str(), answer) {
            ("scan.resume", Err(f)) => assert_eq!(f.code.name(), "conflict", "{f:?}"),
            ("system.adapter_check", Err(f)) => assert_eq!(f.code.name(), "scope_denied", "{f:?}"),
            (id, answer) => drop(answer.unwrap_or_else(|f| panic!("{id}: {f:?}"))),
        }
        seen += 1;
    }
    assert_eq!(seen, Contract::get().operations.len());
}

#[test]
fn a_contract_that_contradicts_itself_is_refused() {
    let wrong = |options: &str, operations: &str| {
        Contract::parse(options, operations, SWITCHES).unwrap_err()
    };
    assert!(wrong("options: 3", OPERATIONS).contains("options"));
    assert!(wrong(OPTIONS, "operations: 3").contains("operations"));
    assert!(Contract::parse(OPTIONS, OPERATIONS, "switches: 3").is_err());

    let twice = format!("{OPTIONS}  - name: rate\n    group: x\n    use: managed\n    reason: x\n");
    assert!(wrong(&twice, OPERATIONS).contains("option name rate is declared twice"));
    let nowhere = format!(
        "{OPTIONS}  - name: zz\n    group: x\n    use: operation\n    operation: no.such\n"
    );
    assert!(wrong(&nowhere, OPERATIONS).contains("option zz names no operation"));
    let bare = format!("{OPTIONS}  - name: zz\n    group: x\n    use: input\n");
    assert!(wrong(&bare, OPERATIONS).contains("option zz needs schema, encode and summary"));

    let grown = |entry: &str| {
        wrong(OPTIONS, &OPERATIONS.replace("\noperations:\n", &format!("\noperations:\n{entry}")))
    };
    let entry = |id: &str, path: &str, more: &str| {
        format!(
            "  - id: {id}\n    title: t\n    summary: s\n    method: GET\n    path: {path}\n    effect: read\n    mode: sync\n    output:\n      type: object\n{more}"
        )
    };
    assert!(grown(&entry("scan.run", "/x", "")).contains("operation scan.run is declared twice"));
    assert!(
        grown(&entry("a.b", "/x/{id}", ""))
            .contains("has {id} in its path and does not require it")
    );
    assert!(
        grown(&entry("a.b", "/x", "    required:\n      - id\n"))
            .contains("requires id, which it does not declare")
    );
    let dangling = entry("a.b", "/x", "").replace("type: object", "ref: Nothing");
    assert!(grown(&dangling).contains("no definition Nothing"));
}
