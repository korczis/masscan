//! The wrapper around the masscan executable: starts it without a shell, reads what it says, and
//! turns it into typed values. masscan ends the process on most errors and, on some, reports
//! success after printing one, so nothing here trusts an exit status alone.

use crate::fault::{Code, Fault};
use nix::sys::signal::{Signal, killpg};
use nix::unistd::Pid;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::{Child, Command};

#[derive(Debug, Clone)]
pub struct Masscan {
    pub path: PathBuf,
    pub version: String,
}

#[derive(Debug)]
pub struct Said {
    /// `None` when a signal ended it.
    pub code: Option<i32>,
    pub out: Vec<u8>,
    pub err: String,
    /// The output was cut at the limit and masscan was stopped.
    pub cut: bool,
}

impl Said {
    pub fn text(&self) -> String {
        String::from_utf8_lossy(&self.out).into_owned()
    }
}

/// A masscan and everything it started; the whole group dies with this value.
pub struct Running {
    pub child: Child,
    group: Option<Pid>,
}

impl Running {
    pub fn start(path: &Path, args: &[String], dir: &Path) -> Result<Self, Fault> {
        let child = Command::new(path)
            .args(args)
            .current_dir(dir)
            // Whether the service is ready is the server's word to give, never a scan's.
            .env_remove("NOTIFY_SOCKET")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .process_group(0)
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| {
                Fault::new(Code::PrerequisiteMissing, format!("{}: {e}", path.display()))
            })?;
        let group = child.id().map(|id| Pid::from_raw(id.cast_signed()));
        Ok(Self { child, group })
    }

    pub fn signal(&self, signal: Signal) {
        if let Some(group) = self.group {
            let _ = killpg(group, signal);
        }
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        self.signal(Signal::SIGKILL);
    }
}

async fn read_to(mut from: impl AsyncRead + Unpin, limit: u64) -> std::io::Result<(Vec<u8>, bool)> {
    let mut buf = Vec::new();
    (&mut from).take(limit).read_to_end(&mut buf).await?;
    let cut = from.read(&mut [0]).await? > 0;
    Ok((buf, cut))
}

impl Masscan {
    /// Finds out whether `path` is a masscan this server can drive.
    pub async fn probe(path: &Path) -> Result<Self, Fault> {
        let mut found = Self { path: path.to_owned(), version: String::new() };
        let said = found.ask(&["--version".into()], Path::new("/"), 1 << 20, 30).await?;
        let version =
            said.text().lines().find_map(|l| l.strip_prefix("Masscan version ").map(str::to_owned));
        let Some(version) = version else {
            return Err(Fault::new(
                Code::PrerequisiteMissing,
                format!("{}: not a masscan", path.display()),
            ));
        };
        found.version = version.split_whitespace().next().unwrap_or_default().to_owned();
        // An older masscan answers --version too, and then refuses what this server relies on.
        let needs = ["--output-flush", "--ndjson-status", "--echo"].map(str::to_owned);
        let wrong = complaints(&found.ask(&needs, Path::new("/"), 1 << 20, 30).await?.err);
        if !wrong.is_empty() {
            let message = format!(
                "{}: masscan {} is too old for this server; build the one beside its source",
                path.display(),
                found.version
            );
            return Err(Fault::new(Code::PrerequisiteMissing, message).with(wrong));
        }
        Ok(found)
    }

    /// Its file, also when only its name is known and the path leads to it.
    pub fn file(&self) -> PathBuf {
        let path = std::env::var_os("PATH").unwrap_or_default();
        let found = std::env::split_paths(&path).map(|dir| dir.join(&self.path));
        // Joining an absolute path to anything gives that path itself.
        found.into_iter().find(|p| p.is_file()).unwrap_or_else(|| self.path.clone())
    }

    /// Runs masscan to its end, or to the limit of its output or its time.
    pub async fn ask(
        &self,
        args: &[String],
        dir: &Path,
        limit: u64,
        seconds: u64,
    ) -> Result<Said, Fault> {
        let mut run = Running::start(&self.path, args, dir)?;
        let (out, err) = (run.child.stdout.take(), run.child.stderr.take());
        let work = async {
            let (Some(out), Some(err)) = (out, err) else { unreachable!("both are piped") };
            let errs = tokio::spawn(read_to(err, 1 << 20));
            let (out, cut) = read_to(out, limit).await?;
            if cut {
                run.signal(Signal::SIGKILL);
            }
            let status = run.child.wait().await?;
            let err = errs.await.map_err(std::io::Error::other)??.0;
            Ok::<_, std::io::Error>(Said {
                code: status.code(),
                out,
                err: String::from_utf8_lossy(&err).into(),
                cut,
            })
        };
        match tokio::time::timeout(Duration::from_secs(seconds), work).await {
            Ok(said) => Ok(said?),
            Err(_) => {
                Err(Fault::new(Code::Failed, format!("masscan gave no answer within {seconds} s")))
            }
        }
    }
}

/// The complaints in what masscan wrote to standard error. On Linux every verbose run looks for
/// PF_RING and says it found none: that is a remark about an optional library, not a complaint.
pub fn complaints(err: &str) -> Vec<String> {
    const MARKS: [&str; 8] = [
        "FAIL",
        "ERROR",
        "error:",
        "CONF: unknown",
        "CONF: bad",
        "bad value",
        "bad index",
        "needs both a name",
    ];
    const NO_PFRING: &str = "pfring: error: dlopen(";
    let lines = err.split(['\n', '\r']).map(str::trim);
    lines
        .filter(|l| MARKS.iter().any(|m| l.contains(m)) && !l.starts_with(NO_PFRING))
        .map(str::to_owned)
        .collect()
}

/// A complaint that means the process may not send raw packets here.
pub fn needs_privilege(err: &str) -> bool {
    let err = err.to_ascii_lowercase();
    ["permission denied", "need to sudo", "operation not permitted"].iter().any(|m| err.contains(m))
}

/// The right to send raw packets, as a bit of Linux's capability sets.
const NET_RAW: u64 = 1 << 13;

/// Whether a program with this `security.capability` would hold the right to send raw packets
/// when a process with this `/proc/self/status` starts it, and what decides that.
pub fn raw_packets(status: &str, file: Option<&[u8]>) -> (bool, &'static str) {
    let field = |name: &str| {
        let line = status.lines().find_map(|l| l.strip_prefix(name)?.strip_prefix(':'));
        line.unwrap_or_default().trim()
    };
    let has = |set: &str| u64::from_str_radix(field(set), 16).is_ok_and(|bits| bits & NET_RAW > 0);
    let root = field("Uid").split_whitespace().nth(1) == Some("0");
    // Magic with the effective flag, then the permitted set's first half, all little endian.
    let word = |at: usize| {
        let bytes = file.and_then(|f| f.get(at..at + 4)).and_then(|b| b.try_into().ok());
        bytes.map_or(0, u32::from_le_bytes)
    };
    let granted = word(0) & 1 == 1 && u64::from(word(4)) & NET_RAW > 0;
    if !has("CapBnd") {
        return (false, "this process and all it starts are barred from CAP_NET_RAW");
    }
    if root {
        return (true, "the server runs as root");
    }
    if has("CapAmb") {
        return (true, "the server passes CAP_NET_RAW on");
    }
    match (granted, field("NoNewPrivs") == "1") {
        (true, false) => (true, "masscan's file has CAP_NET_RAW"),
        (true, true) => {
            (false, "masscan's file has CAP_NET_RAW, and NoNewPrivileges keeps it away")
        }
        (false, _) => {
            (false, "masscan's file has no CAP_NET_RAW (setcap cap_net_raw,cap_net_admin+ep)")
        }
    }
}

/// The same, asked of this system about one masscan. `None` where there is no way to tell.
fn raw_rights(path: &Path) -> (Option<bool>, &'static str) {
    #[cfg(target_os = "linux")]
    {
        let status = std::fs::read_to_string("/proc/self/status").unwrap_or_default();
        let mut held = [0u8; 64];
        let read = rustix::fs::getxattr(path, "security.capability", &mut held).ok();
        let (allowed, how) = raw_packets(&status, read.map(|n| &held[..n]));
        (Some(allowed), how)
    }
    #[cfg(target_os = "macos")]
    {
        let _ = path;
        // Any of them does; one that is busy refuses for another reason than rights.
        let opens = (0..4).any(|n| {
            let device = std::fs::OpenOptions::new().read(true).open(format!("/dev/bpf{n}"));
            device.map_or_else(|e| e.kind() != std::io::ErrorKind::PermissionDenied, |_| true)
        });
        match opens {
            true => (Some(true), "this user may open the packet devices /dev/bpf*"),
            false => (Some(false), "only root, or who may open /dev/bpf*, can send raw packets"),
        }
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    {
        let _ = path;
        (None, "this system gives no way to tell before a scan")
    }
}

/// The worker as `system.status` shows it: whether it runs, and whether it may transmit.
pub fn describe(worker: Result<&Masscan, Fault>, required: bool) -> Value {
    let (allowed, how, reason) = match worker {
        Ok(masscan) => {
            let (allowed, how) = raw_rights(&masscan.file());
            (allowed, how, None)
        }
        Err(fault) => (Some(false), "there is no masscan to send them", Some(fault.message)),
    };
    json!({"available": reason.is_none(), "reason": reason, "required": required, "raw-packets": allowed, "how": how})
}

/// masscan looks for Lua 5.3 at run time and crashes on a script when there is none.
pub fn needs_lua(err: &str) -> bool {
    err.contains("failed to load Lua")
}

/// masscan's internal port number as protocol and port (src/templ-port.h).
pub fn decode_port(n: u32) -> (&'static str, u32) {
    match n {
        0..0x1_0000 => ("tcp", n),
        0x1_0000..0x2_0000 => ("udp", n - 0x1_0000),
        0x2_0000..0x3_0000 => ("sctp", n - 0x2_0000),
        0x3_0002 => ("arp", 0),
        0x3_0100..0x3_0200 => ("oproto", n - 0x3_0100),
        _ => ("icmp", n & 0xffff),
    }
}

/// How many ports an echoed `ports =` line names, and the first of them.
pub fn count_ports(line: &str) -> (u128, Option<(&'static str, u32)>) {
    let (mut count, mut first) = (0, None);
    for item in line.split(',').map(str::trim).filter(|s| !s.is_empty()) {
        let (proto, range) = match item.split_once(':') {
            Some(("U", r)) => ("udp", r),
            Some(("S", r)) => ("sctp", r),
            Some(("O", r)) => ("oproto", r),
            Some((_, r)) => ("icmp", r),
            None => ("tcp", item),
        };
        let (a, b) = range.split_once('-').unwrap_or((range, range));
        let (a, b): (u32, u32) = (a.parse().unwrap_or(0), b.parse().unwrap_or(0));
        count += u128::from(b.saturating_sub(a)) + 1;
        first = first.or(Some((proto, a)));
    }
    (count, first)
}

/// How many of `range` places a part of a scan visits, as `scan_part()` in src/main.c has it: from
/// `index` on, at most `count` of them unless that is 0, in steps of every shard and adapter.
pub fn part(range: u128, index: u128, count: u128, shard: &str, adapters: u128) -> u128 {
    let shard = shard.split_once('/').and_then(|(a, b)| Some((a.parse().ok()?, b.parse().ok()?)));
    let (one, of): (u128, u128) = shard.unwrap_or((1, 1));
    let places = |adapter: u128| {
        let from = index + (one - 1) * adapters + adapter;
        let end = if count > 0 { range.min(from + count) } else { range };
        end.saturating_sub(from).div_ceil(of * adapters)
    };
    (0..adapters).map(places).sum()
}

/// One line of `-sL`: `ip`, `ip:port` or `[ip]:port`. A lone address has the plan's only port.
pub fn target(line: &str, only: (&'static str, u32)) -> Option<Value> {
    let line = line.trim();
    let (ip, (proto, port)) = match line.rsplit_once(':') {
        Some((ip, port)) if ip.ends_with(']') || !ip.contains(':') => {
            (ip, decode_port(port.parse().ok()?))
        }
        _ => (line, only),
    };
    let ip = ip.trim_matches(['[', ']']);
    ip.parse::<std::net::IpAddr>().ok()?;
    Some(json!({"ip": ip, "port": port, "proto": proto}))
}

/// One ndjson result line as a record of the contract; `None` for anything else.
pub fn record(line: &str) -> Option<Value> {
    let v: Value = serde_json::from_str(line).ok()?;
    let mut out = json!({
        "ip": v["ip"].as_str()?,
        "port": v["port"].as_u64()?,
        "proto": v["proto"].as_str()?,
        "time": v["timestamp"].as_str()?.parse::<i64>().ok()?,
        "kind": v["rec_type"].as_str()?,
    });
    let data = &v["data"];
    let fields: &[(&str, &str)] = match v["rec_type"].as_str()? {
        "status" => &[("status", "status"), ("reason", "reason"), ("ttl", "ttl")],
        "banner" => &[("service", "service_name"), ("banner", "banner")],
        _ => return None,
    };
    for (to, from) in fields {
        out[*to] = data.get(*from)?.clone();
    }
    Some(out)
}

/// One `--ndjson-status` line as the contract's progress.
pub fn progress(line: &str) -> Option<Value> {
    let v: Value = serde_json::from_str(line.trim()).ok()?;
    let (phase, p) = (v["state"].as_str()?, &v["progress"]);
    let sent = p["syn"]["sent"].as_u64().or_else(|| v["syn"].as_u64()).unwrap_or(0);
    let total = p["syn"]["total"].as_u64().unwrap_or(0);
    let percent =
        if total == 0 { 0.0 } else { (sent as f64 * 10000.0 / total as f64).round() / 100.0 };
    Some(json!({
        "percent": percent.min(100.0),
        "sent": sent,
        "total": total,
        "found": p["found"].as_u64().unwrap_or(0),
        "pps": v["rate"]["pps"].as_f64().unwrap_or(0.0),
        "phase": if phase == "waiting" { "listening" } else { "running" },
    }))
}
