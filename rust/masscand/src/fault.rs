//! The one error every surface reports: a code a program can act on, and words a person can.

use serde_json::{Value, json};

/// What went wrong. The names are the contract's (`definitions.Error`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Code {
    InvalidInput,
    Unauthorized,
    ScopeDenied,
    NotFound,
    Conflict,
    PrerequisiteMissing,
    Failed,
    Internal,
}

impl Code {
    /// Name, HTTP status, exit status of the command line, and whether trying again can help.
    const fn facts(self) -> (&'static str, u16, i32, bool) {
        match self {
            Self::InvalidInput => ("invalid_input", 400, 2, false),
            Self::Unauthorized => ("unauthorized", 401, 3, false),
            Self::ScopeDenied => ("scope_denied", 403, 3, false),
            Self::NotFound => ("not_found", 404, 4, false),
            Self::Conflict => ("conflict", 409, 5, false),
            Self::PrerequisiteMissing => ("prerequisite_missing", 503, 6, true),
            Self::Failed => ("failed", 502, 1, true),
            Self::Internal => ("internal", 500, 1, true),
        }
    }

    pub const fn name(self) -> &'static str {
        self.facts().0
    }

    pub const fn status(self) -> u16 {
        self.facts().1
    }

    pub const fn exit(self) -> i32 {
        self.facts().2
    }
}

#[derive(Debug, Clone)]
pub struct Fault {
    pub code: Code,
    pub message: String,
    pub details: Vec<String>,
}

impl Fault {
    pub fn new(code: Code, message: impl Into<String>) -> Self {
        Self { code, message: message.into(), details: Vec::new() }
    }

    pub fn with(mut self, details: Vec<String>) -> Self {
        self.details = details;
        self
    }

    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new(Code::InvalidInput, message)
    }

    pub fn json(&self) -> Value {
        json!({"error": {
            "code": self.code.name(),
            "message": self.message,
            "retry": self.code.facts().3,
            "details": self.details,
        }})
    }
}

impl From<std::io::Error> for Fault {
    fn from(e: std::io::Error) -> Self {
        Self::new(Code::Internal, e.to_string())
    }
}
