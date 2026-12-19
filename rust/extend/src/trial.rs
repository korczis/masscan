//! The trial of a package on its own fixtures: each pcap is turned into batches, run through a fresh
//! instance, and what it says is compared with what the fixture expects. Key order does not count;
//! every difference is reported with where it is. A fixture may instead expect a fault, written
//! as `{"fault": "<kind>"}`: then it passes when the handler fails with that kind and no other way.

use crate::manifest::Manifest;
use crate::package::Package;
use crate::sandbox::{Compiled, Fault};
use serde::Serialize;
use serde_json::Value;

/// Turns a pcap into the batches a handler of this manifest is given.
pub type Batcher<'a> = &'a dyn Fn(&Manifest, &[u8]) -> Result<Vec<Vec<u8>>, String>;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Outcome {
    pub pcap: String,
    pub batches: usize,
    pub observations: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fault: Option<Fault>,
    /// The kind of fault the fixture expects, when it expects one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expected: Option<String>,
    pub differences: Vec<String>,
}

impl Outcome {
    pub fn passed(&self) -> bool {
        let kind = self.fault.as_ref().map(|f| serde_json::to_value(f.kind).unwrap_or_default());
        let fault_ok = match (&kind, &self.expected) {
            (None, None) => true,
            (Some(kind), Some(want)) => kind == want.as_str(),
            _ => false,
        };
        fault_ok && self.differences.is_empty()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Report {
    pub id: String,
    pub fixtures: Vec<Outcome>,
}

impl Report {
    pub fn passed(&self) -> bool {
        self.fixtures.iter().all(Outcome::passed)
    }
}

/// Runs every fixture of `package` on `compiled`; each call may take `ticks`.
pub fn trial(compiled: &Compiled, package: &Package, batches: Batcher, ticks: u64) -> Report {
    let manifest = package.manifest();
    let fixtures = manifest.fixtures.iter().map(|fixture| {
        let mut outcome = Outcome {
            pcap: fixture.pcap.clone(),
            batches: 0,
            observations: 0,
            fault: None,
            expected: None,
            differences: Vec::new(),
        };
        let expected: Value =
            serde_json::from_slice(package.file(&fixture.expect).unwrap()).unwrap();
        let fault = expected.as_object().filter(|o| o.len() == 1).and_then(|o| o.get("fault"));
        outcome.expected = fault.and_then(Value::as_str).map(str::to_owned);
        let got = batches(manifest, package.file(&fixture.pcap).unwrap())
            .map_err(|e| outcome.differences.push(format!("{}: {e}", fixture.pcap)))
            .ok()
            .and_then(|batches| {
                outcome.batches = batches.len();
                let run = || -> Result<Vec<Value>, Fault> {
                    let mut instance = compiled.instantiate(ticks)?;
                    instance.configure(fixture.config.as_ref())?;
                    let mut said = Vec::new();
                    for batch in &batches {
                        let seen = instance.handle(batch)?;
                        said.extend(seen.iter().map(|o| serde_json::to_value(o).unwrap()));
                    }
                    Ok(said)
                };
                run().map_err(|f| outcome.fault = Some(f)).ok()
            });
        match (got, &outcome.expected) {
            (Some(got), Some(want)) => {
                outcome.observations = got.len();
                outcome.differences.push(format!("$: a {want} fault was expected, and none came"));
            }
            (Some(got), None) => {
                outcome.observations = got.len();
                differ("$", Some(&expected), Some(&Value::Array(got)), &mut outcome.differences);
            }
            (None, _) => {}
        }
        outcome
    });
    Report { id: manifest.id.clone(), fixtures: fixtures.collect() }
}

fn show(value: Option<&Value>) -> String {
    value.map_or("nothing".into(), Value::to_string)
}

/// Every place where `got` is not `want`.
pub fn differ(at: &str, want: Option<&Value>, got: Option<&Value>, out: &mut Vec<String>) {
    match (want, got) {
        (Some(Value::Array(w)), Some(Value::Array(g))) => {
            for i in 0..w.len().max(g.len()) {
                differ(&format!("{at}[{i}]"), w.get(i), g.get(i), out);
            }
        }
        (Some(Value::Object(w)), Some(Value::Object(g))) => {
            let mut keys: Vec<_> = w.keys().chain(g.keys()).collect();
            keys.sort();
            keys.dedup();
            for key in keys {
                differ(&format!("{at}.{key}"), w.get(key), g.get(key), out);
            }
        }
        _ if want != got => out.push(format!("{at}: expected {}, got {}", show(want), show(got))),
        _ => {}
    }
}
