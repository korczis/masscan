//! The one place an operation is carried out. HTTP, MCP, WebMCP and the command line all call
//! `Engine::call`; it validates the input, admits it, runs it, and validates the answer.

use crate::bpf::{self, lang::Link};
use crate::contract::{Contract, Mode, Operation, sha256, text};
use crate::fault::{Code, Fault};
use crate::jobs::{
    FIRST_RECORDS, Job, Owned, Queue, Store, Workspace, input_hash, now_ms, private_file,
};
use crate::masscan::{self, Masscan, Running, Said};
use crate::policy::{Policy, Span};
use crate::script;
use crate::{capture, extensions};
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use futures_util::stream::{Stream, unfold};
use jsonschema::Validator;
use nix::sys::signal::Signal;
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};
use tokio::sync::mpsc::{Receiver, Sender};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use tokio::time::{Instant, sleep, sleep_until};

/// Where the events of a streaming operation go.
pub type Sink = Option<Sender<Value>>;
type Answer = Result<Value, Fault>;
type Input = Map<String, Value>;

/// Time a cancelled masscan gets to write down where it stopped.
const GRACE: Duration = Duration::from_secs(3);
const ASKS: usize = 4;
/// Packages checked or installed at once; more wait their turn. Each runs its fixtures.
const TRIALS: usize = 2;
/// Streams (server-sent events) held open at once, over every surface that streams.
pub const STREAMS: usize = 64;
const ASK_SECONDS: u64 = 60;
const ASK_BYTES: u64 = 16 << 20;

struct Checks {
    input: Validator,
    output: Validator,
}

/// What the operator's settings make of an engine.
pub struct Setup {
    /// Where the server keeps its state; installed handlers are under `extensions/`.
    pub state: PathBuf,
    pub masscan: PathBuf,
    /// The operator named that masscan, so the server is not ready without it.
    pub required: bool,
    pub policy: Policy,
    /// Options of a scan that apply when the caller leaves them out.
    pub job_defaults: Input,
}

/// How an engine is reached, for those who ask about it.
#[derive(Debug, Clone)]
pub struct Serving {
    pub surfaces: Vec<&'static str>,
    /// Its address, or `None` on standard streams.
    pub address: Option<String>,
}

pub struct Engine {
    pub contract: &'static Contract,
    pub policy: Policy,
    pub store: Store,
    /// Set once, by whatever serves this engine.
    pub serving: OnceLock<Serving>,
    masscan: Result<Masscan, Fault>,
    required: bool,
    job_defaults: Input,
    /// No job begins once this is true. It is held while one is being made.
    stopping: Mutex<bool>,
    checks: BTreeMap<String, Checks>,
    queue: Queue,
    turns: Semaphore,
    /// Turns for running a package's fixtures (extensions.validate, extensions.install).
    trials: Semaphore,
    /// Turns for holding a stream open; see [`Engine::open_stream`].
    pub streams: Arc<Semaphore>,
    pub scripts: Arc<Semaphore>,
    /// Capture sessions and installed handlers, or why there are none.
    pub runtime: Result<Arc<capture::Runtime>, Fault>,
}

/// A planned scan: its directory, the arguments masscan gets, and what it will do.
struct Planned {
    ws: Workspace,
    args: Vec<String>,
    plan: Value,
    only: (&'static str, u32),
}

impl Engine {
    pub async fn new(setup: Setup, store: Store) -> Arc<Self> {
        let Setup { state, masscan, required, policy, job_defaults } = setup;
        let runtime = capture::Runtime::new(&state.join("extensions")).and_then(|runtime| {
            if let Some(folder) = &policy.handlers {
                runtime.load(folder, &policy)?;
            }
            Ok(Arc::new(runtime))
        });
        let contract = Contract::get();
        let compile = |schema: &Value| {
            jsonschema::validator_for(schema).expect("the contract's schemas compile")
        };
        let checks = contract.operations.iter().map(|op| {
            let input = compile(&contract.input_schema(op, None));
            (op.id.clone(), Checks { input, output: compile(&contract.output_schema(op, None)) })
        });
        let checks = checks.collect();
        let masscan = Masscan::probe(&masscan).await;
        Arc::new(Self {
            contract,
            policy,
            store,
            serving: OnceLock::new(),
            masscan,
            required,
            job_defaults,
            stopping: Mutex::new(false),
            checks,
            queue: Queue::default(),
            turns: Semaphore::new(ASKS),
            trials: Semaphore::new(TRIALS),
            streams: Arc::new(Semaphore::new(STREAMS)),
            scripts: Arc::new(Semaphore::new(script::TURNS)),
            runtime,
        })
    }

    /// The masscan that answered at the start, as long as it is still there. Everything that says
    /// whether this server can scan asks here, so that no two answers differ.
    fn masscan(&self) -> Result<&Masscan, Fault> {
        let masscan = self.masscan.as_ref().map_err(Clone::clone)?;
        match masscan.file().is_file() {
            true => Ok(masscan),
            false => {
                let gone = format!("{} is gone", masscan.path.display());
                Err(Fault::new(Code::PrerequisiteMissing, gone))
            }
        }
    }

    /// A turn to hold a stream open, given back when the stream ends or its reader leaves. When
    /// as many are open as may be, the next is refused before its call starts.
    pub fn open_stream(&self) -> Result<OwnedSemaphorePermit, Fault> {
        self.streams.clone().try_acquire_owned().map_err(|_| {
            Fault::new(
                Code::PrerequisiteMissing,
                format!("{STREAMS} streams are open, as many as may be; close one and try again"),
            )
        })
    }

    /// A short masscan run that prints and ends. Few run at once, however many callers ask.
    async fn ask(
        &self,
        args: &[String],
        dir: &Path,
        limit: u64,
        seconds: u64,
    ) -> Result<Said, Fault> {
        let masscan = self.masscan()?;
        let _turn = self.turns.acquire().await;
        masscan.ask(args, dir, limit, seconds).await
    }

    /// Takes no new job, tells every job under way to end, and waits until each has written down
    /// where it stopped, so that no masscan outlives its server.
    pub async fn close(&self) {
        *self.stopping() = true;
        let jobs = self.store.list();
        jobs.iter().for_each(|job| job.cancel.notify_one());
        for job in jobs {
            job.wait(u64::MAX).await;
        }
    }

    fn stopping(&self) -> MutexGuard<'_, bool> {
        self.stopping.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Why a job ends that was told to: its caller no longer wants it, or the server stops.
    fn told_to_end(&self) -> (&'static str, String) {
        if *self.stopping() {
            return ("interrupted", "the server was stopped".into());
        }
        ("cancelled", "cancelled".into())
    }

    /// Whether this server can do its work now, for a supervisor. What a scan needs besides is
    /// shown apart, because a server without it still plans, converts and answers.
    pub fn readiness(&self) -> (bool, Value) {
        let worker = masscan::describe(self.masscan(), self.required);
        let checks = json!({
            "state-directory": self.store.workspace().is_ok(),
            "accepts-work": !*self.stopping(),
            "named-masscan": !self.required || worker["available"] == true,
        });
        let ready = checks.as_object().is_some_and(|c| c.values().all(|ok| *ok == true));
        let surfaces = self.serving.get().map(|s| s.surfaces.clone()).unwrap_or_default();
        let scans = json!({"masscan": worker["available"], "raw-packets": worker["raw-packets"]});
        (ready, json!({"ready": ready, "surfaces": surfaces, "checks": checks, "scans": scans}))
    }

    /// Carries out one operation for one caller. Dropping the future cancels a scan it waits for.
    pub async fn call(
        self: &Arc<Self>,
        id: &str,
        input: Value,
        caller: &str,
        sink: Sink,
    ) -> Answer {
        let op = self.contract.operation(id);
        let op = op.ok_or_else(|| Fault::new(Code::NotFound, format!("no operation {id}")))?;
        let checks = &self.checks[id];
        let wrong: Vec<String> =
            checks.input.iter_errors(&input).take(20).map(|e| complaint(&e)).collect();
        let Value::Object(mut input) = input else {
            return Err(Fault::invalid("the input is an object").with(wrong));
        };
        if !wrong.is_empty() {
            return Err(Fault::invalid(format!("the input does not fit {id}")).with(wrong));
        }
        for (name, schema) in &op.input {
            if let (None, Some(default)) = (input.get(name), schema.get("default")) {
                input.insert(name.clone(), default.clone());
            }
        }
        let answer = self.run(op, input, caller, sink).await?;
        let broken = checks.output.iter_errors(&answer).next().map(|e| complaint(&e));
        match broken {
            None => Ok(answer),
            Some(e) => Err(Fault::new(Code::Internal, format!("{id} broke its contract: {e}"))),
        }
    }

    async fn run(
        self: &Arc<Self>,
        op: &Operation,
        input: Input,
        caller: &str,
        sink: Sink,
    ) -> Answer {
        let job = || self.store.get(input["job"].as_str().unwrap_or_default());
        let number = |name: &str| input.get(name).and_then(Value::as_u64).unwrap_or(0);
        if let Some(capture) = capture::Op::of(&op.id) {
            return self.capture(capture, input, sink).await;
        }
        match op.id.as_str() {
            "scan.run" | "scan.start" | "scan.stream" => {
                let job = self.start(&op.id, &input, self.filled(&input), caller).await?;
                if op.mode == Mode::Job {
                    return Ok(job.view());
                }
                let _owned = Owned(job.clone());
                follow(&job, 0, sink).await
            }
            "scan.plan" => Ok(self.plan(&self.filled(&input), false).await?.plan),
            "scan.resume" => {
                let input = self.resumed(&*job()?)?;
                Ok(self.start(&op.id, &input, input.clone(), caller).await?.view())
            }
            "targets.list" => self.targets(&input, number("limit") as usize).await,
            "targets.ranges" | "targets.cidr" => {
                let flag = if op.id == "targets.cidr" { "--echo-cidr" } else { "--readrange" };
                let said = self.describe(&input, flag).await?;
                let text = said.text();
                let lines: Vec<&str> =
                    text.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
                Ok(json!({"ranges": lines}))
            }
            "config.echo" => {
                let flag = if input["all"] == true { "--echo-all" } else { "--echo" };
                Ok(json!({"text": self.describe(&input, flag).await?.text()}))
            }
            "config.parse" => {
                let (options, skipped) =
                    self.contract.read_conf(input["text"].as_str().unwrap_or_default());
                Ok(json!({"options": options, "skipped": skipped}))
            }
            "results.convert" => self.convert(&input).await,
            "jobs.list" => {
                let after = input.get("after").and_then(Value::as_str);
                let state = input.get("state").and_then(Value::as_str);
                let jobs = self
                    .store
                    .list()
                    .into_iter()
                    .filter(|j| after.is_none_or(|a| j.id.as_str() < a));
                let mut jobs: Vec<Value> = jobs
                    .map(|j| j.view())
                    .filter(|v| state.is_none_or(|s| v["state"] == s))
                    .collect();
                let limit = number("limit") as usize;
                let next = (jobs.len() > limit).then(|| jobs[limit - 1]["id"].clone());
                jobs.truncate(limit);
                Ok(json!({"jobs": jobs, "next": next}))
            }
            "jobs.get" => Ok(job()?.view()),
            "jobs.results" => {
                let (offset, limit) = (number("offset") as usize, number("limit") as usize);
                let want = input.iter().filter(|(k, _)| matches!(k.as_str(), "ip" | "port"));
                let want = want.map(|(k, v)| (k.clone(), v.clone())).collect();
                let (records, total) = job()?.records(offset, limit, &want);
                let next = offset + records.len();
                Ok(
                    json!({"records": records, "total": total, "next": (next < total).then_some(next)}),
                )
            }
            "jobs.events" => {
                let (job, after) = (job()?, number("after"));
                let _ =
                    tokio::time::timeout(Duration::from_millis(number("wait-ms")), job.wait(after))
                        .await;
                let (events, cursor, missed, finished) =
                    job.events(after, number("limit") as usize);
                Ok(
                    json!({"events": events, "cursor": cursor, "missed": missed, "finished": finished}),
                )
            }
            "jobs.stream" => follow(&*job()?, number("after"), sink).await,
            "jobs.artifact" => {
                let (job, name) = (job()?, input["name"].as_str().unwrap_or_default());
                let file = std::fs::File::open(job.work().join(name));
                let mut file =
                    file.map_err(|_| Fault::new(Code::NotFound, format!("no artifact {name}")))?;
                let (size, offset) = (file.metadata()?.len(), number("offset"));
                let mut bytes = Vec::new();
                file.seek(SeekFrom::Start(offset))?;
                file.take(number("limit")).read_to_end(&mut bytes)?;
                Ok(artifact(name, size, offset, &bytes))
            }
            "jobs.cancel" => {
                let job = job()?;
                job.cancel.notify_one();
                job.wait(u64::MAX).await;
                Ok(job.view())
            }
            "jobs.delete" => {
                let id = job()?.id.clone();
                self.store.delete(&id)?;
                Ok(json!({"deleted": id}))
            }
            "system.status" => Ok(self.status()),
            "system.adapters" => {
                let text = self.simple(&["--iflist"], &[0]).await?;
                let adapters = text.lines().filter_map(|l| {
                    let (index, rest) = l.trim().split_once(char::is_whitespace)?;
                    let (name, about) = rest.trim().split_once(char::is_whitespace).unwrap_or((rest.trim(), ""));
                    let about = about.trim();
                    let about = about.strip_prefix('(').and_then(|a| a.strip_suffix(')')).unwrap_or(about);
                    Some(json!({"index": index.parse::<u32>().ok()?, "name": name, "description": about}))
                });
                Ok(json!({"adapters": adapters.collect::<Vec<_>>()}))
            }
            "system.adapter_check" => {
                if self.policy.spans.is_empty() {
                    return Err(Fault::new(
                        Code::ScopeDenied,
                        "checking an adapter sends ARP; the operator allowed no scope",
                    ));
                }
                let mut args: Vec<String> = Vec::new();
                if let Some(adapter) = input.get("adapter") {
                    args.extend(["--adapter".into(), text(adapter)]);
                }
                args.extend(["--debug".into(), "if".into()]);
                let ws = self.store.workspace()?;
                let said = self.ask(&args, &ws.dir, ASK_BYTES, ASK_SECONDS).await?;
                Ok(json!({"text": said.text() + said.err.as_str()}))
            }
            "system.version" => {
                let text = self.simple(&["--version"], &[1]).await?;
                let details: Input = text
                    .lines()
                    .filter_map(|l| l.split_once(": "))
                    .map(|(k, v)| (k.into(), json!(v)))
                    .collect();
                Ok(json!({"version": self.masscan()?.version, "details": details}))
            }
            "system.selftest" => {
                let ws = self.store.workspace()?;
                let said = self.ask(&["--selftest".into()], &ws.dir, ASK_BYTES, 600).await?;
                Ok(json!({"passed": said.code == Some(0), "text": said.text() + said.err.as_str()}))
            }
            "system.benchmark" => Ok(json!({"text": self.simple(&["--benchmark"], &[1]).await?})),
            "system.help" => {
                let flag = match input["topic"].as_str() {
                    Some("nmap") => "--nmap",
                    Some("usage") => "-h",
                    _ => "--help",
                };
                Ok(json!({"text": self.simple(&[flag], &[1]).await?}))
            }
            "system.capture_parse" => {
                let ws = self.store.workspace()?;
                private_file(&ws.dir.join("capture.pcap"), &bytes_of(&input["data"])?)?;
                let args = ["--banner1".into(), "capture.pcap".into()];
                let said = self.ask(&args, &ws.dir, ASK_BYTES, ASK_SECONDS).await?;
                let text = said.text() + said.err.as_str();
                Ok(
                    json!({"parsed": said.code == Some(1) && !text.contains("can't open"), "text": text}),
                )
            }
            "bpf.compile" => {
                let link =
                    Link::named(input.get("link").and_then(Value::as_str).unwrap_or_default());
                Ok(bpf::program(&bpf::given(&input, link)?, link))
            }
            "bpf.run" => bpf::over(&input, &bytes_of(&input["data"])?),
            "bpf.language" => Ok(bpf::language()),
            "bpf.derive" => self.answers(&input).await,
            "script.run" | "script.stream" => script::run(self, &input, caller, sink).await,
            "script.check" => {
                Ok(script::check(self.contract, input["source"].as_str().unwrap_or_default()))
            }
            "script.functions" => Ok(json!({"functions": script::functions(self.contract)})),
            "script.library" => Ok(json!({"scripts": script::library()})),
            "contract.options" => {
                let name = input.get("name").and_then(Value::as_str);
                let options =
                    self.contract.options.iter().filter(|o| name.is_none_or(|n| o.answers_to(n)));
                let options: Vec<Value> = options
                    .map(|o| json!(o))
                    .filter(|o| input.get("use").is_none_or(|u| o["use"] == *u))
                    .collect();
                Ok(json!({"total": options.len(), "options": options}))
            }
            _ => Ok(
                json!({"operations": self.operations(), "fingerprint": self.contract.fingerprint}),
            ),
        }
    }

    /// Every operation, its names, and whether it can work on this server now.
    pub fn operations(&self) -> Vec<Value> {
        let mut out = describe_operations(self.contract);
        let without = self.masscan().err().map(|fault| fault.message);
        for o in &mut out {
            let blocked = match o["effect"].as_str() {
                Some("read" | "state") => None,
                _ => without.clone(),
            };
            o["available"] = json!(blocked.is_none());
            o["blocked"] = json!(blocked);
            o["offline-only"] = json!(o["effect"] == "network" && self.policy.spans.is_empty());
        }
        out
    }

    pub fn status(&self) -> Value {
        let masscan = self.masscan();
        let mut missing: Vec<String> =
            masscan.as_ref().err().map(|f| f.message.clone()).into_iter().collect();
        if self.policy.spans.is_empty() {
            missing
                .push("no scope: start the server with --allow RANGE to let scans transmit".into());
        }
        let mut jobs = BTreeMap::<String, u64>::new();
        for job in self.store.list() {
            *jobs.entry(job.state()).or_default() += 1;
        }
        json!({
            "name": env!("CARGO_PKG_NAME"), "version": env!("CARGO_PKG_VERSION"),
            "masscan": masscan.as_ref().ok().map(|m| &m.version),
            "ready": missing.is_empty(), "missing": missing, "policy": self.policy.json(),
            "jobs": jobs, "source": env!("CARGO_PKG_REPOSITORY"),
            "service": self.serving.get().map(|s| json!({
                "surfaces": s.surfaces, "address": s.address, "stopping": *self.stopping(),
                "transport": if s.address.is_some() { "http" } else { "stdio" },
                "contract": self.contract.fingerprint,
            })),
            "worker": masscan::describe(masscan, self.required),
            "job-defaults": self.job_defaults,
        })
    }

    /// A masscan switch that only prints. Its exit status says little, so the good ones are named.
    async fn simple(&self, args: &[&str], good: &[i32]) -> Result<String, Fault> {
        let args: Vec<String> = args.iter().map(|a| (*a).to_owned()).collect();
        let ws = self.store.workspace()?;
        let said = self.ask(&args, &ws.dir, ASK_BYTES, 300).await?;
        match said.code {
            // Some print to standard output, some to standard error.
            Some(code) if good.contains(&code) => Ok(said.text() + said.err.as_str()),
            code => Err(Fault::new(
                Code::Failed,
                format!("masscan {} ended with {code:?}", args.join(" ")),
            )
            .with(masscan::complaints(&said.err))),
        }
    }

    /// Writes the configuration of an input into a workspace and returns the arguments that read it.
    fn configure(&self, ws: &Workspace, input: &Input, extra: &str) -> Result<Vec<String>, Fault> {
        if input.contains_key("script") && !self.policy.allow_scripts {
            return Err(Fault::new(
                Code::ScopeDenied,
                "the operator has not enabled scripts (--allow-scripts)",
            ));
        }
        let prepared = self.contract.prepare(input, &ws.dir.to_string_lossy())?;
        for (name, bytes) in &prepared.files {
            private_file(&ws.dir.join(name), bytes)?;
        }
        let conf = ws.dir.join("scan.conf");
        private_file(&conf, format!("{}{extra}", prepared.conf).as_bytes())?;
        let mut args = prepared.argv;
        args.extend(["-c".into(), conf.to_string_lossy().into_owned()]);
        Ok(args)
    }

    /// Asks masscan about an input with one of its switches that print instead of scanning.
    async fn describe(&self, input: &Input, flag: &str) -> Result<Said, Fault> {
        let ws = self.store.workspace()?;
        let mut args = self.configure(&ws, input, "")?;
        args.push(flag.into());
        self.heard(self.ask(&args, &ws.dir, ASK_BYTES, ASK_SECONDS).await?)
    }

    /// masscan prints a complaint and goes on, often to exit status 0; here a complaint is a refusal.
    fn heard(&self, said: Said) -> Result<Said, Fault> {
        let wrong = masscan::complaints(&said.err);
        if wrong.is_empty() && (said.code == Some(0) || said.cut) {
            return Ok(said);
        }
        if masscan::needs_lua(&said.err) {
            return Err(Fault::new(
                Code::PrerequisiteMissing,
                "masscan found no Lua 5.3 library to run the script with",
            ));
        }
        Err(Fault::invalid("masscan does not accept this configuration").with(wrong))
    }

    /// Lets masscan itself say what it understood, and judges that rather than the caller's words.
    async fn plan(&self, input: &Input, strict: bool) -> Result<Planned, Fault> {
        let ws = self.store.workspace()?;
        let mut args = self.configure(&ws, input, &managed(input)?)?;
        args.push("--echo".into());
        let said = self.heard(self.ask(&args, &ws.dir, ASK_BYTES, ASK_SECONDS).await?)?;
        args.pop();
        let echo = said.text();
        let all = |key: &str| -> Vec<String> {
            let lines =
                echo.lines().filter_map(|l| l.split_once('=')).filter(|(k, _)| k.trim() == key);
            lines.map(|(_, v)| v.trim().to_owned()).collect()
        };
        let one = |key: &str| all(key).pop().unwrap_or_default();
        let (ranges, ports) = (all("range"), one("ports"));
        let spans = ranges.iter().map(|r| Span::parse(r));
        let addresses = spans.filter_map(Result::ok).fold(0u128, |n, s| n.saturating_add(s.size()));
        let (count, first) = masscan::count_ports(&ports);
        let number = |key: &str| one(key).parse::<u128>().unwrap_or(0);
        let keys = echo.lines().filter_map(|l| l.split_once('=')).map(|(k, _)| k.trim());
        let adapters = keys.filter(|k| k.starts_with("adapter[")).count().max(1) as u128;
        let whole = addresses.saturating_mul(count);
        let (index, most) = (number("resume-index"), number("resume-count"));
        let places = masscan::part(whole, index, most, &one("shard"), adapters);
        let probes = places.saturating_mul(number("retries") + 1);
        let rate: f64 = one("rate").parse().unwrap_or(0.0);
        let transmits = one("offline") != "true";
        let refusal = self.refuses(input, &ranges, probes, rate, transmits);
        let plan = json!({
            "ranges": ranges, "ports": ports, "addresses": addresses.to_string(), "probes": probes.to_string(),
            "rate": rate, "seconds": if rate > 0.0 { probes as f64 / rate } else { 0.0 }, "transmits": transmits,
            "admitted": refusal.is_none(), "refusal": refusal.as_ref().map(|f| &f.message),
            "fingerprint": sha256(&std::fs::read(ws.dir.join("scan.conf"))?), "policy": self.policy.json()["fingerprint"],
        });
        match refusal {
            Some(fault) if strict => Err(fault),
            _ => Ok(Planned { ws, args, plan, only: first.unwrap_or(("tcp", 80)) }),
        }
    }

    fn refuses(
        &self,
        input: &Input,
        ranges: &[String],
        probes: u128,
        rate: f64,
        transmits: bool,
    ) -> Option<Fault> {
        if ranges.is_empty() || probes == 0 {
            return Some(Fault::invalid(
                "nothing to scan: it needs targets and ports, and exclusions may have removed them",
            ));
        }
        if probes > self.policy.max_packets {
            let limit = self.policy.max_packets;
            return Some(Fault::new(
                Code::ScopeDenied,
                format!("{probes} probes are more than the operator's --max-packets {limit}"),
            ));
        }
        // Redis is reached over an ordinary connection, offline or not.
        let redis =
            input.get("redis").map(|r| text(r).split(':').next().unwrap_or_default().to_owned());
        if let Some(fault) = redis.and_then(|ip| self.policy.admit(&[ip]).err()) {
            return Some(fault);
        }
        if !transmits {
            return None;
        }
        if rate > self.policy.max_rate {
            let limit = self.policy.max_rate;
            return Some(Fault::new(
                Code::ScopeDenied,
                format!("rate {rate} is above the operator's --max-rate {limit}"),
            ));
        }
        self.policy.admit(ranges).err()
    }

    /// The filter for what a scan gets back, from what masscan makes of the scan.
    async fn answers(&self, input: &Input) -> Answer {
        let plan = self.plan(input, false).await?.plan;
        let blocks = self.describe(input, "--echo-cidr").await?.text();
        let blocks: Vec<String> = blocks.split_whitespace().map(str::to_owned).collect();
        let own = input.get("adapter-port").and_then(Value::as_array);
        let own: Vec<String> = own.into_iter().flatten().map(text).collect();
        let (expression, notes) = match input.get("vlan") {
            Some(_) => bpf::tagged(),
            None => bpf::answers(&blocks, &text(&plan["ports"]), &own),
        };
        let program = bpf::program(&bpf::compile(&expression, Link::Ethernet)?, Link::Ethernet);
        Ok(json!({"expression": expression, "notes": notes, "program": program}))
    }

    async fn targets(&self, input: &Input, limit: usize) -> Answer {
        let planned = self.plan(input, false).await?;
        if planned.plan["ranges"].as_array().is_some_and(Vec::is_empty) {
            return Err(Fault::invalid("no targets: exclusions may have removed them"));
        }
        let mut args = planned.args;
        args.push("-sL".into());
        // The longest line is an IPv6 address with a port; one line more shows there are others.
        let said = self.ask(&args, &planned.ws.dir, (limit as u64 + 1) * 56, ASK_SECONDS).await?;
        let said = self.heard(said)?;
        let text = said.text();
        let whole = if said.cut { &text[..text.rfind('\n').unwrap_or(0)] } else { &text[..] };
        let mut targets: Vec<Value> =
            whole.lines().filter_map(|l| masscan::target(l, planned.only)).collect();
        let truncated = said.cut || targets.len() > limit;
        targets.truncate(limit);
        Ok(json!({"targets": targets, "truncated": truncated}))
    }

    async fn convert(&self, input: &Input) -> Answer {
        let bytes = match (input.get("job"), input.get("data")) {
            (Some(id), None) => {
                let file = self.store.get(&text(id))?.work().join("scan.binary");
                std::fs::read(file).map_err(|_| {
                    Fault::new(Code::Conflict, "the job kept no binary file; scan with output-format binary to convert later")
                })?
            }
            (None, Some(data)) => bytes_of(data)?,
            _ => return Err(Fault::invalid("send either job or data")),
        };
        if bytes.is_empty() {
            return Err(Fault::new(
                Code::Conflict,
                "masscan writes an empty file when nothing answered, so there is nothing to convert",
            ));
        }
        if !bytes.starts_with(b"masscan/1.1") {
            return Err(Fault::invalid("not a masscan/1.1 binary scan file"));
        }
        let ws = self.store.workspace()?;
        private_file(&ws.dir.join("input.scan"), &bytes)?;
        let format = input.get("output-format").map_or("ndjson".into(), text);
        let extra = format!("output-filename = -\noutput-format = {format}\n");
        let mut args = self.configure(&ws, input, &extra)?;
        args.extend(["--readscan".into(), "input.scan".into()]);
        let said =
            self.heard(self.ask(&args, &ws.dir, self.policy.max_output, ASK_SECONDS).await?)?;
        Ok(artifact(&format!("converted.{format}"), said.out.len() as u64, 0, &said.out))
    }

    /// Where masscan paused, as the input of a new scan.
    fn resumed(&self, job: &Job) -> Result<Input, Fault> {
        let paused = std::fs::read_to_string(job.work().join("paused.conf"));
        let paused = paused
            .map_err(|_| Fault::new(Code::Conflict, "the job left no place to resume from"))?;
        let (from, _) = self.contract.read_conf(&paused);
        let mut input = job.input.clone();
        // masscan leaves the index out when it stopped before counting any; that is the beginning.
        input.extend(
            from.into_iter().filter(|(name, _)| matches!(name.as_str(), "seed" | "resume-index")),
        );
        input.remove("idempotency-key");
        Ok(input)
    }

    /// The input with the operator's habits where the caller said nothing. Only a scan and the plan
    /// of one follow them; a listing or a conversion says what it was asked.
    fn filled(&self, input: &Input) -> Input {
        let mut all = self.job_defaults.clone();
        all.extend(input.clone());
        all
    }

    /// Plans `input` and queues it. `asked` is what the caller said of it: an idempotency key stands
    /// for that, so it still finds its job after the operator changed the defaults, even if this
    /// server would refuse the scan now.
    async fn start(
        self: &Arc<Self>,
        op: &str,
        asked: &Input,
        input: Input,
        caller: &str,
    ) -> Result<Arc<Job>, Fault> {
        let secrets: Vec<&str> =
            self.contract.options.iter().filter(|o| o.secret).map(|o| o.name.as_str()).collect();
        let kept = |input: &Input| -> Input {
            let open = input.iter().filter(|(k, _)| !secrets.contains(&k.as_str()));
            open.map(|(k, v)| (k.clone(), v.clone())).collect()
        };
        let asked = input_hash(&kept(asked));
        if let Some(job) = self.store.known(caller, op, &input, &asked)? {
            return Ok(job);
        }
        let planned = self.plan(&input, true).await?;
        let input = kept(&input);
        let before = planned.ws.dir.to_string_lossy().into_owned();
        let (job, new) = {
            let stopping = self.stopping();
            if *stopping {
                return Err(Fault::new(Code::PrerequisiteMissing, "the server is stopping"));
            }
            self.store.create(planned.ws, caller, op, input, &asked, &planned.plan)?
        };
        if !new {
            return Ok(job);
        }
        // The configuration named its files in the workspace, which is now the job's directory.
        let (conf, after) = (job.dir.join("scan.conf"), job.dir.to_string_lossy().into_owned());
        private_file(&conf, std::fs::read_to_string(&conf)?.replace(&before, &after).as_bytes())?;
        let args = planned.args.iter().map(|a| a.replace(&before, &after)).collect();
        let (engine, started) = (self.clone(), job.clone());
        tokio::spawn(async move { engine.work(&started, args).await });
        Ok(job)
    }

    /// The job's own task: waits for its turn, checks the scope again, scans, and closes the job.
    async fn work(&self, job: &Job, args: Vec<String>) {
        let plan = job.view()["plan"].clone();
        let rate =
            if plan["transmits"] == true { plan["rate"].as_f64().unwrap_or(0.0) } else { 0.0 };
        let slot = tokio::select! {
            slot = self.queue.slot(&job.id, rate, self.policy.max_jobs, self.policy.max_rate) => Ok(slot),
            () = job.cancel.notified() => Err(self.told_to_end()),
        };
        let (state, reason) = match slot {
            Err((state, why)) => (state, Some(format!("{why} before it started"))),
            Ok(_slot) => match self.scan(job, &args, &plan).await {
                Ok((state, reason)) => (state, reason),
                Err(fault) => ("failed", Some(format!("{}: {}", fault.code.name(), fault.message))),
            },
        };
        let _ = std::fs::remove_file(job.dir.join("scan.conf"));
        let resumable = job.work().join("paused.conf").exists();
        let partial = state != "succeeded";
        let facts = json!({"reason": reason, "partial": partial, "finished": now_ms(), "resumable": resumable});
        if let Err(e) = job.change(state, facts) {
            job.log(&format!("the job could not be saved: {e}"));
        }
    }

    async fn scan(
        &self,
        job: &Job,
        args: &[String],
        plan: &Value,
    ) -> Result<(&'static str, Option<String>), Fault> {
        let masscan = self.masscan()?;
        let mut again = args.to_vec();
        again.push("--echo-cidr".into());
        let said = self.heard(self.ask(&again, &job.dir, ASK_BYTES, ASK_SECONDS).await?)?;
        if plan["transmits"] == true {
            self.policy.admit(&said.text().lines().map(str::to_owned).collect::<Vec<_>>())?;
        }
        job.change("running", json!({"started": now_ms()}))?;
        let mut run = Running::start(&masscan.path, args, &job.work())?;
        let piped = "Running::start pipes both";
        let mut out = BufReader::new(run.child.stdout.take().expect(piped)).lines();
        let mut err = BufReader::new(run.child.stderr.take().expect(piped));
        let seconds = job.input.get("deadline-seconds").and_then(Value::as_u64).unwrap_or(u64::MAX);
        let deadline = Instant::now() + Duration::from_secs(seconds.min(self.policy.max_duration));
        let (mut written, mut kept, mut end) = (0u64, 0u64, None::<(&'static str, String)>);
        let (mut kill_at, mut heard, mut tail) = (None, String::new(), Vec::new());
        let (mut out_open, mut err_open, mut chunk) = (true, true, [0u8; 4096]);
        while out_open || err_open {
            let stop = tokio::select! {
                line = out.next_line(), if out_open => {
                    match line? {
                        Some(line) => {
                            written += line.len() as u64;
                            match masscan::record(&line) {
                                Some(record) => job.record(record)?,
                                None if line.trim().is_empty() => {}
                                None => job.log(&line),
                            }
                        }
                        None => out_open = false,
                    }
                    None
                }
                n = err.read(&mut chunk), if err_open => {
                    let n = n?;
                    err_open = n > 0;
                    tail.extend_from_slice(&chunk[..n]);
                    while let Some(i) = tail.iter().position(|b| matches!(b, b'\n' | b'\r')) {
                        let line: Vec<u8> = tail.drain(..=i).collect();
                        let line = String::from_utf8_lossy(&line).trim().to_owned();
                        match masscan::progress(&line) {
                            Some(progress) => job.progress(progress),
                            None if line.is_empty() => {}
                            None => {
                                job.log(&line);
                                heard.push_str(&line);
                                heard.push('\n');
                            }
                        }
                    }
                    kept = job.size();
                    None
                }
                () = job.cancel.notified(), if end.is_none() => Some(self.told_to_end()),
                () = sleep_until(deadline), if end.is_none() => Some(("interrupted", "the deadline passed".to_owned())),
                () = sleep_until(kill_at.unwrap_or(deadline)), if kill_at.is_some() => {
                    run.signal(Signal::SIGKILL);
                    kill_at = None;
                    None
                }
            };
            let full =
                || ("interrupted", format!("more than {} bytes of output", self.policy.max_output));
            let stop = stop
                .or_else(|| (end.is_none() && written + kept > self.policy.max_output).then(full));
            if let Some(why) = stop {
                // The first interrupt stops the transmit thread and writes paused.conf.
                run.signal(Signal::SIGINT);
                sleep(Duration::from_millis(1100)).await;
                run.signal(Signal::SIGINT);
                kill_at = Some(Instant::now() + GRACE);
                end = Some(why);
            }
        }
        let status = run.child.wait().await?;
        if let Some((state, reason)) = end {
            return Ok((state, Some(reason)));
        }
        let wrong = masscan::complaints(&heard);
        if status.success() && wrong.is_empty() {
            return Ok(("succeeded", None));
        }
        if masscan::needs_privilege(&heard) {
            let message = "masscan may not open the adapter; give it the right to send raw packets (docs/surfaces/operate.md)";
            return Err(Fault::new(Code::PrerequisiteMissing, message));
        }
        let wrong = if wrong.is_empty() {
            format!("masscan ended with {status}")
        } else {
            wrong.join("; ")
        };
        Err(Fault::new(Code::Failed, wrong))
    }
}

/// The settings a caller cannot choose: where output goes, and that progress can be read.
fn managed(input: &Input) -> Result<String, Fault> {
    let mut out = String::from("output-flush = true\nndjson-status = true\nrotate-dir = .\n");
    let format = input.get("output-format").map_or("ndjson".into(), text);
    let streams = format == "ndjson";
    if streams && ["rotate", "rotate-size"].iter().any(|k| input.contains_key(*k)) {
        return Err(Fault::invalid(
            "rotation needs a file: choose an output-format other than ndjson",
        ));
    }
    if !input.contains_key("redis") {
        let name = if streams { "-".into() } else { format!("scan.{format}") };
        out.push_str(&format!("output-filename = {name}\noutput-format = {format}\n"));
    }
    Ok(out)
}

/// Sends a job's events on until it ends, then answers with its summary.
impl Engine {
    fn runtime(&self) -> Result<Arc<capture::Runtime>, Fault> {
        self.runtime.clone()
    }

    /// The operations of the packet runtime. What compiles a handler or reads a capture runs on
    /// a blocking thread, never on the threads that serve requests.
    async fn capture(self: &Arc<Self>, op: capture::Op, input: Input, sink: Sink) -> Answer {
        use capture::Op;
        let runtime = self.runtime()?;
        let number = |name: &str| input.get(name).and_then(Value::as_u64).unwrap_or(0);
        let session = || runtime.get(input["session"].as_str().unwrap_or_default());
        let policy = self.policy.clone();
        match op {
            Op::Plan => runtime.plan(&input),
            Op::Start => {
                let file = bytes_of(&input["data"])?;
                let (runtime, input) = (runtime.clone(), input.clone());
                blocking(Box::new(move || runtime.start(&input, file, &policy))).await
            }
            Op::List => Ok(json!({"captures": runtime.list()})),
            Op::Status => Ok(session()?.view()),
            Op::Stop => {
                let session = session()?;
                session.stop();
                session.wait(u64::MAX, Duration::from_secs(5)).await;
                Ok(session.view())
            }
            Op::Read => {
                let (session, cursor) = (session()?, number("cursor"));
                session.wait(cursor, Duration::from_millis(number("wait-ms"))).await;
                session.read_from(
                    cursor,
                    number("held"),
                    number("limit") as usize,
                    number("max-bytes") as usize,
                )
            }
            Op::Follow => {
                capture::follow(
                    &*session()?,
                    number("cursor"),
                    Duration::from_secs(number("seconds")),
                    sink,
                )
                .await
            }
            Op::Bind => {
                let (runtime, input) = (runtime.clone(), input.clone());
                blocking(Box::new(move || runtime.bind(&input, &policy))).await
            }
            Op::Extensions => Ok(runtime.extensions()),
            Op::Validate | Op::Install => {
                let data = input["package"].as_str().unwrap_or_default().to_owned();
                let (files, sent) = runtime.files(policy.handlers.as_deref(), &data)?;
                // Checking a sent package runs its code as installing it does: both are the
                // operator's to allow, and only a few run at once.
                if sent && !policy.allow_handlers {
                    return Err(Fault::new(
                        Code::ScopeDenied,
                        "the operator has not enabled sent handlers (--allow-handlers)",
                    ));
                }
                let _turn = self.trials.acquire().await;
                let runtime = runtime.clone();
                blocking(Box::new(move || {
                    let registry = extensions::Registry::new(vec![&*runtime as &dyn extensions::ExtensionKind]);
                    if op == Op::Install {
                        let active = registry.install(files, &policy)?;
                        return Ok(runtime.extension(&active.id));
                    }
                    let checked = registry.validate(files)?;
                    Ok(json!({"id": checked.package.manifest().id, "digest": checked.package.digest(),
                              "passed": checked.passed, "trial": checked.report}))
                }))
                .await
            }
            Op::Activate => runtime
                .activate_revision(input["id"].as_str().unwrap_or_default(), number("revision")),
            Op::Rollback => runtime.rollback(input["id"].as_str().unwrap_or_default()),
        }
    }
}

/// Runs work of the packet runtime on a blocking thread. A panic there is answered as an internal
/// fault of that one request; the server goes on.
async fn blocking(work: Box<dyn FnOnce() -> Answer + Send>) -> Answer {
    let done = tokio::task::spawn_blocking(work).await;
    done.map_err(|e| Fault::new(Code::Internal, e.to_string()))?
}

async fn follow(job: &Job, mut after: u64, sink: Sink) -> Answer {
    loop {
        job.wait(after).await;
        let (events, cursor, missed, finished) = job.events(after, FIRST_RECORDS);
        if let Some(sink) = &sink {
            if missed > 0 {
                let data = json!({"events": missed, "hint": "read the records with jobs.results"});
                let _ = sink.send(json!({"seq": after + missed, "time": now_ms(), "type": "missed", "data": data})).await;
            }
            for event in events {
                // A reader that left drops this future; until then a full channel holds us back.
                let _ = sink.send(event).await;
            }
        }
        after = cursor;
        if finished {
            return Ok(job.summary());
        }
    }
}

fn complaint(e: &jsonschema::ValidationError<'_>) -> String {
    let at = e.instance_path().to_string();
    format!("{}: {e}", if at.is_empty() { "input" } else { at.trim_start_matches('/') })
}

fn bytes_of(data: &Value) -> Result<Vec<u8>, Fault> {
    BASE64
        .decode(data.as_str().unwrap_or_default())
        .map_err(|e| Fault::invalid(format!("data: not base64: {e}")))
}

fn artifact(name: &str, size: u64, offset: u64, bytes: &[u8]) -> Value {
    let next = offset + bytes.len() as u64;
    let (encoding, content) = match std::str::from_utf8(bytes) {
        // masscan fills the head of its binary file with zeros; those are bytes, not text.
        Ok(text) if !text.contains('\0') => ("utf-8", text.to_owned()),
        _ => ("base64", BASE64.encode(bytes)),
    };
    json!({"name": name, "size": size, "encoding": encoding, "content": content, "next": (next < size).then_some(next)})
}

/// What a call says while it runs, and then its answer.
pub enum Told<T> {
    Event(Value),
    End(T),
}

/// The events of a call in order, then its answer. Dropping the stream drops the call.
pub fn told<T: Send + 'static>(
    call: impl Future<Output = T> + Send + 'static,
    events: Receiver<Value>,
) -> impl Stream<Item = Told<T>> + Send + 'static {
    let state = (Some(Box::pin(call)), events, None);
    unfold(state, |(mut call, mut events, mut end)| async move {
        while let Some(running) = &mut call {
            tokio::select! {
                biased;
                Some(event) = events.recv() => {
                    return Some((Told::Event(event), (call, events, end)));
                }
                answer = running => (call, end) = (None, Some(answer)),
            }
        }
        // It may have sent its last events and ended in the same breath.
        match events.try_recv() {
            Ok(event) => Some((Told::Event(event), (None, events, end))),
            Err(_) => Some((Told::End(end.take()?), (None, events, None))),
        }
    })
}

/// Every operation with the name it has on each surface.
pub fn describe_operations(contract: &Contract) -> Vec<Value> {
    let describe = |op: &Operation| {
        json!({
            "id": op.id, "title": op.title, "summary": op.summary, "effect": op.effect, "mode": op.mode,
            "http": format!("{} {}", op.method, op.path), "mcp": op.tool(), "webmcp": op.tool(),
            "graphql": op.graphql(), "cli": format!("masscand {}", op.command()), "resource": op.resource(),
            "options": contract.accepted(op).count(),
        })
    };
    contract.operations.iter().map(describe).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_panic_on_a_blocking_thread_is_an_internal_fault_of_its_request() {
        let fault = blocking(Box::new(|| panic!("a bug of the runtime"))).await.unwrap_err();
        assert_eq!(fault.code, Code::Internal);
        assert!(fault.message.contains("a bug of the runtime"), "{}", fault.message);
        assert_eq!(blocking(Box::new(|| Ok(json!("done")))).await.unwrap(), json!("done"));
    }
}
