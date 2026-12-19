//! Passive capture sessions (adr-0012). A session reads one source on a thread of its own and runs
//! the pipeline of `packet` there; each rule's records go through a bounded queue to a second
//! thread, which runs the rule's handler in the sandbox of `extend` and keeps what it says in the
//! session's journal. Readers follow the journal by cursor and never hold the capture back.
//!
//! Nothing here sends a packet, resolves a name or opens a file a caller names. A live source is
//! one the operator declared, read by the capture helper; a replay is a file the caller uploads.

use crate::bpf::{self, lang::Link, machine};
use crate::extensions::{self, Active, Admission, Checked, ExtensionKind, Registry};
use crate::fault::{Code, Fault};
use extend::{Compiled, Instance, Observation, Package, Sandbox, Slot, Stamp};
use packet::batch::{self, Record};
use packet::journal::Journal;
use packet::pipeline::{Counters, Matcher, Pipeline, Rule, Settings};
use packet::plan::Kind;
use packet::pool::Pool;
use packet::proved;
use packet::source::{Fill, Loss, Recorded, Source};
use serde_json::{Map, Value, json};
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, SyncSender, TrySendError, sync_channel};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread::JoinHandle;
use std::time::Duration;
use tokio::sync::watch;

/// An operation `Engine::capture` answers. Its id and the answer are one exhaustive match each,
/// so no id is listed here that nothing answers, nor answered that is not listed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Op {
    Plan,
    Start,
    List,
    Status,
    Stop,
    Read,
    Follow,
    Bind,
    Extensions,
    Validate,
    Install,
    Activate,
    Rollback,
}

impl Op {
    pub const ALL: [Op; 13] = [
        Op::Plan,
        Op::Start,
        Op::List,
        Op::Status,
        Op::Stop,
        Op::Read,
        Op::Follow,
        Op::Bind,
        Op::Extensions,
        Op::Validate,
        Op::Install,
        Op::Activate,
        Op::Rollback,
    ];

    pub fn id(self) -> &'static str {
        match self {
            Op::Plan => "capture.plan",
            Op::Start => "capture.start",
            Op::List => "capture.list",
            Op::Status => "capture.status",
            Op::Stop => "capture.stop",
            Op::Read => "stream.read",
            Op::Follow => "stream.follow",
            Op::Bind => "bindings.upsert",
            Op::Extensions => "extensions.list",
            Op::Validate => "extensions.validate",
            Op::Install => "extensions.install",
            Op::Activate => "extensions.activate",
            Op::Rollback => "extensions.rollback",
        }
    }

    /// The operation of the packet runtime an id names, if it names one.
    pub fn of(id: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|op| op.id() == id)
    }
}

/// Sessions one server keeps, running or ended.
pub const SESSIONS: usize = 16;
/// Batches of records that wait for the handlers of one session.
pub const QUEUE: usize = 64;
/// Buffers a source fills while others are read, and what one holds.
pub const BUFFERS: usize = 8;
pub const BUFFER_BYTES: usize = 1 << 20;
pub const BUFFER_FRAMES: usize = 1024;
/// What a session's journal keeps by default, and at most.
pub const JOURNAL_EVENTS: u64 = 100_000;
pub const JOURNAL_BYTES: u64 = 64 << 20;
pub const EVENT_BYTES: usize = 64 << 10;
/// Everything one session may hold at once: journal, queue, buffers, reassembly. A session whose
/// parts would not fit is refused before it starts (`proved::budget`).
pub const RETAINED: u64 = 1 << 30;
/// Flows and reassembly of one session.
pub const FLOWS: usize = 65_536;
pub const REASSEMBLY: u64 = 64 << 20;
pub const IDLE_NANOS: u64 = 120_000_000_000;
/// A tick of the sandbox's clock; a handler call may take `TICKS` of them.
pub const TICK: Duration = Duration::from_millis(10);
pub const TICKS: u64 = 100;

/// A sandbox's refusal in words.
fn said(fault: &extend::Fault) -> String {
    serde_json::to_string(fault).unwrap_or_default()
}

/// What the runtime gives a handler that takes this input.
fn kind(input: extend::manifest::Input) -> Kind {
    use extend::manifest::Input;
    match input {
        Input::Packet => Kind::Packet,
        Input::Flow => Kind::Flow,
        Input::Dns => Kind::Dns,
        Input::Http => Kind::Http,
    }
}

/// The right to see payload bytes, as `extend::rights` numbers it.
fn payload_right() -> u64 {
    extend::rights::bits(&["payload"]).unwrap_or(0)
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

/// A rule's handler at one generation: the package it came from and its instance. What names
/// the package is read without the instance's lock, which a running call holds.
struct Bound {
    id: String,
    revision: u64,
    digest: String,
    compiled: Arc<Compiled>,
    config: Option<Value>,
    instance: Mutex<Instance>,
}

/// One rule of a session: its filter and input are fixed, its handler can be replaced.
struct Bind {
    name: String,
    input: Kind,
    filter: Option<String>,
    /// Whether the pipeline gives this rule payload bytes; fixed when the capture starts.
    payload: bool,
    slot: Mutex<Slot<Bound>>,
    /// Records the queue had no room for, and records a handler failed on.
    dropped: AtomicU64,
    faults: AtomicU64,
    observations: AtomicU64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum State {
    Running,
    Ended(String),
}

pub struct Session {
    pub id: String,
    source: String,
    created: u64,
    state: Mutex<State>,
    journal: Mutex<Journal>,
    /// The next sequence number of the journal, for followers to wait on.
    next: watch::Sender<u64>,
    binds: Vec<Arc<Bind>>,
    counters: Mutex<Counters>,
    /// What the source last said it lost; `None` where it cannot know, never 0 in its place.
    loss: Mutex<Loss>,
    plan: Value,
    limits: Value,
    filter: Option<String>,
    stop: Arc<AtomicBool>,
    /// The operator stopped the session: what was read and not handled yet is abandoned.
    halt: AtomicBool,
    /// The link type of what the source reads; every handler of the session reads it.
    link: u16,
    /// Pieces of work that may wait for the handlers; no handler of the session allows fewer.
    queue: usize,
    /// Why the source ended, for the handler thread to say once it handled what was queued.
    ending: Mutex<Option<String>>,
    threads: Mutex<Vec<JoinHandle<()>>>,
}

/// What a source thread hands the handler thread: one rule's records of one batch.
struct Work {
    rule: usize,
    epoch: u64,
    records: Vec<Record>,
}

/// The server's half of the runtime: the sandbox and its clock, the installed packages and the
/// sessions.
pub struct Runtime {
    sandbox: Arc<Sandbox>,
    packages: Mutex<extend::Store>,
    sessions: Mutex<BTreeMap<String, Arc<Session>>>,
    _clock: JoinHandle<()>,
}

impl Runtime {
    /// A runtime over the store of installed handlers in `dir`.
    pub fn new(dir: &std::path::Path) -> Result<Self, Fault> {
        let sandbox = Arc::new(Sandbox::new());
        let ticking = Arc::downgrade(&sandbox);
        let clock = std::thread::Builder::new().name("sandbox clock".into()).spawn(move || {
            while let Some(sandbox) = ticking.upgrade() {
                sandbox.tick();
                drop(sandbox);
                std::thread::sleep(TICK);
            }
        })?;
        let store =
            extend::Store::open(dir).map_err(|e| Fault::new(Code::Failed, e.to_string()))?;
        Ok(Self {
            sandbox,
            packages: Mutex::new(store),
            sessions: Mutex::new(BTreeMap::new()),
            _clock: clock,
        })
    }

    /// The package a name stands for now: an id with its active revision, or `id@revision`.
    fn package(&self, name: &str) -> Result<(String, u64, Package), Fault> {
        let (id, revision) = match name.split_once('@') {
            Some((id, n)) => (id, n.parse::<u64>().ok()),
            None => (name, None),
        };
        let store = lock(&self.packages);
        let record = store
            .record(id)
            .ok_or_else(|| Fault::new(Code::NotFound, format!("no handler {id}")))?;
        let number = match revision {
            Some(n) => n,
            None => record.active().map(|r| r.number).ok_or_else(|| {
                Fault::new(Code::NotFound, format!("{id} has no active revision"))
            })?,
        };
        let package =
            store.load(id, number).map_err(|e| Fault::new(Code::NotFound, e.to_string()))?;
        Ok((id.to_owned(), number, package))
    }

    /// Prepares a handler away from any capture thread: compile, instantiate, configure, and its
    /// own fixtures. Answers each step it passed; a refusal names the step that failed.
    fn prepare(
        &self,
        name: &str,
        config: Option<&Value>,
    ) -> Result<(Bound, Vec<&'static str>), Fault> {
        let (id, revision, package) = self.package(name)?;
        let failed = |step: &str, e: String| {
            Fault::invalid(format!("{id}@{revision} failed to {step}")).with(vec![e])
        };
        let mut steps = vec!["validate"];
        let settings = package.manifest().settings(config).map_err(|e| failed("validate", e))?;
        let compiled =
            Arc::new(self.sandbox.compile(&package).map_err(|e| failed("compile", said(&e)))?);
        steps.push("compile");
        let mut instance =
            compiled.instantiate(TICKS).map_err(|e| failed("instantiate", said(&e)))?;
        steps.push("instantiate");
        instance.configure(Some(&settings)).map_err(|e| failed("configure", said(&e)))?;
        let report = extend::trial::trial(&compiled, &package, &batcher, TICKS);
        if !report.passed() {
            return Err(failed("warm", serde_json::to_string(&report).unwrap_or_default()));
        }
        steps.push("warm");
        let digest = package.digest().to_owned();
        let bound = Bound {
            id,
            revision,
            digest,
            compiled,
            config: Some(settings),
            instance: Mutex::new(instance),
        };
        Ok((bound, steps))
    }
}

/// Turns a fixture pcap into the batches a handler of this manifest gets: the same pipeline a
/// session runs, with one rule.
pub fn batcher(manifest: &extend::Manifest, pcap: &[u8]) -> Result<Vec<Vec<u8>>, String> {
    let input = kind(manifest.input);
    let prefilter = Some(manifest.prefilter.as_str()).filter(|p| !p.is_empty());
    let filter = prefilter.map(matcher).transpose().map_err(|f| f.message)?;
    let payload = if manifest.rights() & payload_right() != 0 { usize::MAX } else { 0 };
    let rule = Rule { name: manifest.id.clone(), input, filter, payload };
    let settings =
        Settings { source: 0, most_flows: FLOWS, idle: IDLE_NANOS, reassembly: REASSEMBLY };
    let mut pipeline = Pipeline::new(None, vec![rule], settings)?;
    let mut source = Recorded::open(std::io::Cursor::new(pcap.to_vec()), 65_535)?;
    let pool = Pool::new(2, BUFFER_BYTES, BUFFER_FRAMES);
    let (mut records, budget) = (Vec::new(), &manifest.budget);
    loop {
        let mut filling = pool.take().ok_or("no buffer")?;
        let end = source.fill(filling.buffer())?;
        records.extend(pipeline.batch(&filling.share(), source.loss()).remove(0));
        if let Fill::End(why) = end {
            if let Some(why) = why {
                return Err(why);
            }
            records.extend(pipeline.finish().remove(0));
            break;
        }
    }
    let (batches, _) =
        batch::encode(&records, 1, 0, budget.batch_records as usize, budget.batch_bytes as usize);
    Ok(batches)
}

/// Where the network header starts in a frame of each link type `packet` reads, but Ethernet.
const NETWORK: [(u16, usize); 7] =
    [(0, 4), (12, 0), (14, 0), (101, 0), (108, 4), (113, 16), (276, 20)];

/// Where the network header starts in a frame of `link`.
fn network(link: u16) -> Option<usize> {
    NETWORK.iter().find(|(number, _)| *number == link).map(|(_, at)| *at)
}

/// A filter as the runtime runs it. The expression is compiled by this server's own compiler,
/// which knows no host names, so nothing is resolved. On Ethernet it runs on the frame; on other
/// links from the network header on, compiled for `raw`; an expression that names Ethernet fields
/// does not compile for that and keeps nothing there.
pub fn matcher(expression: &str) -> Result<Matcher, Fault> {
    let ethernet = bpf::compile(expression, Link::Ethernet)?;
    let raw = bpf::compile(expression, Link::Raw).ok();
    Ok(Box::new(move |link: u16, data: &[u8], wire: u32| {
        if link == 1 {
            return machine::run(&ethernet, data, wire, |_| {}) != 0;
        }
        let (Some(raw), Some(at)) = (&raw, network(link)) else { return false };
        data.len() >= at
            && machine::run(raw, &data[at..], wire.saturating_sub(at as u32), |_| {}) != 0
    }))
}

/// Unix milliseconds.
fn now_ms() -> u64 {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
    now.map_or(0, |d| d.as_millis() as u64)
}

fn session_id() -> String {
    let mut bytes = [0u8; 6];
    getrandom::fill(&mut bytes).expect("the system gives random bytes");
    let tail: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    format!("c{}-{tail}", now_ms())
}

/// What a caller may ask of a session's limits, cut to what the server allows.
#[derive(Debug, Clone, Copy)]
struct Limits {
    events: u64,
    bytes: u64,
    event: usize,
}

impl Limits {
    fn of(input: &Map<String, Value>) -> Self {
        let get = |name: &str, most: u64| {
            input
                .get("retention")
                .and_then(|r| r.get(name))
                .and_then(Value::as_u64)
                .unwrap_or(most)
                .min(most)
        };
        Self {
            events: get("events", JOURNAL_EVENTS).max(1),
            bytes: get("bytes", JOURNAL_BYTES).max(EVENT_BYTES as u64),
            event: EVENT_BYTES,
        }
    }

    /// Every bound a session keeps, and what of the session's budget is left once they are set aside.
    fn json(&self, held: u64, queue: usize) -> Value {
        json!({"retention": {"events": self.events, "bytes": self.bytes}, "event-bytes": self.event,
            "queue-batches": queue, "buffers": BUFFERS, "buffer-bytes": BUFFER_BYTES, "flows": FLOWS,
            "reassembly-bytes": REASSEMBLY, "retained-bytes": RETAINED, "unreserved-bytes": RETAINED.saturating_sub(held)})
    }

    /// What a session sets aside, part by part: journal, queue, buffers, reassembly.
    fn parts(&self) -> [(u64, u64); 4] {
        // A queued piece of work is the records of one buffer: at most its bytes again, and the
        // fixed part of a record for each frame.
        let work = BUFFER_BYTES as u64 + (BUFFER_FRAMES * batch::RECORD) as u64;
        [
            (1, self.bytes),
            (QUEUE as u64, work),
            (BUFFERS as u64, BUFFER_BYTES as u64),
            (1, REASSEMBLY),
        ]
    }
}

impl Runtime {
    /// Starts a session over an uploaded capture: the operator's filter, then each rule's own
    /// filter and handler. The answer is everything a reader needs to follow it.
    pub fn start(
        self: &Arc<Self>,
        input: &Map<String, Value>,
        file: Vec<u8>,
        caller: &dyn Admission,
    ) -> Result<Value, Fault> {
        let limits = Limits::of(input);
        // What the session holds at most, part by part; it starts only if all of it fits.
        let held = caller.hold(&limits.parts())?;
        let filter = input.get("filter").and_then(Value::as_str).map(str::to_owned);
        let outer = filter.as_deref().map(matcher).transpose()?;
        let source = Recorded::open(std::io::Cursor::new(file), 65_535)
            .map_err(|e| Fault::invalid("the capture cannot be read").with(vec![e]))?;
        let link = source.link();
        let mut binds = Vec::new();
        let mut rules = Vec::new();
        let mut shown = Vec::new();
        // The session's queue is as long as its most patient handler allows, and no longer.
        let mut queue = QUEUE;
        for (i, rule) in asked(input).iter().enumerate() {
            let field = |name: &str| field(input, rule, i, name);
            let name = field("handler")
                .and_then(Value::as_str)
                .ok_or_else(|| Fault::invalid("a rule names its handler"))?;
            let (bound, _) = self.prepare(name, field("config"))?;
            let manifest = bound.compiled.manifest();
            reads(manifest, &bound.id, link)?;
            queue = queue.min(manifest.budget.queue_batches as usize);
            let input_kind = kind(manifest.input);
            let own = rule.get("filter").and_then(Value::as_str).map(str::to_owned);
            let rights = caller.grant(manifest.rights())?;
            let payload = if proved::effect(payload_right(), rights, caller.rights()).ok {
                usize::MAX
            } else {
                0
            };
            let rule_name = rule_name(rule, &bound.id, i);
            rules.push(Rule {
                name: rule_name.clone(),
                input: input_kind,
                filter: own.as_deref().map(matcher).transpose()?,
                payload,
            });
            shown.push(json!({"rule": rule_name, "handler": bound.id, "revision": bound.revision, "digest": bound.digest,
                              "input": input_kind.name(), "filter": own, "generation": 1, "payload": payload > 0}));
            let mut slot = Slot::new();
            // An empty slot has nothing to drain and nothing to conflict with.
            slot.activate(0, true, bound).expect("a new slot takes its first generation");
            binds.push(Arc::new(Bind {
                name: rule_name,
                input: input_kind,
                filter: own,
                payload: payload > 0,
                slot: Mutex::new(slot),
                dropped: AtomicU64::new(0),
                faults: AtomicU64::new(0),
                observations: AtomicU64::new(0),
            }));
        }
        let settings =
            Settings { source: 0, most_flows: FLOWS, idle: IDLE_NANOS, reassembly: REASSEMBLY };
        let pipeline = Pipeline::new(outer, rules, settings).map_err(Fault::invalid)?;
        let limits_shown = limits.json(held, queue);
        let (next, _) = watch::channel(1);
        let session = Arc::new(Session {
            id: session_id(),
            source: "replay".into(),
            created: now_ms(),
            state: Mutex::new(State::Running),
            journal: Mutex::new(Journal::new(limits.events, limits.bytes, limits.event)),
            next,
            binds,
            counters: Mutex::new(Counters::default()),
            loss: Mutex::new(Loss::default()),
            plan: pipeline.plan.json(),
            limits: limits_shown,
            filter,
            stop: Arc::new(AtomicBool::new(false)),
            halt: AtomicBool::new(false),
            link,
            queue,
            ending: Mutex::new(None),
            threads: Mutex::new(Vec::new()),
        });
        {
            let mut sessions = lock(&self.sessions);
            let ended: Vec<String> =
                sessions.iter().filter(|(_, s)| !s.running()).map(|(k, _)| k.clone()).collect();
            if sessions.len() >= SESSIONS {
                let Some(oldest) = ended.first() else {
                    return Err(Fault::new(
                        Code::Conflict,
                        format!("{SESSIONS} sessions run already; stop one first"),
                    ));
                };
                sessions.remove(oldest);
            }
            sessions.insert(session.id.clone(), session.clone());
        }
        session.say(json!({"kind": "masscan.session", "severity": "info", "fields": {"state": "running", "source": "replay"}}));
        let (send, receive) = sync_channel::<Work>(queue);
        let reading = session.clone();
        let reader = std::thread::Builder::new()
            .name(format!("read {}", session.id))
            .spawn(move || reading.read(Box::new(source), pipeline, send, true))?;
        let handling = session.clone();
        let handler = std::thread::Builder::new()
            .name(format!("handle {}", session.id))
            .spawn(move || handling.handle(receive))?;
        lock(&session.threads).extend([reader, handler]);
        Ok(
            json!({"session": session.id, "source": session.source, "filter": session.filter, "rules": shown,
                  "plan": session.plan, "limits": session.limits,
                  "stream": {"envelope": "masscan.event/v1", "cursor": 1, "read": "stream.read", "follow": "stream.follow", "stop": "capture.stop",
                             "retention": {"events": limits.events, "bytes": limits.bytes}, "event-bytes": limits.event}}),
        )
    }

    pub fn get(&self, id: &str) -> Result<Arc<Session>, Fault> {
        lock(&self.sessions)
            .get(id)
            .cloned()
            .ok_or_else(|| Fault::new(Code::NotFound, format!("no session {id}")))
    }

    pub fn list(&self) -> Vec<Value> {
        lock(&self.sessions).values().map(|s| s.view()).collect()
    }

    /// Replaces a rule's handler while the session runs. The new generation is prepared first;
    /// it becomes active only if `expected` is still the active one. A failure changes nothing.
    pub fn bind(&self, input: &Map<String, Value>, caller: &dyn Admission) -> Result<Value, Fault> {
        let session = self.get(input["session"].as_str().unwrap_or_default())?;
        let rule = input["rule"].as_str().unwrap_or_default();
        let bind = session
            .binds
            .iter()
            .find(|b| b.name == rule)
            .ok_or_else(|| Fault::new(Code::NotFound, format!("no rule {rule}")))?;
        let expected = input["expected-generation"].as_u64().unwrap_or(0);
        let handler = input["handler"].as_str().unwrap_or_default();
        // Asking again for what already runs (the same package, digest and settings) changes
        // nothing and says so, whatever generation it names: a retried request is safe. It still
        // needs the rights the handler asks for, as a new request would.
        let same = self.package(handler).ok().and_then(|(id, _, package)| {
            let settings = package.manifest().settings(input.get("config")).ok()?;
            let slot = lock(&bind.slot);
            let current = slot.get(slot.active())?;
            let runs = current.id == id
                && current.digest == package.digest()
                && current.config.as_ref() == Some(&settings);
            let shown = json!({"handler": current.id, "revision": current.revision, "digest": current.digest});
            runs.then_some((slot.active(), shown, current.compiled.manifest().rights()))
        });
        if let Some((generation, shown, rights)) = same {
            caller.grant(rights)?;
            return Ok(
                json!({"session": session.id, "rule": rule, "generation": generation, "previous": generation,
                             "steps": ["unchanged"], "retired": [], "bound": shown}),
            );
        }
        let prepared = self.prepare(handler, input.get("config"));
        let (bound, mut steps) = match prepared {
            Ok(done) => done,
            Err(fault) => {
                let active = lock(&bind.slot).active();
                session.say(json!({"kind": "masscan.reload", "severity": "warning", "fields": {
                    "rule": rule, "handler": handler, "outcome": "refused", "active": active, "why": fault.message}}));
                return Err(fault);
            }
        };
        let manifest = bound.compiled.manifest();
        if kind(manifest.input) != bind.input {
            return Err(Fault::invalid(format!(
                "{rule} takes {}, and {handler} another input",
                bind.input.name()
            )));
        }
        // The source and the queue were fixed when the capture started: a replacement reads that
        // link and lets that much work wait, or it is refused.
        reads(manifest, handler, session.link)?;
        if (manifest.budget.queue_batches as usize) < session.queue {
            return Err(Fault::invalid(format!(
                "{rule} queues {} batches, and {handler} lets at most {} wait; start a capture for it",
                session.queue, manifest.budget.queue_batches
            )));
        }
        // A replacement asks for its rights as a first handler does, and the payload bytes the
        // pipeline gives the rule were decided when it started: a handler is never given bytes it
        // did not ask for, nor denied bytes it was written for.
        let rights = caller.grant(manifest.rights())?;
        let payload = proved::effect(payload_right(), rights, caller.rights()).ok;
        if payload != bind.payload {
            let has = |p: bool| if p { "with" } else { "without" };
            return Err(Fault::invalid(format!(
                "{rule} runs {} payload bytes, and {handler} asks to run {} them; start a capture for it",
                has(bind.payload),
                has(payload)
            )));
        }
        let shown =
            json!({"handler": bound.id, "revision": bound.revision, "digest": bound.digest});
        let outcome = lock(&bind.slot).activate(expected, true, bound);
        let (generation, gone) = outcome.map_err(|refused| match refused {
            extend::Refused::Conflict { active } => {
                Fault::new(Code::Conflict, format!("generation {active} is active, not {expected}"))
            }
            extend::Refused::Busy => Fault::new(
                Code::Conflict,
                "as many generations drain as may; try again when they are done",
            ),
        })?;
        steps.extend(["publish"]);
        session.say(json!({"kind": "masscan.reload", "severity": "notice", "fields": {
            "rule": rule, "handler": shown["handler"], "outcome": "published", "generation": generation, "retired": gone}}));
        Ok(
            json!({"session": session.id, "rule": rule, "generation": generation, "previous": expected,
                  "steps": steps, "retired": gone, "bound": shown}),
        )
    }
}

impl Session {
    fn running(&self) -> bool {
        *lock(&self.state) == State::Running
    }

    /// Keeps an event in the journal and wakes those who wait for one.
    fn say(&self, mut event: Value) {
        let mut journal = lock(&self.journal);
        event["seq"] = json!(journal.next());
        event["time"] = json!(now_ms());
        let text = event.to_string();
        // One too long to keep is not dropped unseen: a short event in its place says what it was.
        // Only what a handler says can be that long, so it has a rule and a generation. The stand-in
        // is always kept: its kind and rule are ids of at most 64 bytes, and a session's journal
        // keeps any event of `EVENT_BYTES` (`Limits::of`).
        if journal.push(&text).is_none() {
            let stand_in = json!({"kind": "masscan.refused", "severity": "warning", "seq": event["seq"], "time": event["time"],
                "rule": event["rule"], "generation": event["generation"],
                "fields": {"kind": event["kind"], "bytes": text.len(), "most": self.limits["event-bytes"],
                           "why": "an event longer than the session keeps"}});
            journal.push(&stand_in.to_string());
        }
        self.next.send_replace(journal.next());
    }

    pub fn view(&self) -> Value {
        let stream = {
            let journal = lock(&self.journal);
            json!({"first": journal.first(), "next": journal.next(), "refused": journal.refused,
                   "bytes": journal.account().bytes, "events": journal.account().items})
        };
        let state = match &*lock(&self.state) {
            State::Running => json!({"state": "running", "reason": null}),
            State::Ended(why) => json!({"state": "ended", "reason": why}),
        };
        let rules: Vec<Value> = self.binds.iter().map(|b| {
            let slot = lock(&b.slot);
            let active = slot.get(slot.active());
            let handler = active.as_ref().map(|a| json!({"handler": a.id, "revision": a.revision, "digest": a.digest}));
            json!({"rule": b.name, "input": b.input.name(), "filter": b.filter, "generation": slot.active(),
                   "draining": slot.held().into_iter().filter(|g| *g != slot.active()).collect::<Vec<_>>(),
                   "pinned": slot.held().into_iter().filter_map(|g| slot.counts(g)).map(|(_, flows)| flows).sum::<u64>(),
                   "bound": handler, "dropped": b.dropped.load(Ordering::Relaxed), "faults": b.faults.load(Ordering::Relaxed),
                   "observations": b.observations.load(Ordering::Relaxed)})
        }).collect();
        let loss = *lock(&self.loss);
        let loss =
            json!({"received": loss.received, "kernel": loss.kernel, "interface": loss.interface});
        let mut view = json!({"session": self.id, "source": self.source, "created": self.created, "filter": self.filter,
            "rules": rules, "counters": *lock(&self.counters), "loss": loss, "plan": self.plan, "limits": self.limits,
            "stream": stream});
        view.as_object_mut()
            .expect("an object")
            .extend(state.as_object().cloned().unwrap_or_default());
        view
    }

    /// The source thread: fill a buffer, run the pipeline, hand each rule its records. A replay
    /// waits for room in the queue, so it loses nothing; a live source counts what found none.
    fn read(
        self: Arc<Self>,
        mut source: Box<dyn Source + Send>,
        mut pipeline: Pipeline,
        send: SyncSender<Work>,
        wait: bool,
    ) {
        let pool = Pool::new(BUFFERS, BUFFER_BYTES, BUFFER_FRAMES);
        let hand = |records: Vec<Vec<Record>>, epoch: u64| {
            for (rule, records) in records.into_iter().enumerate().filter(|(_, r)| !r.is_empty()) {
                let size = records.len() as u64;
                let work = Work { rule, epoch, records };
                let lost = if wait {
                    send.send(work).is_err()
                } else {
                    matches!(
                        send.try_send(work),
                        Err(TrySendError::Full(_) | TrySendError::Disconnected(_))
                    )
                };
                if lost {
                    self.binds[rule].dropped.fetch_add(size, Ordering::Relaxed);
                }
            }
        };
        let why = loop {
            if self.stop.load(Ordering::Relaxed) {
                break "stopped".to_owned();
            }
            // The pipeline reads a buffer and keeps no lease of it, so the one of the last turn is
            // back in the pool before this one is taken.
            let mut filling = pool.take().expect("a buffer is free at every turn");
            let end = match source.fill(filling.buffer()) {
                Ok(end) => end,
                Err(e) => break format!("the source failed: {e}"),
            };
            let loss = source.loss();
            let records = pipeline.batch(&filling.share(), loss);
            *lock(&self.counters) = pipeline.counters;
            *lock(&self.loss) = loss;
            hand(records, pipeline.counters.epoch);
            if let Fill::End(why) = end {
                hand(pipeline.finish(), pipeline.counters.epoch);
                *lock(&self.counters) = pipeline.counters;
                break why.map_or_else(
                    || "the capture ended".to_owned(),
                    |w| format!("the capture is damaged: {w}"),
                );
            }
        };
        // The handler thread says the end once it handled what was queued.
        *lock(&self.ending) = Some(why);
        self.stop.store(true, Ordering::Relaxed);
        drop(send);
    }

    /// The handler thread: each piece of work is admitted under the rule's generation when it is
    /// taken from the queue (the admission boundary), runs on that generation's instance, and
    /// what the handler said is kept only when the whole call succeeded.
    fn handle(self: Arc<Self>, receive: Receiver<Work>) {
        for work in receive {
            let bind = &self.binds[work.rule];
            if self.halt.load(Ordering::Relaxed) {
                bind.dropped.fetch_add(work.records.len() as u64, Ordering::Relaxed);
                continue;
            }
            // One handler batch at a time is admitted (the admission boundary), as many records as
            // the active generation takes in one call: a replacement waits for that batch, never
            // for the rest of a buffer.
            let mut rest = work.records.into_iter().peekable();
            while rest.peek().is_some() {
                // Records by the generation they were admitted under, in order.
                let mut groups: Vec<(Stamp, Vec<Record>)> = Vec::new();
                {
                    let mut slot = lock(&bind.slot);
                    // Only a handler that keeps state per flow pins a flow to its generation; the
                    // manifest allows that state only on flow input, which sees every flow end.
                    let (pinned, size) = slot.get(slot.active()).map_or((false, usize::MAX), |b| {
                        let m = b.compiled.manifest();
                        (m.state == extend::manifest::State::Flow, m.budget.batch_records as usize)
                    });
                    for record in rest.by_ref().take(size.max(1)) {
                        let stamp = slot.admit(pinned.then_some(record.flow));
                        match groups.last_mut() {
                            Some((s, records)) if s.generation == stamp.generation => {
                                slot.done(stamp);
                                records.push(record);
                            }
                            _ => groups.push((stamp, vec![record])),
                        }
                    }
                }
                for (stamp, records) in groups {
                    self.run(bind, stamp, &records, work.epoch);
                    let mut slot = lock(&bind.slot);
                    slot.done(stamp);
                    for record in records.iter().filter(|r| {
                        r.kind == batch::FLOW && r.body.starts_with(b"{\"event\":\"end\"")
                    }) {
                        slot.unpin(record.flow);
                    }
                }
            }
        }
        // A stop says so even when the source had ended: what was read was not all handled.
        let why = lock(&self.ending)
            .clone()
            .filter(|_| !self.halt.load(Ordering::Relaxed))
            .unwrap_or_else(|| "stopped".into());
        self.say(json!({"kind": "masscan.session", "severity": "info", "fields": {"state": "ended", "reason": why}}));
        *lock(&self.state) = State::Ended(why);
        // Wakes every waiter, so that a stop answers as soon as the session ended, not at its bound.
        self.next.send_modify(|_| {});
    }

    fn run(&self, bind: &Bind, stamp: Stamp, records: &[Record], epoch: u64) {
        let Some(bound) = lock(&bind.slot).get(stamp.generation) else { return };
        let mut instance = lock(&bound.instance);
        let budget = bound.compiled.manifest().budget;
        let (batches, too_big) = batch::encode(
            records,
            stamp.generation,
            epoch,
            budget.batch_records as usize,
            budget.batch_bytes as usize,
        );
        bind.dropped.fetch_add(too_big as u64, Ordering::Relaxed);
        for batch in batches {
            if self.halt.load(Ordering::Relaxed) {
                let count = u32::from_le_bytes(batch[4..8].try_into().expect("a batch header"));
                bind.dropped.fetch_add(u64::from(count), Ordering::Relaxed);
                continue;
            }
            let numbers = numbers(&batch);
            match instance.handle(&batch) {
                Ok(said) => {
                    bind.observations.fetch_add(said.len() as u64, Ordering::Relaxed);
                    for observation in said {
                        self.say(envelope(bind, stamp.generation, epoch, &numbers, observation));
                    }
                }
                Err(fault) => {
                    bind.faults.fetch_add(1, Ordering::Relaxed);
                    self.say(json!({"kind": "masscan.fault", "severity": "warning", "rule": bind.name, "generation": stamp.generation,
                                    "fields": {"fault": json!(fault), "state": "reset"}}));
                    // What the instance held is gone with the trap; the same generation goes on fresh.
                    let config = bound.config.clone();
                    if let Ok(mut fresh) = bound.compiled.instantiate(TICKS)
                        && fresh.configure(config.as_ref()).is_ok()
                    {
                        *instance = fresh;
                    }
                }
            }
        }
    }

    /// Stops the source and abandons what was read and not handled yet, each record of it counted
    /// as dropped, so that a slow handler cannot hold a stop up. Detaching a reader never does this.
    pub fn stop(&self) {
        self.halt.store(true, Ordering::Relaxed);
        self.stop.store(true, Ordering::Relaxed);
    }

    /// Events from `cursor` on, bounded by count and bytes.
    /// The events from `cursor` on. A reader that resumes behind what it already holds says so
    /// with `held` (its cursor of before), and each event it has had comes marked `duplicate`,
    /// decided by `proved::seen`.
    pub fn read_from(
        &self,
        cursor: u64,
        held: u64,
        events: usize,
        bytes: usize,
    ) -> Result<Value, Fault> {
        let journal = lock(&self.journal);
        let read = journal
            .read(cursor, events, bytes)
            .ok_or_else(|| Fault::invalid(format!("cursor {cursor} is past the stream's end")))?;
        let events: Vec<Value> = read
            .events
            .iter()
            .map(|e| {
                let mut event: Value = serde_json::from_str(&e.text).unwrap_or(Value::Null);
                if proved::seen(e.sequence, held).duplicate {
                    event["duplicate"] = json!(true);
                }
                event
            })
            .collect();
        Ok(
            json!({"session": self.id, "events": events, "cursor": read.cursor, "gap": read.gap, "more": read.more,
                  "running": self.running()}),
        )
    }

    /// Waits until the journal has an event at `cursor` or the session ended, at most `wait`.
    pub async fn wait(&self, cursor: u64, wait: Duration) {
        let mut next = self.next.subscribe();
        let _ = tokio::time::timeout(wait, async {
            while *next.borrow_and_update() <= cursor && self.running() {
                // Only a dropped sender fails this, and the session waited on holds it.
                next.changed().await.expect("the session holds the sender it is waited on by");
            }
        })
        .await;
    }
}

/// What a reader of the stream gets for one observation: which rule and generation said it, and
/// the capture's loss epoch when it was said. The fields are the handler's, untrusted.
fn envelope(bind: &Bind, generation: u64, epoch: u64, numbers: &[u64], o: Observation) -> Value {
    // `record` counts within the batch the handler was given, which depends on how the capture was
    // cut into batches; `packet` is the capture's own number of that record, which does not.
    let packet = o.record.and_then(|r| numbers.get(r as usize).copied());
    json!({"kind": o.kind, "severity": o.severity, "rule": bind.name, "generation": generation, "epoch": epoch,
           "record": o.record, "packet": packet, "fields": o.fields, "untrusted": true})
}

/// The capture's number of each record of an encoded batch, in order.
fn numbers(batch: &[u8]) -> Vec<u64> {
    let word = |at: usize, size: usize| {
        batch
            .get(at..at + size)
            .map_or(0, |b| b.iter().rev().fold(0u64, |n, x| n << 8 | u64::from(*x)))
    };
    let (mut out, mut at) = (Vec::new(), 24);
    for _ in 0..word(4, 4) {
        out.push(word(at + 8, 8));
        at += word(at, 4) as usize;
    }
    out
}

/// Packet handlers are the runtime's own extension kind.
impl ExtensionKind for Runtime {
    fn kind(&self) -> &'static str {
        "packet-handler"
    }

    fn example(&self) -> &'static str {
        "dns-observer"
    }

    fn validate(&self, files: BTreeMap<String, Vec<u8>>) -> Result<Checked, Fault> {
        let package = Package::from_files(files).map_err(extensions::refused)?;
        let entry = package.manifest().entry.clone();
        let compiled = self
            .sandbox
            .compile(&package)
            .map_err(|e| Fault::invalid(format!("{entry}: {}", e.detail)).with(vec![said(&e)]))?;
        let report = extend::trial::trial(&compiled, &package, &batcher, TICKS);
        let passed = report.passed();
        let report = serde_json::to_value(&report).unwrap_or_default();
        Ok(Checked { kind: "packet-handler", package, report, passed })
    }

    fn rights(&self, checked: &Checked) -> u64 {
        checked.package.manifest().rights()
    }

    fn activate(&self, checked: Checked, _caller: &dyn Admission) -> Result<Active, Fault> {
        let id = checked.package.manifest().id.clone();
        let in_use = self.in_use(&id);
        let mut store = lock(&self.packages);
        let revision =
            store.add(&checked.package, &|n| in_use.contains(&n)).map_err(extensions::refused)?;
        store.activate(&id, revision).map_err(extensions::refused)?;
        Ok(Active { id, revision })
    }
}

impl Runtime {
    /// The revisions of `id` some rule of a session still holds, active or draining.
    fn in_use(&self, id: &str) -> Vec<u64> {
        let sessions = lock(&self.sessions);
        let binds = sessions.values().flat_map(|s| s.binds.iter());
        let mut held = Vec::new();
        for bind in binds {
            let slot = lock(&bind.slot);
            for generation in slot.held() {
                if let Some(bound) = slot.get(generation)
                    && bound.id == id
                {
                    held.push(bound.revision);
                }
            }
        }
        held
    }

    /// Installs every package of the operator's folder, each in a folder of its own, in name order.
    /// The first one that is broken stops it, and the refusal names its file and line.
    pub fn load(
        &self,
        folder: &std::path::Path,
        caller: &dyn Admission,
    ) -> Result<Vec<Active>, Fault> {
        let mut dirs: Vec<_> = std::fs::read_dir(folder)
            .map_err(|e| Fault::invalid(format!("--handlers {}: {e}", folder.display())))?
            .filter_map(Result::ok)
            .map(|e| e.path())
            .filter(|p| p.is_dir())
            .collect();
        dirs.sort();
        let registry = Registry::new(vec![self]);
        let mut active = Vec::new();
        for dir in dirs {
            let named = |fault: Fault| {
                let message = format!("{}/{}", dir.display(), fault.message);
                Fault { message, ..fault }
            };
            let package = Package::from_dir(&dir).map_err(extensions::refused).map_err(named)?;
            active.push(registry.install(package.files().clone(), caller).map_err(named)?);
        }
        Ok(active)
    }

    /// The files of a package: one of the operator's folder by its id, or a package a caller sent,
    /// as base64 of what `extend::package::pack` writes.
    pub fn files(
        &self,
        folder: Option<&std::path::Path>,
        data: &str,
    ) -> Result<(BTreeMap<String, Vec<u8>>, bool), Fault> {
        if extend::manifest::is_id(data) {
            let folder = folder.ok_or_else(|| {
                Fault::new(Code::NotFound, "the server was started without --handlers")
            })?;
            let package = Package::from_dir(&folder.join(data)).map_err(extensions::refused)?;
            return Ok((package.files().clone(), false));
        }
        use base64::Engine as _;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(data)
            .map_err(|e| Fault::invalid(format!("package: {e}")))?;
        let files =
            extend::package::unpack(&bytes).map_err(|e| Fault::invalid(format!("package: {e}")))?;
        Ok((files, true))
    }

    /// One id with its revisions and activations; null for an id the store does not keep.
    pub fn extension(&self, id: &str) -> Value {
        let store = lock(&self.packages);
        store.record(id).map_or(Value::Null, |record| describe(&store, record))
    }

    pub fn extensions(&self) -> Value {
        let store = lock(&self.packages);
        let list: Vec<Value> =
            store.ids().filter_map(|id| store.record(id)).map(|r| describe(&store, r)).collect();
        let refused: Vec<String> = store.refused().iter().map(ToString::to_string).collect();
        json!({"extensions": list, "refused": refused})
    }

    /// Makes a kept revision the active one.
    pub fn activate_revision(&self, id: &str, revision: u64) -> Result<Value, Fault> {
        lock(&self.packages)
            .activate(id, revision)
            .map_err(|e| Fault::new(Code::NotFound, e.to_string()))?;
        Ok(self.extension(id))
    }

    /// Activates the revision that was active before the current one, as a new activation.
    pub fn rollback(&self, id: &str) -> Result<Value, Fault> {
        let before = {
            let store = lock(&self.packages);
            let record = store
                .record(id)
                .ok_or_else(|| Fault::new(Code::NotFound, format!("no handler {id}")))?;
            let now = record.active().map(|r| r.number);
            record
                .activations
                .iter()
                .rev()
                .copied()
                .find(|n| Some(*n) != now && record.revision(*n).is_some())
        };
        let before = before.ok_or_else(|| {
            Fault::new(Code::Conflict, format!("{id} has no earlier revision to go back to"))
        })?;
        self.activate_revision(id, before)
    }

    /// What a capture would run, resolved but not started: no handler is compiled.
    pub fn plan(&self, input: &Map<String, Value>) -> Result<Value, Fault> {
        let limits = Limits::of(input);
        let filter = input.get("filter").and_then(Value::as_str).map(str::to_owned);
        let outer = filter.as_deref().map(matcher).transpose()?;
        let mut rules = Vec::new();
        let mut shown = Vec::new();
        let mut queue = QUEUE;
        for (i, rule) in asked(input).iter().enumerate() {
            let field = |name: &str| field(input, rule, i, name);
            let name = field("handler")
                .and_then(Value::as_str)
                .ok_or_else(|| Fault::invalid("a rule names its handler"))?;
            let (id, revision, package) = self.package(name)?;
            let manifest = package.manifest();
            manifest.settings(field("config")).map_err(Fault::invalid)?;
            queue = queue.min(manifest.budget.queue_batches as usize);
            let own = rule.get("filter").and_then(Value::as_str).map(str::to_owned);
            let rule_name = rule_name(rule, &id, i);
            let input_kind = kind(manifest.input);
            rules.push(Rule {
                name: rule_name.clone(),
                input: input_kind,
                filter: own.as_deref().map(matcher).transpose()?,
                payload: 0,
            });
            shown.push(json!({"rule": rule_name, "handler": id, "revision": revision, "digest": package.digest(),
                              "input": input_kind.name(), "filter": own, "rights": extend::rights::names(manifest.rights()),
                              "budget": manifest.budget}));
        }
        let settings =
            Settings { source: 0, most_flows: FLOWS, idle: IDLE_NANOS, reassembly: REASSEMBLY };
        let pipeline = Pipeline::new(outer, rules, settings).map_err(Fault::invalid)?;
        Ok(
            json!({"filter": filter, "rules": shown, "plan": pipeline.plan.json(), "limits": limits.json(0, queue)}),
        )
    }
}

/// An id of the store with its revisions, each with its manifest, and its activations.
fn describe(store: &extend::store::Store, record: &extend::store::Record) -> Value {
    let id = &record.id;
    let revisions: Vec<Value> = record.revisions.iter().map(|r| {
        let manifest = store.load(id, r.number).ok().map(|p| serde_json::to_value(p.manifest()).unwrap_or_default());
        json!({"number": r.number, "digest": r.digest, "version": r.version, "manifest": manifest})
    }).collect();
    json!({"id": id, "active": record.active().map(|r| r.number), "revisions": revisions,
           "activations": record.activations})
}

/// The rules a capture asks for: its list, or one made of the top-level handler and config. The
/// contract bounds the list (CaptureRules), and the pipeline refuses more rules than it runs.
fn asked(input: &Map<String, Value>) -> Vec<Value> {
    match input.get("rules").and_then(Value::as_array) {
        Some(rules) => rules.clone(),
        None => vec![Value::Null],
    }
}

/// A rule's field, or for the one rule made of the top level, the input's.
fn field<'a>(
    input: &'a Map<String, Value>,
    rule: &'a Value,
    i: usize,
    name: &str,
) -> Option<&'a Value> {
    rule.get(name).or_else(|| (i == 0 && rule.is_null()).then(|| input.get(name)).flatten())
}

/// Refuses a handler that does not read the link type of the capture.
fn reads(manifest: &extend::manifest::Manifest, handler: &str, link: u16) -> Result<(), Fault> {
    // A manifest names a link type as packet::decode::LINKS does; several numbers share a name.
    let names: Vec<String> =
        manifest.links.iter().map(|l| format!("{l:?}").to_lowercase()).collect();
    let name = packet::decode::LINKS.iter().find(|(number, _)| *number == link).map(|(_, n)| *n);
    if name.is_some_and(|name| names.iter().any(|n| n == name)) {
        return Ok(());
    }
    Err(Fault::invalid(format!(
        "{handler} reads {}, and the capture's link type is {link}",
        names.join(", ")
    )))
}

fn rule_name(rule: &Value, handler: &str, i: usize) -> String {
    rule.get("name")
        .and_then(Value::as_str)
        .map_or_else(|| format!("{handler}-{}", i + 1), str::to_owned)
}

/// Streams a session's events from `cursor` to `sink` for at most `window`, then answers where it
/// stopped. The session goes on when the window ends or the reader leaves; only `stop` ends it.
pub async fn follow(
    session: &Session,
    mut cursor: u64,
    window: Duration,
    sink: crate::engine::Sink,
) -> Result<Value, Fault> {
    let until = tokio::time::Instant::now() + window;
    let (mut streamed, mut gap) = (0u64, 0u64);
    cursor = cursor.max(1);
    loop {
        let left = until.saturating_duration_since(tokio::time::Instant::now());
        session.wait(cursor, left).await;
        let page = session.read_from(cursor, 0, 256, 1 << 20)?;
        gap += page["gap"].as_u64().unwrap_or(0);
        let events = page["events"].as_array().cloned().unwrap_or_default();
        if let Some(sink) = &sink {
            if page["gap"].as_u64().unwrap_or(0) > 0 {
                let _ = sink
                    .send(json!({"kind": "masscan.gap", "severity": "warning",
                    "fields": {"events": page["gap"], "from": cursor}}))
                    .await;
            }
            for event in &events {
                // A reader that left drops this future; the session does not notice.
                let _ = sink.send(event.clone()).await;
            }
        }
        streamed += events.len() as u64;
        cursor = page["cursor"].as_u64().unwrap_or(cursor);
        let ended =
            !page["running"].as_bool().unwrap_or(false) && !page["more"].as_bool().unwrap_or(false);
        if ended || left.is_zero() {
            return Ok(
                json!({"session": session.id, "cursor": cursor, "events": streamed, "gap": gap,
                             "running": session.running()}),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    //! The paths of a session that only a live source or a broken handler takes. A live source is
    //! a recording here, which nothing sniffs, told to fail where the test needs it to.
    use super::*;
    use packet::pool::Buffer;

    fn mixed() -> Vec<u8> {
        let handlers = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../handlers");
        std::fs::read(handlers.join("packet-meta/mixed.pcap")).expect("the fixture")
    }

    /// A live source as the capture helper is one: it gives what it read, then fails if told to.
    struct Live {
        recorded: Recorded,
        failure: Option<String>,
    }

    impl Source for Live {
        fn link(&self) -> u16 {
            self.recorded.link()
        }

        fn fill(&mut self, into: &mut Buffer) -> Result<Fill, String> {
            let fill = self.recorded.fill(into)?;
            match (fill, &self.failure) {
                (Fill::End(_), Some(failure)) => Err(failure.clone()),
                (fill, _) => Ok(fill),
            }
        }

        fn loss(&self) -> Loss {
            self.recorded.loss()
        }
    }

    fn live(failure: Option<&str>) -> Box<dyn Source + Send> {
        let recorded = Recorded::open(std::io::Cursor::new(mixed()), 65_535).expect("a pcap");
        Box::new(Live { recorded, failure: failure.map(str::to_owned) })
    }

    /// One rule that takes every packet.
    fn pipeline() -> Pipeline {
        let rule = Rule { name: "all".into(), input: Kind::Packet, filter: None, payload: 0 };
        let settings =
            Settings { source: 0, most_flows: FLOWS, idle: IDLE_NANOS, reassembly: REASSEMBLY };
        Pipeline::new(None, vec![rule], settings).expect("one rule")
    }

    /// The records of `mixed.pcap` for that rule.
    fn records() -> Vec<Record> {
        let mut source = live(None);
        assert_eq!(source.link(), 1, "mixed.pcap is Ethernet");
        let (mut pipeline, pool) = (pipeline(), Pool::new(1, BUFFER_BYTES, BUFFER_FRAMES));
        let mut filling = pool.take().expect("a buffer");
        source.fill(filling.buffer()).expect("the fixture is read");
        let mut records = pipeline.batch(&filling.share(), source.loss()).remove(0);
        records.extend(pipeline.finish().remove(0));
        records
    }

    fn bind(slot: Slot<Bound>) -> Arc<Bind> {
        Arc::new(Bind {
            name: "all".into(),
            input: Kind::Packet,
            filter: None,
            payload: false,
            slot: Mutex::new(slot),
            dropped: AtomicU64::new(0),
            faults: AtomicU64::new(0),
            observations: AtomicU64::new(0),
        })
    }

    fn session(binds: Vec<Arc<Bind>>) -> Arc<Session> {
        Arc::new(Session {
            id: "c0-test".into(),
            source: "live".into(),
            created: 0,
            state: Mutex::new(State::Running),
            journal: Mutex::new(Journal::new(JOURNAL_EVENTS, JOURNAL_BYTES, EVENT_BYTES)),
            next: watch::channel(1).0,
            binds,
            counters: Mutex::new(Counters::default()),
            loss: Mutex::new(Loss::default()),
            plan: Value::Null,
            limits: json!({"event-bytes": EVENT_BYTES}),
            filter: None,
            stop: Arc::new(AtomicBool::new(false)),
            halt: AtomicBool::new(false),
            link: 1,
            queue: 1,
            ending: Mutex::new(None),
            threads: Mutex::new(Vec::new()),
        })
    }

    #[test]
    fn a_live_source_never_waits_for_the_handlers_and_counts_what_found_no_room() {
        let session = session(vec![bind(Slot::new())]);
        // Nobody takes from the queue: a replay would wait here for ever.
        let (send, _held) = sync_channel::<Work>(0);
        session.clone().read(live(None), pipeline(), send, false);
        let records = lock(&session.counters).records;
        assert!(records > 0);
        assert_eq!(session.binds[0].dropped.load(Ordering::Relaxed), records);
        assert_eq!(lock(&session.ending).as_deref(), Some("the capture ended"));
        // Nor does it wait for handlers that are gone.
        let session = self::session(vec![bind(Slot::new())]);
        let (send, receive) = sync_channel::<Work>(QUEUE);
        drop(receive);
        session.clone().read(live(None), pipeline(), send, false);
        assert_eq!(session.binds[0].dropped.load(Ordering::Relaxed), records);
    }

    #[test]
    fn a_source_that_fails_ends_its_session_and_says_why() {
        let session = session(vec![bind(Slot::new())]);
        let (send, receive) = sync_channel::<Work>(QUEUE);
        session.clone().read(live(Some("the interface went down")), pipeline(), send, false);
        assert_eq!(
            lock(&session.ending).as_deref(),
            Some("the source failed: the interface went down")
        );
        assert!(session.stop.load(Ordering::Relaxed));
        assert_eq!(receive.iter().count(), 0, "what the failed fill read is not handed on");
    }

    /// A handler that traps on every batch, compiled and configured as `prepare` does.
    fn trapping(config: Value) -> Bound {
        let code = "fn handle(records) { throw \"always\"; }";
        let manifest = format!(
            "schema: masscan.extension/v1\nkind: packet-handler\nid: trap\nversion: 1.0.0\n\
             title: Traps\ndescription: A handler of the tests that always traps.\nruntime: rhai\n\
             abi: 1\nentry: handler.rhai\nsha256: {}\ninput: packet\nlinks: [ethernet]\n\
             prefilter: \"\"\nstate: none\nrights: []\nconfig:\n  type: object\n  \
             additionalProperties: false\noutput:\n  type: object\nbudget:\n  fuel: 2000000000\n  \
             memory-pages: 256\n  batch-records: 1\n  batch-bytes: 1048576\n  \
             output-bytes: 262144\n  queue-batches: 16\nfixtures:\n  - pcap: none.pcap\n    \
             expect: none.json\nbench: none.pcap\nproofs: [generation]\n",
            extend::sha256(code.as_bytes())
        );
        let files = BTreeMap::from([
            ("manifest.yaml".to_owned(), manifest.into_bytes()),
            ("handler.rhai".to_owned(), code.as_bytes().to_vec()),
            ("none.pcap".to_owned(), mixed()[..24].to_vec()),
            ("none.json".to_owned(), b"[]".to_vec()),
        ]);
        let package = Package::from_files(files).expect("a package");
        let compiled = Arc::new(Sandbox::new().compile(&package).expect("it compiles"));
        let mut instance = compiled.instantiate(TICKS).expect("an instance");
        instance.configure(None).expect("no settings are settings");
        Bound {
            id: "trap".into(),
            revision: 1,
            digest: package.digest().to_owned(),
            compiled,
            config: Some(config),
            instance: Mutex::new(instance),
        }
    }

    #[test]
    fn a_generation_that_cannot_start_fresh_after_a_trap_faults_on_every_batch() {
        // Settings its own schema refuses: no fresh instance takes them after the first trap.
        let mut slot = Slot::new();
        slot.activate(0, true, trapping(json!({"no-such-setting": 1}))).expect("a first one");
        let stamp = slot.admit(None);
        let bind = bind(slot);
        let session = session(vec![bind.clone()]);
        let records = records();
        assert!(records.len() > 1);
        session.run(&bind, stamp, &records, 0);
        // One record a batch: the trapped instance stays, and refuses each batch after the first.
        assert_eq!(bind.faults.load(Ordering::Relaxed), records.len() as u64);
        let journal = lock(&session.journal);
        let read = journal.read(1, usize::MAX, usize::MAX).expect("the journal");
        assert_eq!(read.events.len(), records.len());
        assert!(read.events.iter().all(|e| e.text.contains("\"masscan.fault\"")));
    }
}
