//! What the operator allows. A caller can be refused here and nowhere argue.

use crate::contract::sha256;
use crate::fault::{Code, Fault};
use serde_json::{Value, json};
use std::net::IpAddr;

/// An inclusive span of addresses of one family.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Span {
    v6: bool,
    first: u128,
    last: u128,
}

impl Span {
    /// Reads `a`, `a/prefix` or `a-b`, as masscan writes them.
    pub fn parse(s: &str) -> Result<Self, String> {
        let bad = || format!("{s}: not an address, CIDR or first-last range");
        let ip = |s: &str| -> Result<(bool, u128), String> {
            match s.trim().trim_matches(['[', ']']).parse().map_err(|_| bad())? {
                IpAddr::V4(a) => Ok((false, u32::from(a).into())),
                IpAddr::V6(a) => Ok((true, a.into())),
            }
        };
        if let Some((a, b)) = s.split_once('-') {
            let ((v6, first), (w6, last)) = (ip(a)?, ip(b)?);
            return if v6 == w6 && first <= last {
                Ok(Self { v6, first, last })
            } else {
                Err(bad())
            };
        }
        let (a, prefix) = s.split_once('/').map_or((s, None), |(a, p)| (a, Some(p)));
        let (v6, addr) = ip(a)?;
        let bits: u32 = if v6 { 128 } else { 32 };
        let prefix = prefix.map_or(Ok(bits), |p| p.parse::<u32>().map_err(|_| bad()))?;
        if prefix > bits {
            return Err(bad());
        }
        let host = if bits - prefix == 128 { u128::MAX } else { (1u128 << (bits - prefix)) - 1 };
        Ok(Self { v6, first: addr & !host, last: addr | host })
    }

    pub const fn size(&self) -> u128 {
        (self.last - self.first).saturating_add(1)
    }
}

#[derive(Debug, Clone)]
pub struct Policy {
    /// What the operator wrote, for showing.
    pub allow: Vec<String>,
    pub spans: Vec<Span>,
    pub max_rate: f64,
    pub max_packets: u128,
    pub max_duration: u64,
    pub max_jobs: usize,
    pub max_output: u64,
    pub keep_jobs: usize,
    pub allow_scripts: bool,
    /// Accept handler packages a caller sends.
    pub allow_handlers: bool,
    /// The operator's folder of handler packages, installed at start.
    pub handlers: Option<std::path::PathBuf>,
    /// The rights every handler may have if its manifest asks (`extend::rights`).
    pub handler_rights: u64,
    /// SHA-256 of the bearer token.
    pub token: Option<String>,
}

impl Policy {
    /// Whether every address of `span` is allowed, also when several allowed ranges share it.
    pub fn covers(&self, span: Span) -> bool {
        let mut at = span.first;
        loop {
            let hit = self.spans.iter().find(|a| a.v6 == span.v6 && a.first <= at && at <= a.last);
            match hit {
                Some(a) if a.last >= span.last => return true,
                Some(a) => at = a.last + 1,
                None => return false,
            }
        }
    }

    pub fn admit(&self, ranges: &[String]) -> Result<(), Fault> {
        let denied: Vec<String> = ranges
            .iter()
            .filter(|r| !Span::parse(r).is_ok_and(|s| self.covers(s)))
            .cloned()
            .collect();
        if denied.is_empty() && !self.spans.is_empty() {
            return Ok(());
        }
        Err(Fault::new(Code::ScopeDenied, "outside the scope the operator allows with --allow")
            .with(denied))
    }

    pub fn token_matches(&self, presented: Option<&str>) -> bool {
        self.token
            .as_ref()
            .is_none_or(|want| presented.is_some_and(|p| sha256(p.as_bytes()) == *want))
    }

    pub fn json(&self) -> Value {
        let mut v = json!({
            "allow": self.allow,
            "max-rate": self.max_rate,
            "max-packets": self.max_packets as u64,
            "max-duration": self.max_duration,
            "max-jobs": self.max_jobs,
            "max-output": self.max_output,
            "allow-scripts": self.allow_scripts,
            "allow-handlers": self.allow_handlers,
            "handlers": self.handlers.is_some(),
            "handler-rights": extend::rights::names(self.handler_rights),
            "token": self.token.is_some(),
        });
        v["fingerprint"] = json!(sha256(v.to_string().as_bytes()));
        v
    }
}

/// The operator's policy is what a request holds: the rights the operator granted handlers, and
/// what one capture session may retain.
impl crate::extensions::Admission for Policy {
    fn rights(&self) -> u64 {
        self.handler_rights
    }

    fn retained(&self) -> u64 {
        crate::capture::RETAINED
    }
}
