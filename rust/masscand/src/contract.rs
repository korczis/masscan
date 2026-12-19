//! The contract: `.ai/repo/surface/*.yaml`, embedded, and everything derived from it directly -
//! input and output schemas, and the translation of a typed input into masscan's configuration.

use crate::fault::Fault;
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::sync::LazyLock;

pub const OPTIONS: &str = include_str!("../../../.ai/repo/surface/options.yaml");
pub const OPERATIONS: &str = include_str!("../../../.ai/repo/surface/operations.yaml");
pub const SWITCHES: &str = include_str!("../../../.ai/repo/surface/switches.yaml");

/// How an option is reached.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Use {
    Input,
    Content,
    Artifact,
    Operation,
    Managed,
    Refused,
    Inert,
}

/// How a value becomes configuration lines.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Encode {
    Value,
    Switch,
    List,
    Csv,
    Indexed,
    IndexedPort,
    Argv,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Opt {
    pub name: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub aliases: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub short: Vec<String>,
    /// A name of the surfaces for something masscan only has a short switch for.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub pseudo: bool,
    pub group: String,
    #[serde(rename = "use")]
    pub reach: Use,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub encode: Option<Encode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub argv: Option<Map<String, Value>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub schema: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub example: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub operation: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    /// Also accepted when saved results are converted.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub convert: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effect: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub secret: bool,
    /// Its value may hold a credential, so it is never a default that everybody can read.
    #[serde(default)]
    pub credential: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub requires: Option<String>,
}

impl Opt {
    /// A property of the scan input.
    pub const fn is_input(&self) -> bool {
        matches!(self.reach, Use::Input | Use::Content | Use::Artifact)
    }

    pub fn answers_to(&self, name: &str) -> bool {
        same_name(&self.name, name) || self.aliases.iter().any(|a| same_name(a, name))
    }
}

/// `tcp-tsecho` as `tcpTsecho`, for languages whose names hold no dash.
pub fn camel(name: &str) -> String {
    let mut words = name.split(['-', '_', '.']);
    let first = words.next().unwrap_or_default().to_owned();
    words.fold(first, |name, word| name + pascal(word).as_str())
}

/// `tcp-tsecho` as `TcpTsecho`, for types.
pub fn pascal(name: &str) -> String {
    let name = camel(name);
    name.get(..1).unwrap_or_default().to_ascii_uppercase() + name.get(1..).unwrap_or_default()
}

/// masscan compares names without `-`, `.`, `_` or case, and up to a `[`.
fn same_name(a: &str, b: &str) -> bool {
    let fold = |s: &str| -> String {
        let s = s.split('[').next().unwrap_or_default();
        s.chars().filter(|c| !"-._".contains(*c)).map(|c| c.to_ascii_lowercase()).collect()
    };
    fold(a) == fold(b)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Effect {
    Read,
    Process,
    State,
    Network,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Sync,
    Job,
    Stream,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Accepts {
    Scan,
    Convert,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Operation {
    pub id: String,
    pub title: String,
    pub summary: String,
    pub method: String,
    pub path: String,
    pub effect: Effect,
    pub mode: Mode,
    #[serde(default)]
    pub destructive: bool,
    pub accepts: Option<Accepts>,
    #[serde(default)]
    pub input: Map<String, Value>,
    #[serde(default)]
    pub required: Vec<String>,
    pub output: Value,
    pub example: Value,
}

impl Operation {
    /// `scan.run` is the MCP and WebMCP tool `masscan_scan_run`.
    pub fn tool(&self) -> String {
        format!("masscan_{}", self.id.replace('.', "_"))
    }

    /// `scan.run` is the command `masscand scan run`.
    pub fn command(&self) -> String {
        self.id.replace(['.', '_'], " ").replacen(' ', "\0", 1).replace(' ', "-").replace('\0', " ")
    }

    /// `scan.run` is the GraphQL field `scanRun`, under the root its effect and mode call for.
    pub fn graphql(&self) -> String {
        let root = match (self.mode, self.effect) {
            (Mode::Stream, _) => "subscription",
            (_, Effect::Read | Effect::Process) => "query",
            _ => "mutation",
        };
        format!("{root} {}", camel(&self.id))
    }

    /// Readable without input, so also an MCP resource.
    pub fn resource(&self) -> Option<String> {
        (self.method == "GET" && self.effect == Effect::Read && self.required.is_empty())
            .then(|| format!("masscan://{}", self.id.replace('.', "/")))
    }

    pub fn annotations(&self) -> Value {
        let reads = matches!(self.effect, Effect::Read | Effect::Process);
        json!({
            "title": self.title,
            "readOnlyHint": reads,
            "destructiveHint": self.destructive,
            "idempotentHint": reads || self.destructive,
            "openWorldHint": self.effect == Effect::Network,
        })
    }
}

/// What a switch of the operator is about.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    /// What is served.
    Surface,
    /// How, and within which limits; also in the configuration file.
    Setting,
    /// What this one start does; on the command line only.
    Start,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Switch {
    pub name: String,
    pub role: Role,
    pub value: Option<String>,
    /// The JSON Schema of one value.
    pub schema: Value,
    pub default: Option<String>,
    #[serde(default)]
    pub repeat: bool,
    pub summary: String,
}

impl Switch {
    /// A word of the command line as this switch's type. A switch without a value is simply on.
    pub fn typed(&self, word: &str) -> Result<Value, Fault> {
        let value = scalar(&self.schema, word);
        if jsonschema::is_valid(&self.schema, &value) {
            return Ok(value);
        }
        let takes = self.value.as_deref().unwrap_or("true|false");
        Err(Fault::invalid(format!("--{} takes {takes}, not {word:?}", self.name)))
    }

    pub fn is_path(&self) -> bool {
        self.value.as_deref() == Some("PATH")
    }
}

/// Where every operation is in the HTTP API.
pub const API: &str = "/api/v1/";

#[derive(Deserialize)]
struct OptionFile {
    options: Vec<Opt>,
}
#[derive(Deserialize)]
struct SwitchFile {
    switches: Vec<Switch>,
}
#[derive(Deserialize)]
struct OperationFile {
    operations: Vec<Operation>,
    definitions: Map<String, Value>,
}

#[derive(Debug)]
pub struct Contract {
    pub options: Vec<Opt>,
    pub operations: Vec<Operation>,
    pub switches: Vec<Switch>,
    pub definitions: Map<String, Value>,
    pub fingerprint: String,
}

static CONTRACT: LazyLock<Contract> = LazyLock::new(|| {
    Contract::parse(OPTIONS, OPERATIONS, SWITCHES).expect("the embedded contract is valid")
});

/// Files and arguments that make masscan do what an input says.
#[derive(Debug, Default)]
pub struct Prepared {
    pub conf: String,
    pub argv: Vec<String>,
    pub files: Vec<(String, Vec<u8>)>,
}

impl Contract {
    pub fn get() -> &'static Self {
        &CONTRACT
    }

    /// Reads the three files and refuses a contract that contradicts itself, naming every fault.
    pub fn parse(options: &str, operations: &str, switches: &str) -> Result<Self, String> {
        let bad = |e: serde_yaml_ng::Error| e.to_string();
        let opts: OptionFile = serde_yaml_ng::from_str(options).map_err(bad)?;
        let ops: OperationFile = serde_yaml_ng::from_str(operations).map_err(bad)?;
        let sws: SwitchFile = serde_yaml_ng::from_str(switches).map_err(bad)?;
        let contract = Self {
            options: opts.options,
            operations: ops.operations,
            switches: sws.switches,
            definitions: ops.definitions,
            fingerprint: sha256(format!("{options}\0{operations}\0{switches}").as_bytes()),
        };
        let faults = contract.faults();
        if faults.is_empty() { Ok(contract) } else { Err(faults.join("\n")) }
    }

    fn faults(&self) -> Vec<String> {
        let mut out = Vec::new();
        let mut seen = BTreeSet::new();
        let names = self.options.iter().flat_map(|o| o.aliases.iter().chain([&o.name]));
        for name in names.chain(self.options.iter().flat_map(|o| &o.short)) {
            if !seen.insert(name.clone()) {
                out.push(format!("option name {name} is declared twice"));
            }
        }
        for o in &self.options {
            let target = o.operation.as_deref();
            if (o.reach == Use::Operation) != target.is_some_and(|t| self.operation(t).is_some()) {
                out.push(format!("option {} names no operation of the contract", o.name));
            }
            let complete = o.schema.is_some() && o.encode.is_some() && o.summary.is_some();
            if o.is_input() != complete {
                out.push(format!(
                    "option {} needs schema, encode and summary as an input, and only then",
                    o.name
                ));
            }
        }
        for p in &self.operations {
            for key in [p.id.clone(), format!("{} {}", p.method, p.path)] {
                if !seen.insert(key.clone()) {
                    out.push(format!("operation {key} is declared twice"));
                }
            }
            // The web page reaches the same operation under a prefix of its own.
            if !p.path.starts_with(API) {
                out.push(format!("operation {} has a path outside {API}", p.id));
            }
            for r in &p.required {
                if !p.input.contains_key(r) {
                    out.push(format!("operation {} requires {r}, which it does not declare", p.id));
                }
            }
            for part in p.path.split('/').filter_map(|s| s.strip_prefix('{')) {
                if !p.required.iter().any(|r| part.trim_end_matches('}') == r) {
                    out.push(format!(
                        "operation {} has {{{part} in its path and does not require it",
                        p.id
                    ));
                }
            }
        }
        for s in &self.switches {
            if !seen.insert(format!("--{}", s.name)) {
                out.push(format!("switch {} is declared twice", s.name));
            }
            if s.default.as_ref().is_some_and(|d| s.typed(d).is_err()) {
                out.push(format!("the default of switch {} is not one of its values", s.name));
            }
            if s.value.is_some() == (s.schema["type"] == "boolean") {
                out.push(format!("switch {} takes a value, or it is true or false", s.name));
            }
        }
        let mut refs = BTreeSet::new();
        for v in self.operations.iter().flat_map(|p| p.input.values().chain([&p.output])) {
            collect_refs(v, &mut refs);
        }
        self.definitions.values().for_each(|v| collect_refs(v, &mut refs));
        out.extend(
            refs.iter()
                .filter(|r| !self.definitions.contains_key(*r))
                .map(|r| format!("no definition {r}")),
        );
        out
    }

    pub fn operation(&self, id: &str) -> Option<&Operation> {
        self.operations.iter().find(|o| o.id == id)
    }

    pub fn option(&self, name: &str) -> Option<&Opt> {
        self.options.iter().find(|o| o.answers_to(name))
    }

    /// The options an operation takes besides its own input.
    pub fn accepted(&self, op: &Operation) -> impl Iterator<Item = &Opt> {
        let accepts = op.accepts;
        self.options.iter().filter(move |o| match accepts {
            Some(Accepts::Scan) => o.is_input(),
            Some(Accepts::Convert) => o.convert,
            None => false,
        })
    }

    /// The JSON Schema of an operation's input; `at` is where its definitions live, or `None` to
    /// write them out in place, which every MCP and WebMCP client can read.
    pub fn input_schema(&self, op: &Operation, at: Option<&str>) -> Value {
        let mut properties = Map::new();
        for (name, schema) in &op.input {
            properties.insert(name.clone(), self.expand(schema, at));
        }
        for o in self.accepted(op) {
            let mut schema = o.schema.clone().unwrap_or_default();
            schema["description"] = json!(o.summary);
            if !o.secret {
                schema["examples"] = json!([o.example]);
            }
            properties.insert(o.name.clone(), schema);
        }
        let mut out =
            json!({"type": "object", "additionalProperties": false, "properties": properties});
        if !op.required.is_empty() {
            out["required"] = json!(op.required);
        }
        out["examples"] = json!([op.example]);
        out
    }

    pub fn output_schema(&self, op: &Operation, at: Option<&str>) -> Value {
        self.expand(&op.output, at)
    }

    /// Resolves `ref: X`, in place or to `<at>X`.
    pub fn expand(&self, value: &Value, at: Option<&str>) -> Value {
        match value {
            Value::Object(m) => match (m.get("ref").and_then(Value::as_str), at) {
                (Some(name), Some(at)) => json!({"$ref": format!("{at}{name}")}),
                (Some(name), None) => self.expand(&self.definitions[name], None),
                _ => {
                    Value::Object(m.iter().map(|(k, v)| (k.clone(), self.expand(v, at))).collect())
                }
            },
            Value::Array(a) => Value::Array(a.iter().map(|v| self.expand(v, at)).collect()),
            v => v.clone(),
        }
    }

    /// Translates a validated input. `dir` is where the caller will write `files`.
    pub fn prepare(&self, input: &Map<String, Value>, dir: &str) -> Result<Prepared, Fault> {
        let mut out = Prepared::default();
        for o in self.options.iter().filter(|o| o.is_input()) {
            let (Some(value), Some(encode)) = (input.get(&o.name), o.encode) else { continue };
            let mut line = |name: &str, value: String| -> Result<(), Fault> {
                if value.chars().any(char::is_control) || value.trim() != value || value.is_empty()
                {
                    return Err(Fault::invalid(format!(
                        "{}: a value may not be empty, start or end with a space, or hold control characters",
                        o.name
                    )));
                }
                out.conf.push_str(&format!("{name} = {value}\n"));
                Ok(())
            };
            let items = value.as_array().map(Vec::as_slice).unwrap_or_default();
            if let Some(file) = &o.file {
                if value == true {
                    line(&o.name, file.clone())?;
                }
                continue;
            }
            match encode {
                Encode::Value if o.reach == Use::Content => {
                    let name = format!("{}.in", o.name);
                    line(&o.name, format!("{dir}/{name}"))?;
                    out.files.push((name, decode(o, value)?));
                }
                Encode::Value => line(&o.name, text(value))?,
                Encode::Switch if value == true => line(&o.name, "true".into())?,
                Encode::Switch => {}
                Encode::List => items.iter().try_for_each(|v| line(&o.name, text(v)))?,
                Encode::Csv if items.is_empty() => {}
                Encode::Csv => line(&o.name, items.iter().map(text).collect::<Vec<_>>().join(","))?,
                Encode::Indexed => {
                    for (i, v) in items.iter().enumerate() {
                        line(&format!("{}[{i}]", o.name), text(v))?;
                    }
                }
                Encode::IndexedPort => {
                    for v in items {
                        let name = format!("{}[{}]", o.name, v["port"]);
                        if o.reach == Use::Content {
                            let file = format!("{}-{}.in", o.name, v["port"]);
                            line(&name, format!("{dir}/{file}"))?;
                            out.files.push((file, decode(o, &v["data"])?));
                        } else {
                            line(&name, text(&v["data"]))?;
                        }
                    }
                }
                Encode::Argv => {
                    let map = o.argv.as_ref().expect("an argv option maps its values");
                    match map.get("flag") {
                        Some(flag) => {
                            (0..value.as_u64().unwrap_or(0)).for_each(|_| out.argv.push(text(flag)))
                        }
                        None => out.argv.extend(
                            items.iter().map(|v| text(&map[v.as_str().unwrap_or_default()])),
                        ),
                    }
                }
            }
        }
        Ok(out)
    }

    /// The reverse of `prepare`: a configuration file's text as typed options, and what it left out.
    pub fn read_conf(&self, conf: &str) -> (Map<String, Value>, Vec<Value>) {
        let (mut options, mut skipped) = (Map::new(), Vec::new());
        for (i, raw) in conf.lines().enumerate() {
            let line = raw.trim();
            let Some((name, value)) = line.split_once('=') else { continue };
            if line.starts_with(|c: char| c.is_ascii_punctuation()) {
                continue;
            }
            let (name, value) = (name.trim(), value.trim());
            let mut skip =
                |reason: &str| skipped.push(json!({"line": i + 1, "name": name, "reason": reason}));
            match self.option(name) {
                None => skip("masscan knows no such option"),
                Some(o) if o.reach == Use::Content => {
                    skip("names a file; send its content instead")
                }
                Some(o) if o.reach == Use::Artifact => {
                    options.insert(o.name.clone(), json!(true));
                }
                Some(o) if !o.is_input() => {
                    let to = o.operation.as_ref().map(|t| format!("use the operation {t}"));
                    skip(o.reason.as_ref().or(to.as_ref()).map_or("", String::as_str));
                }
                Some(o) => match self.read_value(o, name, value, options.get(&o.name)) {
                    Some(v) => drop(options.insert(o.name.clone(), v)),
                    None => skip("the value does not fit the option"),
                },
            }
        }
        (options, skipped)
    }

    /// One textual value as the option's type, added to what the option already holds. Shared by
    /// the configuration reader and the command line.
    pub fn read_value(
        &self,
        o: &Opt,
        name: &str,
        value: &str,
        held: Option<&Value>,
    ) -> Option<Value> {
        let schema = o.schema.as_ref()?;
        let index = || -> u64 {
            name.split_once('[')
                .and_then(|(_, r)| r.trim_end_matches(']').parse().ok())
                .unwrap_or(0)
        };
        let mut list = held.and_then(Value::as_array).cloned().unwrap_or_default();
        let out = match o.encode? {
            Encode::Csv => {
                list.extend(value.split(',').filter(|s| !s.is_empty()).map(|s| json!(s)));
                json!(list)
            }
            Encode::IndexedPort => {
                list.push(json!({"port": index(), "data": value}));
                json!(list)
            }
            Encode::List | Encode::Indexed | Encode::Argv if schema["type"] == "array" => {
                list.push(scalar(&schema["items"], value));
                json!(list)
            }
            _ => scalar(schema, value),
        };
        jsonschema::is_valid(schema, &out).then_some(out)
    }
}

/// Text as the JSON type a schema asks for; text that does not fit stays text, for the validator.
pub fn scalar(schema: &Value, value: &str) -> Value {
    let kinds = schema["anyOf"].as_array().cloned().unwrap_or_else(|| vec![schema.clone()]);
    let kinds: Vec<&str> = kinds.iter().filter_map(|k| k["type"].as_str()).collect();
    let lower = value.to_ascii_lowercase();
    if kinds.contains(&"integer") || kinds.contains(&"number") {
        if let Ok(n) = value.parse::<i64>() {
            return json!(n);
        }
        if let (true, Ok(n)) = (kinds.contains(&"number"), value.parse::<f64>()) {
            return json!(n);
        }
    }
    if kinds.contains(&"boolean") {
        match lower.as_str() {
            "true" | "yes" | "on" | "1" | "" => return json!(true),
            "false" | "no" | "off" | "0" => return json!(false),
            _ => {}
        }
    }
    json!(value)
}

fn decode(o: &Opt, value: &Value) -> Result<Vec<u8>, Fault> {
    let text = value.as_str().unwrap_or_default();
    if o.content.is_none() {
        return Ok(text.into());
    }
    BASE64.decode(text).map_err(|e| Fault::invalid(format!("{}: not base64: {e}", o.name)))
}

pub fn text(value: &Value) -> String {
    value.as_str().map_or_else(|| value.to_string(), str::to_owned)
}

fn collect_refs(value: &Value, out: &mut BTreeSet<String>) {
    match value {
        Value::Object(m) => {
            out.extend(m.get("ref").and_then(Value::as_str).map(str::to_owned));
            m.values().for_each(|v| collect_refs(v, out));
        }
        Value::Array(a) => a.iter().for_each(|v| collect_refs(v, out)),
        _ => {}
    }
}

pub fn sha256(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// The words that make masscan's front door start the server, read from its source.
fn service_words(front_door: &str) -> BTreeSet<String> {
    let list = front_door.split("service_words[] = {").nth(1).unwrap_or_default();
    let list = list.split('}').next().unwrap_or_default();
    let words = list.split('"').skip(1).step_by(2);
    words.map(|w| w.trim_start_matches('-').to_owned()).collect()
}

/// The names masscan's source parses, read from the source itself: the inventory the contract is
/// measured against, made without looking at the contract.
pub fn source_names(main_conf: &str, front_door: &str) -> BTreeSet<String> {
    let first =
        front_door.split("strcmp(argv[1], \"--").skip(1).filter_map(|s| s.split('"').next());
    let mut names: BTreeSet<String> = first.map(str::to_owned).collect();
    names.extend(service_words(front_door));
    let between = |from: &str, to: &str| -> &str {
        let start = main_conf.find(from).map_or(main_conf.len(), |i| i + from.len());
        let rest = &main_conf[start..];
        &rest[..rest.find(to).unwrap_or(rest.len())]
    };
    let quoted =
        |s: &str| -> Vec<String> { s.split('"').skip(1).step_by(2).map(str::to_owned).collect() };
    for row in
        between("config_parameters[] = {", "\n};").lines().filter(|l| l.trim().starts_with("{\""))
    {
        let row = row.split("/*").next().unwrap_or_default();
        names.extend(quoted(row).into_iter().filter(|n| n != "SPACE"));
    }
    let chain = between("\nmasscan_set_parameter(struct Masscan", "\nstatic bool\nis_numable");
    let calls = chain.split("EQUALS(\"").skip(1).filter_map(|call| call.split_once('"'));
    let ours = calls.filter(|(_, rest)| rest.trim_start_matches([',', ' ']).starts_with("name)"));
    names.extend(ours.map(|(name, _)| name.to_owned()));
    let line = between("\nmasscan_command_line(struct Masscan", "\n}\n");
    for call in line.split("EQUALS(\"").skip(1) {
        names.extend(call.split('"').next().map(str::to_owned));
    }
    // `case 'x':` of the single-dash switch, and the second letter nested below it. A letter whose
    // block never reads the rest of its own word only leads on to the second one.
    for block in line.split("\n            case '").skip(1) {
        let Some(outer) = block.chars().next() else { continue };
        let inner: Vec<char> =
            block.split(" case '").skip(1).filter_map(|c| c.chars().next()).collect();
        if inner.is_empty() || block.contains("argv[i]+2") {
            names.insert(format!("-{outer}"));
        }
        names.extend(inner.iter().map(|c| format!("-{outer}{c}")));
    }
    names
}

/// What an option takes, as its row in masscan's own table of parameters says.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Takes {
    /// `F_BOOL`: stands alone, or with true or false.
    Switch,
    /// `F_NUMABLE`: stands alone, or with a number.
    Number,
    Value,
}

/// Each row of masscan's table: the option's names, its own first, and what it takes.
fn source_rows(main_conf: &str) -> Vec<(Vec<String>, Takes)> {
    let table = main_conf.split("config_parameters[] = {").nth(1).unwrap_or_default();
    let table = table.split("\n};").next().unwrap_or_default();
    let row = |line: &str| {
        let line = line.trim().strip_prefix('{')?.split("/*").next()?;
        let names = line.split('"').skip(1).step_by(2).map(str::to_owned).collect::<Vec<_>>();
        let takes = match line {
            l if l.contains("F_BOOL") => Takes::Switch,
            l if l.contains("F_NUMABLE") => Takes::Number,
            _ => Takes::Value,
        };
        (names.first()? != "SPACE").then_some((names, takes))
    };
    table.lines().filter_map(row).collect()
}

/// The contract's entry for a row, as far as the source can say it. Only a person can say what the
/// option means and whether a caller may set it, so nothing is exposed by this alone.
fn inferred(names: &[String], takes: Takes) -> String {
    let schema = match takes {
        Takes::Switch => "type: boolean",
        Takes::Number => "anyOf: [{type: integer}, {type: boolean}]",
        Takes::Value => "type: string",
    };
    let encode = if takes == Takes::Switch { "switch" } else { "value" };
    format!(
        "name: {}, aliases: {:?}, use: input, encode: {encode}, schema: {{{schema}}}",
        names[0],
        &names[1..]
    )
}

/// What the source knows and the contract does not, the other way round, and types that disagree.
pub fn closure(contract: &Contract, main_conf: &str, front_door: &str) -> (usize, Vec<String>) {
    let source = source_names(main_conf, front_door);
    let rows = source_rows(main_conf);
    let declared: BTreeSet<String> = contract
        .options
        .iter()
        .flat_map(|o| {
            let long = (!o.pseudo).then_some(&o.name).into_iter().chain(&o.aliases);
            long.chain(&o.short).cloned().collect::<Vec<_>>()
        })
        .collect();
    let mut gaps: Vec<String> = source
        .difference(&declared)
        .map(|n| {
            let row = rows.iter().find(|(names, _)| names.first() == Some(n));
            let entry =
                row.map(|(names, takes)| format!("; inferred: {}", inferred(names, *takes)));
            let entry = entry.unwrap_or_default();
            format!("masscan parses {n}, the contract does not name it{entry}")
        })
        .collect();
    gaps.extend(
        declared
            .difference(&source)
            .map(|n| format!("the contract names {n}, masscan does not parse it")),
    );
    let doors = service_words(front_door);
    let starts = contract.switches.iter().filter(|s| s.role != Role::Setting);
    let starts: BTreeSet<String> = starts.map(|s| s.name.clone()).collect();
    for name in doors.symmetric_difference(&starts) {
        gaps.push(format!(
            "--{name} starts the server here or in masscan's front door, not in both"
        ));
    }
    for (names, takes) in &rows {
        // An artifact is a yes or no here and a file name there; the server chooses the file.
        let held = contract.options.iter().find(|o| o.name == names[0] && o.reach == Use::Input);
        let Some(schema) = held.and_then(|o| o.schema.as_ref()) else { continue };
        let kinds = schema["anyOf"].as_array().map_or(vec![schema], |a| a.iter().collect());
        let takes_a = |kind: &str| kinds.iter().any(|k| k["type"] == kind);
        let fits = match takes {
            Takes::Switch => takes_a("boolean"),
            Takes::Number => takes_a("boolean") && takes_a("integer"),
            Takes::Value => !takes_a("boolean"),
        };
        if !fits {
            gaps.push(format!("the contract's type of {} is not masscan's {takes:?}", names[0]));
        }
    }
    (source.len(), gaps)
}
