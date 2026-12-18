//! The command line: the operator's switches, the contract's operations as commands, and the
//! generated documents. Nothing here names an option of masscan; the contract does.

use crate::contract::{self, Contract, Encode, Mode, Operation, Use, scalar, sha256};
use crate::docs;
use crate::engine::Engine;
use crate::fault::{Code, Fault};
use crate::http::{Site, router};
use crate::jobs::Store;
use crate::mcp;
use crate::policy::{Policy, Span};
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::signal::unix::{SignalKind, signal};
use tokio::sync::mpsc::channel;

type Words = std::vec::IntoIter<String>;

/// What the operator's switches said; every name is from the contract.
#[derive(Default)]
pub struct Switches(BTreeMap<String, Vec<String>>);

impl Switches {
    /// Takes `--name value` or `--name=value` if it is a switch, and says whether it was.
    fn take(&mut self, word: &str, words: &mut Words) -> Result<bool, Fault> {
        let Some(word) = word.strip_prefix("--") else { return Ok(false) };
        let (name, given) =
            word.split_once('=').map_or((word, None), |(n, v)| (n, Some(v.to_owned())));
        let Some(switch) = Contract::get().switches.iter().find(|s| s.name == name) else {
            return Ok(false);
        };
        let held = self.0.entry(name.to_owned()).or_default();
        if switch.value.is_some() {
            let value = given.or_else(|| words.next());
            let value = value.ok_or_else(|| Fault::invalid(format!("--{name} needs a value")))?;
            if !switch.repeat {
                held.clear();
            }
            held.push(value);
        }
        Ok(true)
    }

    fn all(&self, name: &str) -> Vec<String> {
        self.0.get(name).cloned().unwrap_or_default()
    }

    fn one(&self, name: &str) -> Option<String> {
        let default = || Contract::get().switches.iter().find(|s| s.name == name)?.default.clone();
        self.all(name).pop().or_else(default)
    }

    fn number<T: std::str::FromStr>(&self, name: &str) -> Result<T, Fault> {
        let value = self.one(name).unwrap_or_default();
        value
            .parse()
            .map_err(|_| Fault::invalid(format!("--{name}: {value} is not a number it can use")))
    }

    fn token(&self) -> Result<Option<String>, Fault> {
        let Some(path) = self.one("token-file") else { return Ok(None) };
        let token = std::fs::read_to_string(&path)
            .map_err(|e| Fault::invalid(format!("--token-file {path}: {e}")))?;
        match token.trim() {
            t if t.len() < 16 => Err(Fault::invalid("the token is shorter than 16 characters")),
            t => Ok(Some(t.to_owned())),
        }
    }

    fn policy(&self) -> Result<Policy, Fault> {
        let allow = self.all("allow");
        let spans = allow.iter().map(|r| Span::parse(r)).collect::<Result<_, _>>();
        Ok(Policy {
            spans: spans.map_err(|e| Fault::invalid(format!("--allow {e}")))?,
            allow,
            max_rate: self.number("max-rate")?,
            max_packets: self.number("max-packets")?,
            max_duration: self.number("max-duration")?,
            max_jobs: self.number("max-jobs")?,
            max_output: self.number("max-output")?,
            keep_jobs: self.number("keep-jobs")?,
            allow_scripts: self.0.contains_key("allow-scripts"),
            token: self.token()?.map(|t| sha256(t.as_bytes())),
        })
    }

    fn state_dir(&self) -> PathBuf {
        let env = |name: &str| std::env::var_os(name).map(PathBuf::from);
        let given = self.one("state-dir").map(PathBuf::from);
        let usual = || env("XDG_STATE_HOME").or_else(|| Some(env("HOME")?.join(".local/state")));
        given.unwrap_or_else(|| usual().unwrap_or_else(std::env::temp_dir).join("masscand"))
    }

    /// The masscan named, or the one beside this executable, or the one on the path.
    fn masscan(&self) -> PathBuf {
        let beside = std::env::current_exe()
            .ok()
            .map(|p| p.with_file_name("masscan"))
            .filter(|p| p.exists());
        self.one("masscan").map(PathBuf::from).or(beside).unwrap_or_else(|| "masscan".into())
    }

    async fn engine(&self) -> Result<Arc<Engine>, Fault> {
        let policy = self.policy()?;
        let store = Store::open(&self.state_dir(), policy.keep_jobs)?;
        Ok(Engine::new(self.masscan(), policy, store).await)
    }
}

/// Does the work until it ends, or until a signal ends it with `stopped`. No scan is left behind.
async fn attended<T>(
    engine: &Engine,
    stopped: Result<T, Fault>,
    work: impl Future<Output = Result<T, Fault>>,
) -> Result<T, Fault> {
    let (mut term, mut int) = (signal(SignalKind::terminate())?, signal(SignalKind::interrupt())?);
    let ended = tokio::select! {
        ended = work => ended,
        _ = term.recv() => stopped,
        _ = int.recv() => stopped,
    };
    engine.close().await;
    ended
}

pub fn usage() -> String {
    let c = Contract::get();
    let mut out = String::from(
        "usage: masscand [switches] <command> [options]\n\n\
         masscan's functions over HTTP, MCP, WebMCP and this command line, from one contract.\n\n\
         commands:\n  serve                    HTTP API, web interface, MCP at /mcp, WebMCP in the page\n  \
         mcp                      MCP over standard input and output\n  \
         generate [--check]       write the derived documents, or refuse stale ones (--root DIR)\n  \
         closure                  compare the contract with masscan's source (--root DIR)\n",
    );
    for op in &c.operations {
        out.push_str(&format!("  {:<24} {}\n", op.command(), op.title));
    }
    out.push_str("\noptions of a command: masscand <command> --help\n  --server URL             ask a running server instead of working here\n  --json JSON              the whole input at once\n\nswitches:\n");
    for s in &c.switches {
        let name = format!("--{} {}", s.name, s.value.as_deref().unwrap_or_default());
        let default = s.default.as_ref().map_or(String::new(), |d| format!(" [{d}]"));
        out.push_str(&format!("  {name:<24} {}{default}\n", s.summary));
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
            eprintln!("{:#}", f.json());
            f.code.exit()
        }
    }
}

async fn run(args: Vec<String>, out: &mut (dyn Write + Send)) -> Result<(), Fault> {
    let (mut words, mut switches) = (args.into_iter(), Switches::default());
    let mut command: Vec<String> = Vec::new();
    while let Some(word) = words.next() {
        if switches.take(&word, &mut words)? {
            continue;
        }
        command.push(word);
        let single = ["serve", "mcp", "generate", "closure", "help", "--help", "-h"]
            .contains(&command[0].as_str());
        if command.len() == 2 || single {
            break;
        }
    }
    let name = command.join(" ");
    match name.as_str() {
        "" | "help" | "--help" | "-h" => Ok(write!(out, "{}", usage())?),
        "generate" | "closure" => maintain(&name, words, out),
        "serve" | "mcp" => {
            while let Some(word) = words.next() {
                if !switches.take(&word, &mut words)? {
                    return Err(Fault::invalid(format!(
                        "{name}: {word} is not a switch; see masscand help"
                    )));
                }
            }
            if name == "mcp" {
                let engine = switches.engine().await?;
                let talk = async {
                    Ok(mcp::stdio(engine.clone(), tokio::io::stdin(), tokio::io::stdout()).await?)
                };
                return attended(&engine, Ok(()), talk).await;
            }
            serve(&switches, out).await
        }
        _ => {
            let op = Contract::get().operations.iter().find(|o| o.command() == name);
            let op =
                op.ok_or_else(|| Fault::invalid(format!("no command {name}; see masscand help")))?;
            operate(op, words, switches, out).await
        }
    }
}

async fn serve(switches: &Switches, out: &mut (dyn Write + Send)) -> Result<(), Fault> {
    let listen = switches.one("listen").unwrap_or_default();
    let engine = switches.engine().await?;
    let listener = tokio::net::TcpListener::bind(&listen).await;
    let listener = listener.map_err(|e| Fault::invalid(format!("--listen {listen}: {e}")))?;
    let address = listener.local_addr()?;
    if !address.ip().is_loopback() && engine.policy.token.is_none() {
        return Err(Fault::invalid(format!(
            "{address} can be reached from outside; that needs --token-file"
        )));
    }
    let url = format!("http://{address}");
    let mut hosts = switches.all("public-host");
    hosts.extend([
        "localhost".into(),
        "127.0.0.1".into(),
        "[::1]".into(),
        url["http://".len()..].rsplit_once(':').map_or("", |(h, _)| h).into(),
    ]);
    engine.store.publish(&url)?;
    let app = router(Arc::new(Site { engine: engine.clone(), hosts }));
    // Announced only once a signal would be heard.
    let work =
        async { Ok(announce(&engine, &url, out).map(|()| axum::serve(listener, app))?.await?) };
    attended(&engine, Ok(()), work).await
}

fn announce(engine: &Engine, url: &str, out: &mut dyn Write) -> std::io::Result<()> {
    writeln!(out, "masscand serves {url}  (MCP {url}/mcp, OpenAPI {url}/openapi.json)")?;
    for missing in engine.operations().iter().filter_map(|o| o["blocked"].as_str()).take(1) {
        writeln!(out, "masscan is not available: {missing}")?;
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
            _ => return Err(Fault::invalid(format!("{name}: {word} is unknown"))),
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
    switches: &mut Switches,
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
                        if switches.take(&word, &mut words)? {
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
                    let o = o.ok_or_else(|| Fault::invalid(format!("{word}: unknown here")))?;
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
    mut switches: Switches,
    out: &mut (dyn Write + Send),
) -> Result<(), Fault> {
    if words.as_slice().iter().any(|w| w == "--help") {
        return Ok(write!(out, "{}", command_usage(op))?);
    }
    let (input, server) = read_input(op, words, &mut switches)?;
    if let Some(url) = server {
        return remote(op, &url, input, &switches, out);
    }
    let engine = match switches.engine().await {
        Ok(engine) => engine,
        // A running server owns the jobs and the budgets, so it does the work.
        Err(f) if f.code == Code::Conflict && f.details[0].starts_with("http") => {
            return remote(op, &f.details[0], input, &switches, out);
        }
        Err(f) => return Err(f),
    };
    if op.mode == Mode::Job {
        return Err(Fault::new(
            Code::Conflict,
            "a job needs a running server: masscand serve, then --server URL; or use scan run",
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
    let (answer, out) = attended(&engine, stopped, async { Ok(tokio::join!(call, print)) }).await?;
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
    switches: &Switches,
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
    let token = switches.token()?.map(|t| format!("Bearer {t}")).unwrap_or_default();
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
