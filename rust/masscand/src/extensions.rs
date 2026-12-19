//! Extension kinds and admission. Two traits carry every decision about what may be installed and
//! what it may do, so that no operation decides it by a match on a kind's name:
//!
//! - [`ExtensionKind`] reads a package of one kind, checks it, says which rights it asks for and
//!   makes a checked package active. The `extensions.*` operations go through [`Registry`].
//! - [`Admission`] is what every caller (a request, a script, a handler) passes before it starts
//!   something: whatever it starts never gets more rights or retains more bytes than the caller has.
//!   Both checks run through the proved cores of `packet::proved`.

use crate::fault::{Code, Fault};
use extend::{Error, Package};
use packet::{account, proved};
use serde_json::{Value, json};
use std::collections::BTreeMap;

/// A package that passed its kind's checks, not yet active.
pub struct Checked {
    pub kind: &'static str,
    pub package: Package,
    /// What the checks found, for the caller to see.
    pub report: Value,
    pub passed: bool,
}

/// A package made active: its id and the revision new uses get.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Active {
    pub id: String,
    pub revision: u64,
}

/// What a caller holds: the rights and the bytes anything it starts may have.
pub trait Admission {
    /// The rights this caller holds.
    fn rights(&self) -> u64;
    /// The bytes everything it starts may retain at once.
    fn retained(&self) -> u64;

    /// The rights something that asks for `asked` gets. Each right it asks for must be one the
    /// caller holds, decided by `proved::effect`; one it does not hold refuses the whole request,
    /// because a handler that runs without a right it was written for says wrong things.
    fn grant(&self, asked: u64) -> Result<u64, Fault> {
        let held = self.rights();
        let missing: Vec<String> = (0..64)
            .map(|bit| 1u64 << bit)
            .filter(|right| asked & right != 0 && !proved::effect(*right, asked, held).ok)
            .map(|right| extend::rights::names(right).join(","))
            .collect();
        match missing.is_empty() {
            true => Ok(asked),
            false => {
                Err(Fault::new(Code::ScopeDenied, "it asks for rights the operator did not grant")
                    .with(missing))
            }
        }
    }

    /// Sets aside `count` times `each` bytes for every part, or refuses when they do not fit in
    /// what the caller may retain (`proved::budget`). Answers what is set aside.
    fn hold(&self, parts: &[(u64, u64)]) -> Result<u64, Fault> {
        account::set_aside(self.retained(), parts).ok_or_else(|| {
            Fault::invalid(format!(
                "together more than the {} bytes it may retain",
                self.retained()
            ))
        })
    }
}

/// An extension kind: how a package of it is read, checked, and made active.
pub trait ExtensionKind: Send + Sync {
    /// The `kind` its manifests name.
    fn kind(&self) -> &'static str;
    /// A first-party package of this kind under `handlers/`, which a test validates and breaks.
    fn example(&self) -> &'static str;
    /// Reads and checks a package. A refusal names the file and, where there is one, the line.
    fn validate(&self, files: BTreeMap<String, Vec<u8>>) -> Result<Checked, Fault>;
    /// The rights a checked package asks for.
    fn rights(&self, checked: &Checked) -> u64;
    /// Keeps a checked package as the next revision of its id and makes it active, after the
    /// caller's admission granted what it asks for.
    fn activate(&self, checked: Checked, caller: &dyn Admission) -> Result<Active, Fault>;
}

/// A refusal of a package, with where in it.
pub fn refused(error: Error) -> Fault {
    let at = match error.line {
        Some(line) => format!("{}:{line}", error.file),
        None => error.file.clone(),
    };
    Fault::invalid(format!("{at}: {}", error.message))
        .with(vec![json!({"file": error.file, "line": error.line}).to_string()])
}

/// The kinds this server knows; every `extensions.*` operation finds its kind here.
pub struct Registry<'a> {
    kinds: Vec<&'a dyn ExtensionKind>,
}

impl<'a> Registry<'a> {
    pub fn new(kinds: Vec<&'a dyn ExtensionKind>) -> Self {
        Self { kinds }
    }

    pub fn kinds(&self) -> impl Iterator<Item = &'a dyn ExtensionKind> + '_ {
        self.kinds.iter().copied()
    }

    /// The kind a package's manifest names. Only the manifest's `kind` line is read here; the kind
    /// itself reads the rest.
    pub fn of(&self, files: &BTreeMap<String, Vec<u8>>) -> Result<&'a dyn ExtensionKind, Fault> {
        let manifest = files.get("manifest.yaml").ok_or_else(|| {
            refused(Error {
                file: "manifest.yaml".into(),
                line: None,
                message: "there is none".into(),
            })
        })?;
        let text = String::from_utf8_lossy(manifest);
        let named = text.lines().enumerate().find_map(|(i, line)| {
            line.strip_prefix("kind:")
                .map(|k| (i + 1, k.trim().trim_matches(['"', '\'']).to_owned()))
        });
        let Some((line, name)) = named else {
            return Err(refused(Error {
                file: "manifest.yaml".into(),
                line: None,
                message: "it names no kind".into(),
            }));
        };
        self.kinds.iter().copied().find(|k| k.kind() == name).ok_or_else(|| {
            let known: Vec<&str> = self.kinds.iter().map(|k| k.kind()).collect();
            refused(Error {
                file: "manifest.yaml".into(),
                line: Some(line),
                message: format!("kind {name} is not one of {}", known.join(", ")),
            })
        })
    }

    /// Checks a package with its own kind.
    pub fn validate(&self, files: BTreeMap<String, Vec<u8>>) -> Result<Checked, Fault> {
        self.of(&files)?.validate(files)
    }

    /// Checks a package and makes it active, for a caller with this admission.
    pub fn install(
        &self,
        files: BTreeMap<String, Vec<u8>>,
        caller: &dyn Admission,
    ) -> Result<Active, Fault> {
        let kind = self.of(&files)?;
        let checked = kind.validate(files)?;
        if !checked.passed {
            return Err(Fault::invalid(format!(
                "{} failed its own fixtures",
                checked.package.manifest().id
            ))
            .with(vec![checked.report.to_string()]));
        }
        caller.grant(kind.rights(&checked))?;
        kind.activate(checked, caller)
    }
}
