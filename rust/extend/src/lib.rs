//! Packages of handlers: what a manifest may say, where packages are kept, the sandbox their code runs
//! in, the trial on their own fixtures, and which generation of a rule does which work.
//! `docs/surfaces/handlers.md` is the interface; adr-0012 is the decision.

use std::fmt;

pub mod limits;
pub mod manifest;
pub mod package;
pub mod rights;
pub mod sandbox;
pub mod slot;
pub mod store;
pub mod trial;

pub use manifest::Manifest;
pub use package::Package;
pub use sandbox::{Compiled, Fault, FaultKind, Instance, Observation, Sandbox, Severity};
pub use slot::{Refused, Slot, Stamp};
pub use store::Store;

/// What is wrong, and in which file; the line when the file's parser gave one.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Error {
    pub file: String,
    pub line: Option<usize>,
    pub message: String,
}

impl Error {
    pub(crate) fn new(file: &str, message: impl Into<String>) -> Self {
        Self { file: file.into(), line: None, message: message.into() }
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self.line {
            Some(line) => write!(f, "{}:{line}: {}", self.file, self.message),
            None => write!(f, "{}: {}", self.file, self.message),
        }
    }
}

impl std::error::Error for Error {}

/// SHA-256 as lower-case hex.
pub fn sha256(bytes: &[u8]) -> String {
    use sha2::Digest;
    sha2::Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}
