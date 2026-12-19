//! `manifest.yaml`: every field of the table in `docs/surfaces/handlers.md`, each checked, an unknown
//! one refused.

use crate::{Error, limits::CEILING, rights};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// The file a package's manifest is in.
pub const FILE: &str = "manifest.yaml";
/// What `schema` says.
pub const SCHEMA: &str = "masscan.extension/v1";
/// The interface of the code.
pub const ABI: u32 = 1;
/// The ids of `proofs/Packet/Audit.lean` a handler may rest on.
pub const PROOFS: &[&str] = &[
    "scope",
    "graph",
    "read",
    "lease",
    "store",
    "generation",
    "reload",
    "retire",
    "pinning",
    "cursor",
    "effect",
    "budget",
];

/// What a package is. Each kind has its own checks; a new kind is one more variant here.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Kind {
    PacketHandler,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Runtime {
    Rhai,
    Wasm,
}

impl Runtime {
    /// The ending of the code's file name.
    pub fn ending(self) -> &'static str {
        match self {
            Self::Rhai => ".rhai",
            Self::Wasm => ".wasm",
        }
    }
}

/// What a handler takes; the number is a record's `kind` in a batch.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Input {
    Packet = 1,
    Flow = 2,
    Dns = 3,
    Http = 4,
}

/// Link types, with the number pcap gives them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Link {
    Null = 0,
    Ethernet = 1,
    Raw = 101,
    Sll = 113,
    Sll2 = 276,
}

/// How long a handler's variables live.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum State {
    None,
    Capture,
    Flow,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields)]
pub struct Budget {
    pub fuel: u64,
    pub memory_pages: u64,
    pub batch_records: u64,
    pub batch_bytes: u64,
    pub output_bytes: u64,
    pub queue_batches: u64,
}

impl Budget {
    fn named(&self) -> [(&'static str, u64); 6] {
        [
            ("fuel", self.fuel),
            ("memory-pages", self.memory_pages),
            ("batch-records", self.batch_records),
            ("batch-bytes", self.batch_bytes),
            ("output-bytes", self.output_bytes),
            ("queue-batches", self.queue_batches),
        ]
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Fixture {
    pub pcap: String,
    pub expect: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub config: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Manifest {
    pub schema: String,
    pub kind: Kind,
    pub id: String,
    pub version: String,
    pub title: String,
    pub description: String,
    pub runtime: Runtime,
    pub abi: u32,
    pub entry: String,
    pub sha256: String,
    pub input: Input,
    pub links: Vec<Link>,
    pub prefilter: String,
    pub state: State,
    pub rights: Vec<String>,
    pub config: Value,
    pub output: Value,
    pub budget: Budget,
    pub fixtures: Vec<Fixture>,
    pub bench: String,
    pub proofs: Vec<String>,
}

/// Lower-case letters, digits and dashes, 1 to 64 of them.
pub fn is_id(text: &str) -> bool {
    (1..=64).contains(&text.len())
        && text.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// A file name of a package: no path part, nothing hidden, 1 to 128 plain characters.
pub fn is_name(text: &str) -> bool {
    (1..=128).contains(&text.len())
        && !text.starts_with('.')
        && text.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
}

fn line(text: &str, most: usize) -> bool {
    !text.trim().is_empty() && text.len() <= most && !text.contains(['\n', '\r'])
}

fn unique<T: PartialEq>(items: &[T]) -> bool {
    items.iter().enumerate().all(|(i, item)| !items[..i].contains(item))
}

fn ensure(holds: bool, message: impl FnOnce() -> String) -> Result<(), String> {
    if holds { Ok(()) } else { Err(message()) }
}

impl Manifest {
    /// Reads and checks a manifest; an error names the file, and the line when YAML gives one.
    pub fn parse(text: &str) -> Result<Self, Error> {
        let manifest: Self = serde_yaml_ng::from_str(text).map_err(|e| Error {
            file: FILE.into(),
            line: e.location().map(|at| at.line()),
            message: e.to_string(),
        })?;
        manifest.check().map_err(|message| Error::new(FILE, message))?;
        Ok(manifest)
    }

    /// The rights asked for, as bits.
    pub fn rights(&self) -> u64 {
        rights::bits(&self.rights).unwrap_or(0)
    }

    fn check(&self) -> Result<(), String> {
        ensure(self.schema == SCHEMA, || format!("schema is {SCHEMA}, not {}", self.schema))?;
        ensure(is_id(&self.id), || format!("id {:?} is not 1 to 64 of a-z, 0-9 and -", self.id))?;
        let parts: Vec<_> = self.version.split('.').collect();
        let numeric =
            |p: &&str| !p.is_empty() && p.len() <= 9 && p.bytes().all(|b| b.is_ascii_digit());
        ensure(parts.len() == 3 && parts.iter().all(numeric), || {
            format!("version {:?} is not major.minor.patch", self.version)
        })?;
        ensure(line(&self.title, 100), || "title is one line of at most 100 bytes".into())?;
        ensure(line(&self.description, 400), || {
            "description is one paragraph of at most 400 bytes".into()
        })?;
        ensure(self.abi == ABI, || format!("abi is {ABI}, not {}", self.abi))?;
        let ending = self.runtime.ending();
        ensure(is_name(&self.entry) && self.entry.ends_with(ending), || {
            format!("entry {:?} is a file name that ends with {ending}", self.entry)
        })?;
        let hex = |b: u8| b.is_ascii_digit() || (b'a'..=b'f').contains(&b);
        ensure(self.sha256.len() == 64 && self.sha256.bytes().all(hex), || {
            "sha256 is 64 lower-case hex digits".into()
        })?;
        ensure(!self.links.is_empty() && unique(&self.links), || {
            "links names each link type once, at least one".into()
        })?;
        ensure(self.prefilter.len() <= 1024 && !self.prefilter.contains(['\n', '\r']), || {
            "prefilter is one line of at most 1024 bytes".into()
        })?;
        rights::bits(&self.rights).map_err(|e| format!("rights: {e}"))?;
        ensure(unique(&self.rights), || "rights names each right once".into())?;
        ensure(self.state != State::Flow || self.input == Input::Flow, || {
            "state flow needs input flow: only flow input sees the end of a flow".into()
        })?;
        for (name, schema) in [("config", &self.config), ("output", &self.output)] {
            ensure(schema.get("type") == Some(&Value::from("object")), || {
                format!("{name} is a JSON Schema of type object")
            })?;
            jsonschema::validator_for(schema).map_err(|e| format!("{name}: {e}"))?;
        }
        self.settings(None).map_err(|e| format!("config: its defaults: {e}"))?;
        for ((name, asked), (_, most)) in self.budget.named().into_iter().zip(CEILING.named()) {
            ensure((1..=most).contains(&asked), || {
                format!("budget.{name} is 1 to {most}, not {asked}")
            })?;
        }
        ensure(!self.fixtures.is_empty(), || "fixtures lists at least one".into())?;
        for (i, f) in self.fixtures.iter().enumerate() {
            ensure(is_name(&f.pcap) && f.pcap.ends_with(".pcap"), || {
                format!("fixtures[{i}].pcap is a file name that ends with .pcap")
            })?;
            ensure(is_name(&f.expect) && f.expect.ends_with(".json"), || {
                format!("fixtures[{i}].expect is a file name that ends with .json")
            })?;
            self.settings(f.config.as_ref()).map_err(|e| format!("fixtures[{i}].config: {e}"))?;
        }
        ensure(self.fixtures.iter().any(|f| f.pcap == self.bench), || {
            format!("bench {:?} is the pcap of one of the fixtures", self.bench)
        })?;
        for proof in &self.proofs {
            ensure(PROOFS.contains(&proof.as_str()), || format!("proofs: no claim {proof:?}"))?;
        }
        ensure(unique(&self.proofs), || "proofs names each claim once".into())
    }

    /// The settings a handler runs with: what is given, then the defaults of `config`, checked
    /// against it.
    pub fn settings(&self, given: Option<&Value>) -> Result<Value, String> {
        let mut out = match given {
            None => Map::new(),
            Some(Value::Object(given)) => given.clone(),
            Some(_) => return Err("settings are an object".into()),
        };
        let properties = self.config.get("properties").and_then(Value::as_object);
        for (key, property) in properties.into_iter().flatten() {
            if let (false, Some(default)) = (out.contains_key(key), property.get("default")) {
                out.insert(key.clone(), default.clone());
            }
        }
        let out = Value::Object(out);
        let schema = jsonschema::validator_for(&self.config).map_err(|e| e.to_string())?;
        schema.validate(&out).map_err(|e| e.to_string())?;
        Ok(out)
    }
}
