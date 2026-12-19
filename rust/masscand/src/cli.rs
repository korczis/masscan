//! The command line: the service, the contract's operations as commands, and the generated
//! documents. Nothing here names an option of masscan; the contract does.

use crate::contract::{self, Contract, Encode, Mode, Operation, Role, Switch, Use, scalar};
use crate::docs;
use crate::engine::{Engine, Serving};
use crate::fault::{Code, Fault};
use crate::http::{Site, router};
use crate::mcp;
use crate::service::{Service, Settings, version};
use crate::systemd::{Manager, notify};
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use serde_json::{Map, Value, json};
use std::io::{BufRead, BufReader, IsTerminal, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tokio::signal::unix::{Signal, SignalKind, signal};
use tokio::sync::mpsc::channel;
use tokio::time::timeout;

type Words = std::vec::IntoIter<String>;

/// The signals that ask a program to stop. The last one says that its terminal is gone, and it is
/// not listened to when whoever started the program had it ignored.
struct Stop(Signal, Signal, Option<Signal>);

impl Stop {
    fn new() -> std::io::Result<Self> {
        let on = |kind| signal(kind);
        Ok(Self(
            on(SignalKind::terminate())?,
            on(SignalKind::interrupt())?,
            (!outlives_its_terminal()).then(|| on(SignalKind::hangup())).transpose()?,
        ))
    }

    async fn asked(&mut self) {
        let hangup = async {
            match &mut self.2 {
                Some(signal) => signal.recv().await,
                None => std::future::pending().await,
            }
        };
        tokio::select! {
            _ = self.0.recv() => {}
            _ = self.1.recv() => {}
            _ = hangup => {}
        }
    }
}

/// Whether hangups were to be ignored when this process began, as `nohup` arranges it.
fn outlives_its_terminal() -> bool {
    #[cfg(target_os = "linux")]
    {
        let status = std::fs::read_to_string("/proc/self/status").unwrap_or_default();
        let ignored = status.lines().find_map(|line| line.strip_prefix("SigIgn:"));
        let ignored = ignored.and_then(|mask| u64::from_str_radix(mask.trim(), 16).ok());
        ignored.unwrap_or(0) & 1 == 1 // the lowest bit is signal 1, the hangup
    }
    #[cfg(not(target_os = "linux"))]
    {
        // A shell inherits it, and cannot trap a signal that was ignored before it began.
        let asks = ["-c", "trap 'exit 1' HUP; kill -HUP $$"];
        std::process::Command::new("/bin/sh").args(asks).status().is_ok_and(|s| s.success())
    }
}

/// An address of the same host that is free now, as the words a person can paste.
fn free_beside(taken: std::net::SocketAddr) -> String {
    let free = std::net::TcpListener::bind((taken.ip(), 0)).and_then(|l| l.local_addr());
    free.map_or_else(|_| String::new(), |a| format!(", and this one is free: --listen {a}"))
}

/// Does the work until it ends, or until a signal ends it with `stopped`. No scan is left behind.
async fn attended<T>(
    engine: &Engine,
    settings: &Settings,
    stopped: Result<T, Fault>,
    work: impl Future<Output = Result<T, Fault>>,
) -> Result<T, Fault> {
    let mut stop = Stop::new()?;
    let ended = tokio::select! {
        ended = work => ended,
        () = stop.asked() => stopped,
    };
    timeout(settings.stop()?, engine.close()).await.map_err(|_| cut_off())?;
    ended
}

/// What a program says that had to leave before its scans did. They are ended with it.
fn cut_off() -> Fault {
    Fault::new(
        Code::Failed,
        "stopped before every scan could write down where it was; see --shutdown-timeout",
    )
}

pub fn usage() -> String {
    let c = Contract::get();
    let mut out = String::from(
        "usage: masscan --api --mcp --webmcp [settings]    a service: any of the three, one address\n       \
         masscan --mcp --mcp-transport=stdio        MCP for the one client that starts it\n       \
         masscand [settings] <command> [options]    one operation, then the end\n\n\
         masscan's functions over HTTP, MCP, WebMCP and this command line, from one contract.\n\
         masscan hands a command line with one of these switches to masscand, which runs in the\n\
         foreground in its place. A service starts no scan by itself.\n",
    );
    for (role, title) in [
        (Role::Surface, "what a service serves"),
        (Role::Start, "how it starts"),
        (Role::Setting, "settings, here or in the file of --server-config"),
    ] {
        out.push_str(&format!("\n{title}:\n"));
        for s in c.switches.iter().filter(|s| s.role == role) {
            let name = format!("--{} {}", s.name, s.value.as_deref().unwrap_or_default());
            let default = s.default.as_ref().map_or(String::new(), |d| format!(" [{d}]"));
            out.push_str(&format!("  {name:<26} {}{default}\n", s.summary));
        }
    }
    out.push_str("\ncommands:\n");
    for op in &c.operations {
        out.push_str(&format!("  {:<26} {}\n", op.command(), op.title));
    }
    for (name, about) in [
        ("generate [--check]", "write the derived documents, or refuse stale ones (--root DIR)"),
        ("closure", "compare the contract with masscan's source (--root DIR)"),
        ("help, --version", "this text; the build and its contract"),
    ] {
        out.push_str(&format!("  {name:<26} {about}\n"));
    }
    out.push_str("\noptions of a command: masscand <command> --help\n");
    for (name, about) in [
        ("--server URL", "ask a running service with --api instead of working here"),
        ("--json JSON", "the whole input at once"),
    ] {
        out.push_str(&format!("  {name:<26} {about}\n"));
    }
    out
}

fn command_usage(op: &Operation) -> String {
    let c = Contract::get();
    let mut out =
        format!("usage: masscand {} [options]\n\n{}\n\noptions:\n", op.command(), op.summary);
    for (name, schema) in &op.input {
        let about = c.expand(schema, None)["description"].as_str().unwrap_or_default().to_owned();
        out.push_str(&format!("  --{name:<22} {about}\n"));
    }
    for o in c.accepted(op) {
        out.push_str(&format!("  --{:<22} {}\n", o.name, o.summary.as_deref().unwrap_or_default()));
    }
    out
}

/// The command line's whole life; the number is the exit status.
pub async fn main(args: Vec<String>, out: &mut (dyn Write + Send)) -> i32 {
    match run(args, out).await {
        Ok(()) => 0,
        Err(f) => {
            // A person gets a sentence. A program reads the same fault as on every other surface.
            match std::io::stderr().is_terminal() {
                true => eprintln!("{f}"),
                false => eprintln!("{:#}", f.json()),
            }
            f.code.exit()
        }
    }
}

/// Whether a word makes the whole command line that of a service. masscan's front door, in
/// src/main-surfaces.c, asks the same; `--server-config` alone may also go with a command.
fn begins_service(word: &str) -> bool {
    let name = word.strip_prefix("--").map(|w| w.split_once('=').map_or(w, |(name, _)| name));
    let is = |s: &Switch| s.role != Role::Setting && s.name != "server-config";
    Contract::get().switches.iter().any(|s| Some(s.name.as_str()) == name && is(s))
}

async fn run(args: Vec<String>, out: &mut (dyn Write + Send)) -> Result<(), Fault> {
    if args.iter().any(|word| begins_service(word)) {
        return start(args, out).await;
    }
    let (mut words, mut settings) = (args.into_iter(), Settings::default());
    let mut command: Vec<String> = Vec::new();
    while let Some(word) = words.next() {
        if settings.take(&word, &mut words)? {
            continue;
        }
        command.push(word);
        let single = ["generate", "closure", "help", "--help", "-h", "--version", "-V"]
            .contains(&command[0].as_str());
        if command.len() == 2 || single {
            break;
        }
    }
    let name = command.join(" ");
    match name.as_str() {
        // The file may say what to serve.
        "" if !settings.is_empty() => {
            settings.load()?;
            serve(&settings, out).await
        }
        "" | "help" | "--help" | "-h" => Ok(write!(out, "{}", usage())?),
        "--version" | "-V" => Ok(write!(out, "{}", version())?),
        "generate" | "closure" => maintain(&name, words, out),
        _ => {
            let op = Contract::get().operations.iter().find(|o| o.command() == name);
            // Only its first word is repeated: the next one may be the value of a wrong name.
            let first = shown(command.first().map_or("", String::as_str));
            let op =
                op.ok_or_else(|| Fault::invalid(format!("no command {first}; see masscand help")))?;
            operate(op, words, settings, out).await
        }
    }
}

/// The command line of a service. Help, the version, the check and the unit answer and end, in
/// this order, and only after all of them does anything listen.
async fn start(args: Vec<String>, out: &mut (dyn Write + Send)) -> Result<(), Fault> {
    let asks = |long: &str, short: &str| args.iter().any(|word| word == long || word == short);
    if asks("--help", "-h") {
        return Ok(write!(out, "{}", usage())?);
    }
    if asks("--version", "-V") {
        return Ok(write!(out, "{}", version())?);
    }
    let (mut words, mut settings) = (args.into_iter(), Settings::default());
    while let Some(word) = words.next() {
        if !settings.take(&word, &mut words)? {
            return Err(stray(&word));
        }
    }
    settings.load()?;
    if settings.on("check-server-config") {
        return Ok(writeln!(out, "{:#}", settings.report().await?)?);
    }
    let stdio = settings.stdio()?;
    if let Some(manager) = settings.one("systemd-unit") {
        let manager = if manager == "system" { Manager::System } else { Manager::User };
        let (unit, notes) = settings.unit(manager)?;
        notes.iter().for_each(|note| eprintln!("note: {note}"));
        return Ok(write!(out, "{}", unit.render())?);
    }
    if !stdio {
        return serve(&settings, out).await;
    }
    let engine = settings.engine(true).await?;
    engine.serving.get_or_init(|| Serving { surfaces: vec!["mcp"], address: None });
    let talk =
        async { Ok(mcp::stdio(engine.clone(), tokio::io::stdin(), tokio::io::stdout()).await?) };
    attended(&engine, &settings, Ok(()), talk).await
}

/// A word as it may be repeated: its name alone. What follows `=`, or the letter of a short option,
/// may be a secret that was given to the wrong name.
fn shown(word: &str) -> &str {
    let name = word.split_once('=').map_or(word, |(name, _)| name);
    if !name.starts_with('-') || name.starts_with("--") {
        return name;
    }
    let options = Contract::get().options.iter();
    let known = options.flat_map(|o| &o.short).filter(|short| name.starts_with(short.as_str()));
    let length = known.map(String::len).max();
    name.get(..length.unwrap_or(2)).unwrap_or("-")
}

/// Why a word has no place on the command line of a service.
fn stray(word: &str) -> Fault {
    let c = Contract::get();
    let name = word.trim_start_matches('-');
    let long = word.strip_prefix("--").map(|w| w.split_once('=').map_or(w, |(name, _)| name));
    let short = |o: &&contract::Opt| o.short.iter().any(|s| word.starts_with(s.as_str()));
    let option = match long {
        Some(name) => c.option(name),
        None => c.options.iter().filter(|_| word.starts_with('-')).find(short),
    };
    let why = if let Some(option) = option {
        format!(
            "it is an option of a scan, and a service starts none; send {} with a request, or put \
             it under job-defaults in the file of --server-config",
            option.name
        )
    } else if word.starts_with('-') {
        "it is no switch; see masscand help".to_owned()
    } else if c.operations.iter().any(|o| o.command().split(' ').next() == Some(name)) {
        "a command does one thing and ends, so it goes without the switches of a service".to_owned()
    } else {
        format!(
            "a service starts no scan; to let its callers scan this, say --allow {}",
            shown(word)
        )
    };
    Fault::invalid(format!("{}: {why}", shown(word)))
}

/// Runs the service in this very process until a signal ends it.
async fn serve(settings: &Settings, out: &mut (dyn Write + Send)) -> Result<(), Fault> {
    let service = settings.service()?;
    // From here on a signal is kept, also one that comes before the service is ready.
    let mut stop = Stop::new()?;
    let supervisor = std::env::var_os("NOTIFY_SOCKET");
    let tell = |state: &str| {
        let told = notify(supervisor.as_deref(), state);
        told.unwrap_or_else(|e| eprintln!("the service manager was not told {state}: {e}"));
    };
    let engine = settings.engine(false).await?;
    let Service { surfaces, listen, hosts, stop: limit } = service;
    let listener = tokio::net::TcpListener::bind(listen).await.map_err(|e| {
        let (code, then) = match e.kind() {
            std::io::ErrorKind::AddrInUse => {
                (Code::Conflict, format!("; another program answers there{}", free_beside(listen)))
            }
            // It may belong to a network that is not up yet, so a supervisor should try again.
            std::io::ErrorKind::AddrNotAvailable => (Code::Failed, String::new()),
            _ => (Code::InvalidInput, String::new()),
        };
        Fault::new(code, format!("--listen {listen}: {e}{then}"))
    })?;
    let url = format!("http://{}", listener.local_addr()?);
    let site = Site { engine: engine.clone(), hosts, surfaces, address: url.clone() };
    let app = router(Arc::new(site));
    let (drain, drained) = tokio::sync::oneshot::channel::<()>();
    let server = axum::serve(listener, app).with_graceful_shutdown(async { drop(drained.await) });
    // It ends only when it is drained; axum retries whatever goes wrong with one connection.
    let server = tokio::spawn(server.into_future());
    engine.store.publish(&url)?;
    announce(&engine, &url, out)?;
    tell("READY=1");
    stop.asked().await;
    tell("STOPPING=1");
    // It answers on while the scans end, and refuses new ones.
    tokio::select! {
        closed = timeout(limit, engine.close()) => closed.map_err(|_| cut_off())?,
        () = stop.asked() => return Err(cut_off()),
    }
    drop(drain);
    // Every scan is written down. A client that still reads gets a moment, not a say.
    let _ = timeout(Duration::from_secs(2), server).await;
    Ok(())
}

fn announce(engine: &Engine, url: &str, out: &mut dyn Write) -> std::io::Result<()> {
    let status = engine.status();
    let on = engine.serving.get().map(|s| s.surfaces.join(", ")).unwrap_or_default();
    writeln!(out, "masscand serves {url} ({on})")?;
    for (surface, text) in [
        ("api", "HTTP API at /api/v1/, described at /swagger, /graphiql and /openapi.json"),
        ("mcp", "MCP at /mcp"),
        ("webmcp", "the web page and its WebMCP tools at /"),
    ] {
        if on.split(", ").any(|name| name == surface) {
            writeln!(out, "  {text}")?;
        }
    }
    writeln!(out, "{}", version().trim_end().replace('\n', ", "))?;
    let (worker, said) = (&status["worker"], |v: &Value| contract::text(v));
    match worker["available"] == true {
        true => writeln!(out, "masscan {}: {}", said(&status["masscan"]), said(&worker["how"]))?,
        false => writeln!(out, "masscan is not available: {}", said(&worker["reason"]))?,
    }
    if engine.policy.spans.is_empty() {
        writeln!(out, "no --allow: only offline work runs, nothing is transmitted")?;
    }
    out.flush()
}

fn maintain(name: &str, mut words: Words, out: &mut (dyn Write + Send)) -> Result<(), Fault> {
    let (mut root, mut check) = (PathBuf::from("."), false);
    while let Some(word) = words.next() {
        match word.as_str() {
            "--check" => check = true,
            "--root" => root = words.next().unwrap_or_default().into(),
            _ => return Err(Fault::invalid(format!("{name}: {} is unknown", shown(&word)))),
        }
    }
    if name == "closure" {
        let source = |name: &str| std::fs::read_to_string(root.join("src").join(name));
        let (names, gaps) = contract::closure(
            Contract::get(),
            &source("main-conf.c")?,
            &source("main-surfaces.c")?,
        );
        if !gaps.is_empty() {
            return Err(
                Fault::new(Code::Failed, "the contract and masscan's source disagree").with(gaps)
            );
        }
        let said = format!("{names} of {names} names masscan parses are in the contract");
        return Ok(writeln!(out, "closure: {said}")?);
    }
    let stale = docs::write(&root, check)?;
    if check && !stale.is_empty() {
        return Err(Fault::new(Code::Failed, "generated files are stale; run masscand generate")
            .with(stale));
    }
    Ok(writeln!(out, "generate: {} file(s) written", stale.len())?)
}

/// Reads an operation's options, `--name value` or masscan's own short switches, and bare targets.
fn read_input(
    op: &Operation,
    mut words: Words,
    settings: &mut Settings,
) -> Result<(Map<String, Value>, Option<String>), Fault> {
    let c = Contract::get();
    let accepted: Vec<_> = c.accepted(op).collect();
    let (mut input, mut server) = (Map::new(), None);
    let need = |name: &str, v: Option<String>| {
        v.ok_or_else(|| Fault::invalid(format!("{name} needs a value")))
    };
    while let Some(word) = words.next() {
        let long = word
            .strip_prefix("--")
            .map(|w| w.split_once('=').map_or((w, None), |(n, v)| (n, Some(v.to_owned()))));
        let own = long
            .as_ref()
            .and_then(|(n, v)| Some((*n, v.clone(), c.expand(op.input.get(*n)?, None))));
        if let Some(("server", given)) = long {
            server = Some(need("--server", given.or_else(|| words.next()))?);
        } else if let Some(("json", given)) = long {
            let text = need("--json", given.or_else(|| words.next()))?;
            let value: Value =
                serde_json::from_str(&text).map_err(|e| Fault::invalid(format!("--json: {e}")))?;
            input.extend(value.as_object().cloned().unwrap_or_default());
        } else if let Some((name, given, schema)) = own {
            let value = if schema["type"] == "boolean" {
                given.unwrap_or_default()
            } else {
                need(&word, given.or_else(|| words.next()))?
            };
            let value = if schema["contentEncoding"] == "base64" {
                json!(BASE64.encode(file(&value)?))
            } else {
                scalar(&schema, &value)
            };
            input.insert(name.to_owned(), value);
        } else {
            let short = accepted.iter().find_map(|o| {
                let hit = o
                    .short
                    .iter()
                    .find(|s| word.starts_with(s.as_str()) && !word.starts_with("--"))?;
                Some((*o, hit.as_str(), word[hit.len()..].to_owned()))
            });
            // `-sS` and `-vv` are whole options: the switch itself says the value.
            if let (None, Some((o, hit, rest)), Some(map)) =
                (&long, &short, short.as_ref().and_then(|s| s.0.argv.as_ref()))
            {
                let held = input.get(&o.name).cloned();
                let value = if map.contains_key("flag") {
                    json!(held.and_then(|v| v.as_u64()).unwrap_or(0) + 1 + rest.len() as u64)
                } else {
                    let named =
                        map.iter().find(|(_, switch)| *switch == hit).map(|(name, _)| json!(name));
                    let named = named.ok_or_else(|| {
                        Fault::invalid(format!("{word}: use --{} instead", o.name))
                    })?;
                    json!(
                        held.as_ref()
                            .and_then(Value::as_array)
                            .into_iter()
                            .flatten()
                            .cloned()
                            .chain([named])
                            .collect::<Vec<_>>()
                    )
                };
                input.insert(o.name.clone(), value);
                continue;
            }
            let (o, name, given) = match (long, short) {
                (Some((name, given)), _) => {
                    let o = accepted.iter().find(|o| o.answers_to(name));
                    let Some(o) = o else {
                        if settings.take(&word, &mut words)? {
                            continue;
                        }
                        let known = c
                            .option(name)
                            .and_then(|o| o.reason.clone())
                            .unwrap_or_else(|| "unknown here".into());
                        return Err(Fault::invalid(format!("--{name}: {known}")));
                    };
                    (*o, name.to_owned(), given)
                }
                (None, Some((o, _, rest))) => {
                    (o, o.name.clone(), Some(rest).filter(|r| !r.is_empty()))
                }
                (None, None) => {
                    let o = accepted.iter().find(|o| o.name == "range" && !word.starts_with('-'));
                    let unknown = || Fault::invalid(format!("{}: unknown here", shown(&word)));
                    let o = o.ok_or_else(unknown)?;
                    (*o, "range".to_owned(), Some(word.clone()))
                }
            };
            let schema = o.schema.as_ref().unwrap_or(&Value::Null);
            let alone = schema["type"] == "boolean";
            // `--top-ports` and its like may stand alone or before a number, as in masscan.
            let either = schema["anyOf"].as_array();
            let either = either.is_some_and(|kinds| kinds.iter().any(|k| k["type"] == "boolean"));
            let next = words.as_slice().first();
            let fits = next.is_some_and(|word| c.read_value(o, &name, word, None).is_some());
            let value = if alone {
                given.unwrap_or_default()
            } else if either && given.is_none() && !fits {
                "true".to_owned()
            } else {
                need(&word, given.or_else(|| words.next()))?
            };
            let value = if o.reach == Use::Content {
                let bytes = file(&value)?;
                if o.content.is_some() {
                    BASE64.encode(bytes)
                } else {
                    String::from_utf8_lossy(&bytes).into_owned()
                }
            } else {
                value
            };
            let held = input.get(&o.name);
            // The server judges the value; this only gives it the option's type.
            let typed = c.read_value(o, &name, &value, held).unwrap_or_else(|| match o.encode {
                Some(Encode::List | Encode::Indexed | Encode::Csv) => json!([value]),
                _ => json!(value),
            });
            input.insert(o.name.clone(), typed);
        }
    }
    Ok((input, server))
}

fn file(path: &str) -> Result<Vec<u8>, Fault> {
    std::fs::read(Path::new(path)).map_err(|e| Fault::invalid(format!("{path}: {e}")))
}

async fn operate(
    op: &'static Operation,
    words: Words,
    mut settings: Settings,
    out: &mut (dyn Write + Send),
) -> Result<(), Fault> {
    if words.as_slice().iter().any(|w| w == "--help") {
        return Ok(write!(out, "{}", command_usage(op))?);
    }
    let (input, server) = read_input(op, words, &mut settings)?;
    settings.load()?;
    if let Some(url) = server {
        return remote(op, &url, input, &settings, out);
    }
    let engine = match settings.engine(false).await {
        Ok(engine) => engine,
        // A running server owns the jobs and the budgets, so it does the work.
        Err(f) => match f.details.first().filter(|_| f.code == Code::Conflict) {
            Some(url) => return remote(op, url, input, &settings, out),
            None => return Err(f),
        },
    };
    if op.mode == Mode::Job {
        return Err(Fault::new(
            Code::Conflict,
            "a job needs a running service: masscan --api, then --server URL; or use scan run",
        ));
    }
    let (sink, mut events) = channel::<Value>(64);
    let sink = (op.mode == Mode::Stream).then_some(sink);
    let call = engine.call(&op.id, Value::Object(input), "cli", sink);
    let print = async {
        while let Some(event) = events.recv().await {
            writeln!(out, "{event}")?;
        }
        Ok::<_, std::io::Error>(out)
    };
    let stopped = Err(Fault::new(Code::Failed, "stopped by a signal"));
    let (answer, out) =
        attended(&engine, &settings, stopped, async { Ok(tokio::join!(call, print)) }).await?;
    Ok(show(op, &answer?, out?)?)
}

fn show(op: &Operation, answer: &Value, out: &mut (dyn Write + Send)) -> std::io::Result<()> {
    if op.mode == Mode::Stream { writeln!(out, "{answer}") } else { writeln!(out, "{answer:#}") }
}

/// The same operation, asked of a running server over its HTTP API.
fn remote(
    op: &Operation,
    url: &str,
    mut input: Map<String, Value>,
    settings: &Settings,
    out: &mut (dyn Write + Send),
) -> Result<(), Fault> {
    let mut path = op.path.clone();
    for name in op.input.keys() {
        let hole = format!("{{{name}}}");
        if path.contains(&hole) {
            path = path.replace(&hole, &contract::text(&input.remove(name).unwrap_or_default()));
        }
    }
    let agent: ureq::Agent =
        ureq::Agent::config_builder().http_status_as_error(false).build().into();
    let target = format!("{}{path}", url.trim_end_matches('/'));
    let token = settings.token()?.map(|t| format!("Bearer {t}")).unwrap_or_default();
    let common = [("x-masscan-surface", "cli"), ("authorization", token.as_str())];
    let sent = if op.method == "POST" {
        let request = common.iter().fold(agent.post(&target), |r, (k, v)| r.header(*k, *v));
        request.header("content-type", "application/json").send(Value::Object(input).to_string())
    } else {
        let request = if op.method == "GET" { agent.get(&target) } else { agent.delete(&target) };
        let request = common.iter().fold(request, |r, (k, v)| r.header(*k, *v));
        input.iter().fold(request, |r, (k, v)| r.query(k, contract::text(v))).call()
    };
    let unreachable =
        |e: &dyn std::fmt::Display| Fault::new(Code::PrerequisiteMissing, format!("{url}: {e}"));
    let mut response = sent.map_err(|e| unreachable(&e))?;
    let good = response.status().is_success();
    let reader = BufReader::new(response.body_mut().as_reader());
    if good && op.mode == Mode::Stream {
        for line in reader.lines() {
            if let Some(data) = line?.strip_prefix("data: ") {
                writeln!(out, "{data}")?;
            }
        }
        return Ok(());
    }
    let answer: Value = serde_json::from_reader(reader).map_err(|e| unreachable(&e))?;
    if good {
        return Ok(show(op, &answer, out)?);
    }
    let error = &answer["error"];
    let codes = [
        Code::InvalidInput,
        Code::Unauthorized,
        Code::ScopeDenied,
        Code::NotFound,
        Code::Conflict,
        Code::PrerequisiteMissing,
        Code::Internal,
    ];
    let code = codes.into_iter().find(|c| error["code"] == c.name()).unwrap_or(Code::Failed);
    let details = error["details"].as_array().into_iter().flatten().map(contract::text).collect();
    Err(Fault::new(code, contract::text(&error["message"])).with(details))
}
