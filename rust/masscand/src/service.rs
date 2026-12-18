//! The service: which surfaces one process serves and with which settings. They come from the
//! command line, then from the file of `--server-config`, then from the contract's defaults, and
//! every name and type in them is the contract's.

use crate::contract::{Contract, Opt, Role, Switch, Use, sha256, text};
use crate::engine::{Engine, Setup};
use crate::fault::{Code, Fault};
use crate::jobs::Store;
use crate::masscan::{self, Masscan};
use crate::policy::{Policy, Span};
use crate::systemd::{ACCOUNT, Manager, STATE, Unit};
use serde::de::DeserializeOwned;
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;
use std::net::{Ipv4Addr, SocketAddr};
use std::path::{Component, Path, PathBuf, absolute};
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::Duration;

type Held = BTreeMap<&'static str, Vec<Value>>;

/// What one process serves, whichever way and however often it was said.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Surfaces {
    pub api: bool,
    pub mcp: bool,
    pub webmcp: bool,
}

impl Surfaces {
    pub const ALL: Self = Self { api: true, mcp: true, webmcp: true };

    pub fn names(self) -> Vec<&'static str> {
        let all = [("api", self.api), ("mcp", self.mcp), ("webmcp", self.webmcp)];
        all.into_iter().filter(|(_, on)| *on).map(|(name, _)| name).collect()
    }
}

/// A service over HTTP, every setting of it checked.
#[derive(Debug)]
pub struct Service {
    pub surfaces: Surfaces,
    pub listen: SocketAddr,
    /// Names it answers to.
    pub hosts: Vec<String>,
    pub stop: Duration,
}

/// What the operator said, and what applies where nothing was said.
#[derive(Default)]
pub struct Settings {
    line: Held,
    file: Held,
    /// Options a scan gets when its caller leaves them out.
    pub job_defaults: Map<String, Value>,
}

fn switch(name: &str) -> &'static Switch {
    let found = Contract::get().switches.iter().find(|s| s.name == name);
    found.expect("the contract has every switch this server asks for")
}

/// The options that may stand under `job-defaults`. What a scan is aimed at is never one of them,
/// because then a request without targets would scan. Nothing that may hold a credential is one
/// either, a whole file included, because `system.status` shows the defaults to every caller.
fn defaultable(contract: &Contract) -> impl Iterator<Item = &Opt> {
    let open = |o: &&Opt| !o.secret && !o.credential && o.reach != Use::Content;
    contract.options.iter().filter(move |o| o.is_input() && open(o) && o.group != "targets")
}

/// The JSON Schema of the file that `--server-config` names.
pub fn config_schema(contract: &Contract) -> Value {
    let mut properties = Map::new();
    for s in contract.switches.iter().filter(|s| s.role != Role::Start) {
        let one = s.schema.clone();
        let mut schema = if s.repeat { json!({"type": "array", "items": one}) } else { one };
        schema["description"] = json!(s.summary);
        if let Some(default) = &s.default {
            schema["default"] = json!(s.typed(default).ok());
        }
        properties.insert(s.name.clone(), schema);
    }
    let options = defaultable(contract).map(|o| {
        let mut schema = o.schema.clone().unwrap_or_default();
        schema["description"] = json!(o.summary);
        (o.name.clone(), schema)
    });
    properties.insert(
        "job-defaults".into(),
        json!({
            "type": "object", "additionalProperties": false,
            "description": "Options of a scan that apply when its caller leaves them out. A default is not a limit: a caller may send another value, and the limits above still hold.",
            "properties": options.collect::<Map<_, _>>(),
        }),
    );
    json!({
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "title": "Configuration of masscan as a service",
        "description": "The file of --server-config, in YAML. The command line counts more than this file, and this file more than the defaults. Paths count from the file's own directory.",
        "type": "object", "additionalProperties": false, "properties": properties,
    })
}

impl Settings {
    /// Takes `--name value` or `--name=value` if it is a switch, and says whether it was.
    pub fn take(
        &mut self,
        word: &str,
        words: &mut std::vec::IntoIter<String>,
    ) -> Result<bool, Fault> {
        let Some(word) = word.strip_prefix("--") else { return Ok(false) };
        let (name, given) =
            word.split_once('=').map_or((word, None), |(n, v)| (n, Some(v.to_owned())));
        let Some(switch) = Contract::get().switches.iter().find(|s| s.name == name) else {
            return Ok(false);
        };
        let given = if switch.value.is_some() { given.or_else(|| words.next()) } else { given };
        let value = match given {
            Some(value) => switch.typed(&value)?,
            None if switch.value.is_none() => json!(true),
            None => return Err(Fault::invalid(format!("--{name} needs a value"))),
        };
        let held = self.line.entry(&switch.name).or_default();
        if !switch.repeat {
            held.clear();
        }
        held.push(value);
        Ok(true)
    }

    pub fn is_empty(&self) -> bool {
        self.line.is_empty()
    }

    /// Reads the file that `--server-config` names. What the command line says stays.
    pub fn load(&mut self) -> Result<(), Fault> {
        let Some(path) = self.path("server-config")? else { return Ok(()) };
        let wrong =
            |what: String| Fault::invalid(format!("--server-config {}: {what}", path.display()));
        let read = std::fs::read_to_string(&path).map_err(|e| wrong(e.to_string()))?;
        // A fault names the place and never repeats what stands there.
        let parsed = serde_yaml_ng::from_str::<Value>(&read).map_err(|e| {
            let at = e.location().map_or(String::new(), |l| format!(", line {}", l.line()));
            wrong(format!("not YAML{at}"))
        })?;
        let Value::Object(mut held) = parsed else {
            let hint = "masscan's own configuration belongs to -c of a scan, not here";
            return Err(wrong(format!("not a list of settings with their values; {hint}")));
        };
        let schema = config_schema(Contract::get());
        let check = jsonschema::validator_for(&schema).expect("the contract's schemas compile");
        let whole = Value::Object(held.clone());
        let faults = check.iter_errors(&whole).take(20).map(|e| {
            let at = e.instance_path.to_string();
            format!("{}: {}", at.trim_start_matches('/'), e.masked())
        });
        let faults: Vec<String> = faults.collect();
        if !faults.is_empty() {
            return Err(wrong("not valid".into()).with(faults));
        }
        if let Some(Value::Object(defaults)) = held.remove("job-defaults") {
            self.job_defaults = defaults;
        }
        let beside = path.parent().unwrap_or(Path::new("/"));
        for (name, value) in held {
            let switch = switch(&name);
            let own = |v: Value| if switch.is_path() { json!(beside.join(text(&v))) } else { v };
            let values = match value {
                Value::Array(values) => values.into_iter().map(own).collect(),
                value => vec![own(value)],
            };
            self.file.insert(&switch.name, values);
        }
        Ok(())
    }

    /// The values of a switch, and where they were said.
    fn held(&self, name: &str) -> (Vec<Value>, &'static str) {
        if let Some(values) = self.line.get(name) {
            return (values.clone(), "command line");
        }
        if let Some(values) = self.file.get(name) {
            return (values.clone(), "file");
        }
        let default = switch(name).default.as_ref();
        let default = default.and_then(|d| switch(name).typed(d).ok());
        let origin = if default.is_some() { "default" } else { "not set" };
        (default.into_iter().collect(), origin)
    }

    fn all(&self, name: &str) -> Vec<String> {
        self.held(name).0.iter().map(text).collect()
    }

    pub fn one(&self, name: &str) -> Option<String> {
        self.all(name).pop()
    }

    pub fn on(&self, name: &str) -> bool {
        self.held(name).0.last() == Some(&json!(true))
    }

    /// A number the contract gives a default to, so there always is one.
    fn number<T: DeserializeOwned>(&self, name: &str) -> Result<T, Fault> {
        let value = self.held(name).0.pop().unwrap_or_default();
        let said = text(&value);
        serde_json::from_value(value)
            .map_err(|_| Fault::invalid(format!("--{name}: {said} is not a number it can use")))
    }

    fn path(&self, name: &str) -> Result<Option<PathBuf>, Fault> {
        Ok(self.one(name).map(absolute).transpose()?)
    }

    /// Whether the command line says what is served.
    fn selects(&self) -> bool {
        self.line.keys().any(|name| switch(name).role == Role::Surface)
    }

    /// Selectors on the command line take the place of those in the file, all of them together.
    pub fn surfaces(&self) -> Surfaces {
        let said = |held: &Held, name: &str| {
            held.get(name).is_some_and(|v| v.last() == Some(&json!(true)))
        };
        let pick = |held: &Held| Surfaces {
            api: said(held, "api"),
            mcp: said(held, "mcp"),
            webmcp: said(held, "webmcp"),
        };
        pick(if self.selects() { &self.line } else { &self.file })
    }

    /// Whether this is MCP on standard streams, which a client starts for itself alone.
    pub fn stdio(&self) -> Result<bool, Fault> {
        if self.one("mcp-transport").as_deref() != Some("stdio") {
            return Ok(false);
        }
        let surfaces = self.surfaces();
        if !surfaces.mcp {
            return Err(Fault::invalid("--mcp-transport=stdio is a way of --mcp; add --mcp"));
        }
        let http = ["listen", "public-host", "token-file", "systemd-unit"];
        let http = http.into_iter().filter(|n| !matches!(self.held(n).1, "default" | "not set"));
        let mut others = surfaces.names();
        others.retain(|name| *name != "mcp");
        others.extend(http);
        if others.is_empty() {
            return Ok(true);
        }
        Err(Fault::invalid(format!(
            "--mcp-transport=stdio serves the one client that starts it; leave out --{}",
            others.join(", --")
        )))
    }

    /// The service over HTTP that these settings describe.
    pub fn service(&self) -> Result<Service, Fault> {
        let surfaces = self.surfaces();
        if surfaces == Surfaces::default() {
            return Err(Fault::invalid(
                "nothing to serve: choose --api, --mcp, --webmcp or any of them together",
            ));
        }
        let said = self.one("listen").unwrap_or_default();
        // A name would have to be looked up, and could then mean another machine tomorrow.
        let local = said.strip_prefix("localhost:").and_then(|port| port.parse().ok());
        let listen = local.map(|port| SocketAddr::from((Ipv4Addr::LOCALHOST, port)));
        let listen = listen.or_else(|| said.parse().ok()).ok_or_else(|| {
            let such = "127.0.0.1:8642, [::1]:8642 or localhost:8642";
            Fault::invalid(format!("--listen {said}: not an address with a port, such as {such}"))
        })?;
        if !listen.ip().is_loopback() && self.one("token-file").is_none() {
            return Err(Fault::invalid(format!(
                "{listen} can be reached from outside; that needs --token-file"
            )));
        }
        let mut hosts = self.all("public-host");
        let ip = listen.ip();
        hosts.extend(["localhost", "127.0.0.1", "[::1]"].map(str::to_owned));
        hosts.push(if ip.is_ipv6() { format!("[{ip}]") } else { ip.to_string() });
        Ok(Service { surfaces, listen, hosts, stop: self.stop()? })
    }

    /// How long the scans under way get when the process is told to stop.
    pub fn stop(&self) -> Result<Duration, Fault> {
        Ok(Duration::from_secs(self.number("shutdown-timeout")?))
    }

    pub fn token(&self) -> Result<Option<String>, Fault> {
        let Some(path) = self.one("token-file") else { return Ok(None) };
        // The name is not repeated: it may be the token itself, given where its file belongs.
        let token = std::fs::read_to_string(&path).map_err(|e| {
            Fault::invalid(format!("--token-file: {e}; it names the file that holds the token"))
        })?;
        match token.trim() {
            t if t.len() < 16 => Err(Fault::invalid("the token is shorter than 16 characters")),
            t => Ok(Some(t.to_owned())),
        }
    }

    fn policy(&self) -> Result<Policy, Fault> {
        let allow = self.all("allow");
        let spans = allow.iter().map(|r| Span::parse(r)).collect::<Result<_, _>>();
        let max_rate = self.number("max-rate")?;
        // The ceiling is for what transmits.
        let sends = self.job_defaults.get("offline") != Some(&json!(true));
        let rate = self.job_defaults.get("rate").and_then(Value::as_f64);
        if sends && rate.is_some_and(|rate| rate > max_rate) {
            return Err(Fault::invalid(
                "job-defaults/rate: above --max-rate, so every scan that follows it would be refused",
            ));
        }
        Ok(Policy {
            spans: spans.map_err(|e| Fault::invalid(format!("--allow {e}")))?,
            allow,
            max_rate,
            max_packets: self.number("max-packets")?,
            max_duration: self.number("max-duration")?,
            max_jobs: self.number("max-jobs")?,
            max_output: self.number("max-output")?,
            keep_jobs: self.number("keep-jobs")?,
            allow_scripts: self.on("allow-scripts"),
            token: self.token()?.map(|t| sha256(t.as_bytes())),
        })
    }

    fn state_dir(&self) -> Result<PathBuf, Fault> {
        let env = |name: &str| std::env::var_os(name).map(PathBuf::from);
        let usual = || env("XDG_STATE_HOME").or_else(|| Some(env("HOME")?.join(".local/state")));
        let usual = || usual().unwrap_or_else(std::env::temp_dir).join("masscand");
        Ok(self.path("state-dir")?.unwrap_or_else(usual))
    }

    /// The masscan named, or the one beside this executable, or the one on the path. Beside means
    /// where it was started, which is where masscan hands over, and then where its file is: Linux
    /// looks through a link, macOS does not.
    fn masscan(&self) -> Result<PathBuf, Fault> {
        let started = std::env::args_os().next().map(PathBuf::from);
        let started = started.filter(|p| p.parent().is_some_and(|dir| dir != Path::new("")));
        let beside = started.into_iter().chain(std::env::current_exe().ok());
        // Whole, because masscan is started in a directory of its own.
        let beside = beside.filter_map(|p| absolute(p.with_file_name("masscan")).ok());
        let mut beside = beside.filter(|p| p.is_file());
        Ok(self.path("masscan")?.or_else(|| beside.next()).unwrap_or("masscan".into()))
    }

    /// The state directory, opened. The usual one may belong to a masscand that serves one program
    /// alone, as an MCP client's does. Nobody can ask that one, so this process works beside it and
    /// says so; it transmits nothing, because one rate limit counts for one holder. A service with
    /// an address is named instead, unless this process serves one program alone itself (`aside`).
    /// A directory the operator named is never replaced.
    fn store(&self, keep: usize, aside: bool) -> Result<Store, Fault> {
        let usual = self.state_dir()?;
        let opened = Store::open(&usual, keep);
        if self.one("state-dir").is_some() {
            return opened;
        }
        let taken = match opened {
            Ok(store) => {
                store.take_over()?;
                return Ok(store);
            }
            Err(f) if f.code != Code::Conflict || (!aside && !f.details.is_empty()) => {
                return Err(f);
            }
            Err(f) => f,
        };
        let store = Store::beside(&usual, keep)?.ok_or(taken)?;
        eprintln!(
            "note: another masscand uses {}, so this one keeps its jobs in {} and transmits nothing",
            usual.display(),
            store.root().display()
        );
        Ok(store)
    }

    /// The engine on its state directory. `aside` is for a process that serves one program alone.
    pub async fn engine(&self, aside: bool) -> Result<Arc<Engine>, Fault> {
        let policy = self.policy()?;
        let store = self.store(policy.keep_jobs, aside)?;
        let setup = Setup {
            masscan: self.masscan()?,
            required: self.one("masscan").is_some(),
            policy,
            job_defaults: self.job_defaults.clone(),
        };
        Ok(Engine::new(setup, store).await)
    }

    /// What would be in effect, for `--check-server-config`. It opens no address and no state.
    pub async fn report(&self) -> Result<Value, Fault> {
        let stdio = self.stdio()?;
        let surfaces = if stdio { self.surfaces() } else { self.service()?.surfaces };
        let policy = self.policy()?;
        let worker = Masscan::probe(&self.masscan()?).await;
        if let (Err(fault), Some(_)) = (&worker, self.one("masscan")) {
            return Err(fault.clone());
        }
        let settings = Contract::get().switches.iter().filter(|s| s.role == Role::Setting);
        let settings = settings.map(|s| {
            let (mut values, from) = self.held(&s.name);
            let value = if s.repeat { json!(values) } else { json!(values.pop()) };
            let mut said = json!({"value": value, "from": from});
            // Whoever changed the file and sees no change finds the reason here.
            if from == "command line" && self.file.contains_key(s.name.as_str()) {
                said["instead-of"] = json!("file");
            }
            (s.name.clone(), said)
        });
        Ok(json!({
            "valid": true, "surfaces": surfaces.names(),
            "transport": if stdio { "stdio" } else { "http" },
            "settings": settings.collect::<Map<_, _>>(), "job-defaults": self.job_defaults,
            "policy": policy.json()["fingerprint"], "state-dir": self.state_dir()?,
            "worker": masscan::describe(worker.as_ref().map_err(Clone::clone), self.one("masscan").is_some()),
            "contract": Contract::get().fingerprint,
        }))
    }

    /// The systemd unit of this service, and what its installer should know. Nothing is written.
    pub fn unit(&self, manager: Manager) -> Result<(Unit, Vec<String>), Fault> {
        let service = self.service()?;
        self.policy()?;
        let system = manager == Manager::System;
        let mut notes = Vec::new();
        let executable = match self.one("service-executable") {
            Some(path) => same_build(PathBuf::from(path))?,
            None => std::env::current_exe()?,
        };
        let config = self.path("server-config")?;
        let token = self.path("token-file")?;
        let state = match self.path("state-dir")? {
            None if system => Path::new(STATE).join(ACCOUNT),
            _ => self.state_dir()?,
        };
        for (name, path) in [("state-dir", Some(&state)), ("token-file", token.as_ref())] {
            if path.is_some_and(|p| p.components().any(|step| step == Component::ParentDir)) {
                let why = format!("--{name}: a unit takes no path with a step up (..)");
                return Err(Fault::invalid(why));
            }
        }
        // LoadCredential= takes the rest of its line as it is, so a path cannot be quoted there.
        let whole = |path: &Path| {
            let text = path.display().to_string();
            !text.contains(char::is_control) && !text.ends_with('\\') && text.trim() == text
        };
        if system && !token.iter().all(|path| whole(path)) {
            return Err(Fault::invalid("--token-file: systemd cannot take a path like this one"));
        }
        // What the file decides stays off this line, so that a restart is enough to change it.
        let chosen = if self.selects() { service.surfaces.names() } else { Vec::new() };
        let mut args: Vec<String> = chosen.iter().map(|name| format!("--{name}")).collect();
        args.extend(config.iter().map(|p| format!("--server-config={}", p.display())));
        // The unit's own deadline is counted from this one, so the file may not move it later.
        args.push(format!("--shutdown-timeout={}", service.stop.as_secs()));
        for s in Contract::get().switches.iter().filter(|s| s.role == Role::Setting) {
            // These have a place of their own in a unit.
            if ["shutdown-timeout", "token-file", "state-dir"].contains(&s.name.as_str()) {
                continue;
            }
            for value in self.line.get(s.name.as_str()).into_iter().flatten() {
                let value = text(value);
                let value =
                    if s.is_path() { absolute(value)?.display().to_string() } else { value };
                args.push(format!("--{}={value}", s.name));
            }
        }
        let masscan = self.path("masscan")?;
        if masscan.is_none() && !executable.with_file_name("masscan").exists() {
            notes.push(format!(
                "no masscan beside {}; name one with --masscan, or the service looks on its own PATH",
                executable.display()
            ));
        }
        let used = [Some(&executable), config.as_ref(), masscan.as_ref(), Some(&state)];
        let tmp = used.into_iter().flatten().any(|p| lies_in(p, &["/tmp", "/var/tmp"]));
        let homes = ["/home", "/root", "/run/user", "/Users"]; // what ProtectHome= covers
        let homely: Vec<_> = used.into_iter().flatten().filter(|p| lies_in(p, &homes)).collect();
        notes.extend(homely.iter().filter(|_| system).map(|path| {
            let path = path.display();
            format!(
                "{path} is in a home directory; the account {ACCOUNT} has to be able to read it"
            )
        }));
        if let (Some(path), true) = (&config, system) {
            notes.push(format!("the account {ACCOUNT} reads {}", path.display()));
        }
        if system && !state.starts_with(STATE) {
            notes.push(format!(
                "systemd does not create {}; make it, and give it to the account {ACCOUNT}",
                state.display()
            ));
        }
        let low_port = (1..1024).contains(&service.listen.port());
        if low_port && !system {
            notes.push("a port below 1024 is usually not for a user's service".into());
        }
        let unit = Unit {
            manager,
            surfaces: chosen.join(", "),
            home: !homely.is_empty(),
            tmp,
            low_port,
            executable: executable.display().to_string(),
            args,
            state: state.display().to_string(),
            token: token.map(|p| p.display().to_string()),
            public: !service.listen.ip().is_loopback(),
            stop: service.stop.as_secs(),
        };
        Ok((unit, notes))
    }
}

fn lies_in(path: &Path, directories: &[&str]) -> bool {
    directories.iter().any(|directory| path.starts_with(directory))
}

/// What `--version` says: the build, and the contract it was built from.
pub fn version() -> String {
    format!(
        "{} {}\ncontract {}\n",
        env!("CARGO_PKG_NAME"),
        env!("CARGO_PKG_VERSION"),
        Contract::get().fingerprint
    )
}

/// A program that a unit may name: it starts, and it was built from the same contract, so the
/// arguments in the unit mean there what they mean here.
fn same_build(path: PathBuf) -> Result<PathBuf, Fault> {
    let wrong =
        |what: &str| Fault::invalid(format!("--service-executable {}: {what}", path.display()));
    // --api makes masscan's front door pass the question on, so that either program may be named.
    let said = Command::new(&path).args(["--api", "--version"]).stdin(Stdio::null()).output();
    let said = said.map_err(|e| wrong(&e.to_string()))?;
    if said.stdout != version().as_bytes() {
        return Err(Fault::new(
            Code::Conflict,
            wrong("it is not this server, or another build of it").message,
        ));
    }
    Ok(path)
}
