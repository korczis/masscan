//! The contract against its two neighbours: the names masscan's source parses, and the surfaces
//! generated from it. Each gate is also shown to refuse the defect it exists for.

mod common;

use common::{Server, policy, real, root};
use masscand::contract::{Contract, OPERATIONS, OPTIONS, SWITCHES, Use, closure};
use masscand::{graphql, http, mcp};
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
    assert_eq!(
        gaps,
        [
            r#"masscan parses brand-new, the contract does not name it; inferred: name: brand-new, aliases: ["newer"], use: input, encode: value, schema: {type: string}"#,
            "masscan parses newer, the contract does not name it",
        ]
    );
    let grown = door.replace("\"--mcp\"", "\"--grpc\"");
    let (_, gaps) = closure(Contract::get(), &conf, &grown);
    assert_eq!(
        gaps,
        [
            "masscan parses grpc, the contract does not name it",
            "the contract names mcp, masscan does not parse it",
            "--grpc starts the server here or in masscan's front door, not in both",
            "--mcp starts the server here or in masscan's front door, not in both",
        ]
    );
}

/// The kind of value is read from masscan's own table, so neither side can change it alone.
#[test]
fn a_type_masscan_does_not_have_is_refused() {
    let (conf, door) = sources();
    let gaps = |from: &str, to: &str| {
        assert!(conf.contains(from), "{from}");
        closure(Contract::get(), &conf.replace(from, to), &door).1.join("\n")
    };
    let row = |flags: &str| format!("{{\"rate\",            SET_rate,               {flags}, ");
    let rate = "{\"rate\",            SET_rate,               0,      ";
    assert_eq!(gaps(rate, &row("F_BOOL")), "the contract's type of rate is not masscan's Switch");
    assert_eq!(
        gaps(rate, &row("F_NUMABLE")),
        "the contract's type of rate is not masscan's Number"
    );
    let offline = gaps("SET_offline,            F_BOOL", "SET_offline, 0");
    assert_eq!(offline, "the contract's type of offline is not masscan's Value");
    let grown = |flags: &str| {
        let row =
            format!("config_parameters[] = {{\n    {{\"brand-new\", SET_x, {flags}, {{0}}}},");
        gaps("config_parameters[] = {", &row)
    };
    assert!(grown("F_BOOL").contains("encode: switch, schema: {type: boolean}"));
    assert!(grown("F_NUMABLE").contains("schema: {anyOf: [{type: integer}, {type: boolean}]}"));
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

/// A schema's text without its descriptions, each field with its arguments on one line.
fn bare(sdl: &str) -> String {
    let mut said = false;
    let mut lines = Vec::new();
    for line in sdl.lines() {
        if line.trim() == "\"\"\"" {
            said = !said;
        } else if !said {
            lines.push(line);
        }
    }
    let text = lines.join("\n");
    text.replace("(\n\t\t", "(").replace(",\n\t\t", ", ").replace("\n\t)", ")")
}

/// The root fields a schema's text declares, as `query scanPlan`. Read from the text, so that the
/// schema's builder does not vouch for itself.
fn fields(sdl: &str) -> Vec<String> {
    let sdl = bare(sdl);
    let roots = sdl.split("\ntype ").filter_map(|block| {
        let (name, rest) = block.split_once(" {")?;
        let root = name.to_lowercase();
        let lines = rest.split("\n}").next()?.lines().filter(|l| l.starts_with('\t'));
        let names = lines.filter_map(|l| l.trim().split(['(', ':']).next());
        ["query", "mutation", "subscription"]
            .contains(&root.as_str())
            .then(|| names.map(|field| format!("{root} {field}")).collect::<Vec<_>>())
    });
    roots.flatten().collect()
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
    let in_graph: Vec<String> = fields(&graphql::schema(c).sdl())
        .iter()
        .map(|field| c.operations.iter().find(|o| o.graphql() == *field).unwrap().id.clone())
        .collect();
    let all = [("openapi", in_api), ("mcp", in_mcp), ("webmcp", in_page), ("graphql", in_graph)];
    for (surface, names) in all {
        assert_eq!(names.len(), ids.len(), "{surface}");
        assert_eq!(names.into_iter().collect::<BTreeSet<_>>(), ids, "{surface}");
    }
    let tools: BTreeSet<String> = c.operations.iter().map(|o| o.tool()).collect();
    assert_eq!(tools.len(), ids.len(), "two operations share a tool name");
    let commands: BTreeSet<String> = c.operations.iter().map(|o| o.command()).collect();
    assert_eq!(commands.len(), ids.len(), "two operations share a command");
}

/// Where a schema or a part of it lacks the words that every surface shows.
fn silent(c: &Contract, at: &str, schema: &Value) -> Vec<String> {
    let mut out = Vec::new();
    for (name, part) in schema["properties"].as_object().into_iter().flatten() {
        let at = format!("{at}.{name}");
        let named = part["ref"].as_str().map_or(part, |to| &c.definitions[to]);
        if named["description"].as_str().is_none_or(str::is_empty) {
            out.push(at.clone());
        }
        out.extend(silent(c, &at, part));
    }
    if schema["items"].is_object() {
        out.extend(silent(c, at, &schema["items"]));
    }
    out
}

#[test]
fn every_input_and_every_part_of_an_answer_is_described() {
    let c = Contract::get();
    let mut gaps = Vec::new();
    for (name, definition) in &c.definitions {
        gaps.extend(silent(c, "definitions", &json!({"properties": {name: definition}})));
    }
    for op in &c.operations {
        gaps.extend(silent(c, &op.id, &json!({"properties": op.input})));
        gaps.extend(silent(c, &op.id, &op.output));
    }
    for o in c.options.iter().filter(|o| o.is_input()) {
        gaps.extend(silent(c, &o.name, o.schema.as_ref().unwrap()));
    }
    assert_eq!(gaps, Vec::<String>::new());
    let gap = json!({"properties": {"a": {"items": {"properties": {"b": {"type": "string"}}}}}});
    assert_eq!(silent(c, "x", &gap), ["x.a", "x.a.b"]);
    let sdl = graphql::schema(c).sdl();
    assert!(!sdl.contains("\"\"\"\n\t\n"), "a GraphQL field without words");
    assert!(sdl.contains("One scan this server keeps."), "{sdl}");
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

/// Nothing but the contract changes here, and every surface has the new option and operation, typed.
#[test]
fn what_the_contract_gains_every_surface_gains() {
    let options = format!(
        "{OPTIONS}  - name: brand-new\n    group: scan\n    use: input\n    encode: value\n    summary: New.\n    schema:\n      type: integer\n      minimum: 1\n      maximum: 9\n    example: 3\n"
    );
    let entry = "  - id: brand.new_op\n    title: New\n    summary: Answers.\n    method: GET\n    path: /api/v1/brand/new\n    effect: read\n    mode: sync\n    input:\n      how-many:\n        type: integer\n        maximum: 5\n        default: 2\n    output:\n      type: object\n      required:\n        - so-many\n      properties:\n        so-many:\n          type: integer\n    example: {}\n";
    let operations = OPERATIONS.replace("\noperations:\n", &format!("\noperations:\n{entry}"));
    let c = Contract::parse(&options, &operations, SWITCHES).unwrap();
    let c: &'static Contract = Box::leak(Box::new(c));
    let api = http::openapi(c);
    let new = &api["paths"]["/api/v1/brand/new"]["get"];
    assert_eq!(new["operationId"], "brand.new_op");
    assert_eq!(new["parameters"][0]["schema"]["maximum"], 5);
    let body = &api["paths"]["/api/v1/scans"]["post"]["requestBody"]["content"]["application/json"];
    assert_eq!(body["schema"]["properties"]["brand-new"]["type"], "integer");
    for tools in [mcp::tools(c), http::webmcp(c)["tools"].as_array().unwrap().clone()] {
        let tool = |name: &str| tools.iter().find(|t| t["name"] == name).unwrap().clone();
        assert_eq!(
            tool("masscan_brand_new_op")["inputSchema"]["properties"]["how-many"]["default"],
            2
        );
        let scan = tool("masscan_scan_start");
        assert_eq!(scan["inputSchema"]["properties"]["brand-new"]["maximum"], 9);
    }
    let sdl = bare(&graphql::schema(c).sdl());
    assert!(sdl.contains("brandNewOp(howMany: Int = 2): BrandNewOpResult!"), "{sdl}");
    assert!(sdl.contains("\tsoMany: Long!\n"), "{sdl}");
    assert!(sdl.contains("\tbrandNew: Int\n"), "{sdl}");
}

/// GraphQL has one namespace of types, so a name may stand for one shape only.
#[test]
#[should_panic(expected = "two shapes share the name Vuln")]
fn two_shapes_under_one_graphql_name_are_refused() {
    let entry = "  - id: brand.new_op\n    title: New\n    summary: Answers.\n    method: GET\n    path: /api/v1/brand/new\n    effect: read\n    mode: sync\n    input:\n      vuln:\n        type: string\n        enum:\n          - other\n    output:\n      type: object\n    example: {}\n";
    let operations = OPERATIONS.replace("\noperations:\n", &format!("\noperations:\n{entry}"));
    let c = Contract::parse(OPTIONS, &operations, SWITCHES).unwrap();
    graphql::schema(Box::leak(Box::new(c)));
}

/// An answer is checked against its operation's schema, so an operation nobody handles fails here.
#[tokio::test(flavor = "multi_thread")]
async fn every_operation_has_a_handler_that_keeps_its_contract() {
    // The operator's own handler packages, so that an example may name one.
    let mut operator = policy(&[]);
    operator.handlers = Some(root().join("handlers"));
    let s = Server::start(real(), operator).await;
    let start = json!({"range": ["10.0.0.0/30"], "ports": "80", "offline": true, "wait": 0, "output-format": "binary"});
    let capture = Contract::get()
        .operations
        .iter()
        .find(|o| o.id == "capture.start")
        .unwrap()
        .example
        .clone();
    let mut seen = 0;
    for op in &Contract::get().operations {
        let mut input = op.example.clone();
        if op.required.iter().any(|r| r == "job") {
            let job = s.engine.call("scan.start", start.clone(), "test", None).await.unwrap()["id"]
                .as_str()
                .unwrap()
                .to_owned();
            s.until(&job, "succeeded").await;
            input["job"] = json!(job);
        }
        if op.required.iter().any(|r| r == "session") {
            let started =
                s.engine.call("capture.start", capture.clone(), "test", None).await.unwrap();
            input["session"] = started["session"].clone();
        }
        if op.id == "jobs.artifact" {
            input["name"] = json!("scan.binary");
        }
        let answer = s.engine.call(&op.id, input, "test", None).await;
        match (op.id.as_str(), answer) {
            ("scan.resume", Err(f)) => assert_eq!(f.code.name(), "conflict", "{f:?}"),
            ("system.adapter_check", Err(f)) => assert_eq!(f.code.name(), "scope_denied", "{f:?}"),
            // A package installed once has nothing to go back to.
            ("extensions.rollback", Err(f)) => assert_eq!(f.code.name(), "conflict", "{f:?}"),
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
            "  - id: {id}\n    title: t\n    summary: s\n    method: GET\n    path: {path}\n    effect: read\n    mode: sync\n    output:\n      type: object\n    example: {{}}\n{more}"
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

    let switch = |name: &str, more: &str| {
        let entry = format!("  - name: {name}\n    role: setting\n    summary: s\n{more}");
        Contract::parse(OPTIONS, OPERATIONS, &format!("{SWITCHES}{entry}")).unwrap_err()
    };
    let number = "    value: N\n    schema: {type: integer, minimum: 1}\n";
    assert!(switch("api", number).contains("switch api is declared twice"));
    let zero = format!("{number}    default: \"0\"\n");
    assert!(switch("zz", &zero).contains("the default of switch zz is not one of its values"));
    let bare = "    schema: {type: integer}\n";
    assert!(switch("zz", bare).contains("switch zz takes a value, or it is true or false"));
}

/// A package as large as a package may be still fits, in base64, in the body HTTP takes.
#[test]
fn the_largest_package_fits_in_one_request() {
    let most = Contract::get().definitions["PackageData"]["maxLength"].as_u64().unwrap();
    assert_eq!(
        most,
        extend::limits::PACKAGE_BYTES.div_ceil(3) * 4,
        "base64 of the largest package"
    );
    assert!(most + 1024 < 32 << 20, "with room for the rest of the request");
}
