//! Jobs: what outlives a request. A job is a directory; its events are kept in memory, bounded.

use crate::contract::sha256;
use crate::fault::{Code, Fault};
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, VecDeque};
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::sync::{Notify, watch};

/// Events a job keeps; a reader further behind is told how many it missed.
pub const KEPT_EVENTS: usize = 10_000;
/// Records an answer carries at most in one piece.
pub const FIRST_RECORDS: usize = 10_000;

pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

/// UTC as `YYYYMMDDhhmmss`, from a count of seconds (Howard Hinnant's civil_from_days).
pub fn stamp(seconds: u64) -> String {
    let (days, rest) = (seconds / 86_400 + 719_468, seconds % 86_400);
    let (era, doe) = (days / 146_097, days % 146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let (day, month) = (doy - (153 * mp + 2) / 5 + 1, if mp < 10 { mp + 3 } else { mp - 9 });
    let year = yoe + era * 400 + u64::from(month <= 2);
    format!("{year:04}{month:02}{day:02}{:02}{:02}{:02}", rest / 3600, rest / 60 % 60, rest % 60)
}

pub fn random_hex(bytes: usize) -> String {
    let mut buf = vec![0; bytes];
    getrandom::fill(&mut buf).expect("the system gives random bytes");
    buf.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn private_dir(path: &Path) -> std::io::Result<()> {
    fs::DirBuilder::new().recursive(true).mode(0o700).create(path)
}

pub fn private_file(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut f =
        OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(path)?;
    f.write_all(bytes)
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

struct Inner {
    view: Value,
    events: VecDeque<Value>,
    seq: u64,
}

pub struct Job {
    pub id: String,
    pub dir: PathBuf,
    /// The input without its secrets.
    pub input: Map<String, Value>,
    /// A hash of what the caller asked for, before the operator's defaults filled in the rest.
    asked: String,
    inner: Mutex<Inner>,
    changed: watch::Sender<u64>,
    pub cancel: Notify,
}

pub fn finished_state(state: &str) -> bool {
    !matches!(state, "queued" | "running")
}

impl Job {
    fn new(dir: PathBuf, input: Map<String, Value>, asked: String, view: Value) -> Self {
        let id = view["id"].as_str().unwrap_or_default().to_owned();
        let seq = view["events"].as_u64().unwrap_or(0);
        let inner = Mutex::new(Inner { view, events: VecDeque::new(), seq });
        let (changed, cancel) = (watch::Sender::new(seq), Notify::new());
        Self { id, dir, input, asked, inner, changed, cancel }
    }

    /// Where masscan runs; every file in it is an artifact.
    pub fn work(&self) -> PathBuf {
        self.dir.join("work")
    }

    pub fn view(&self) -> Value {
        let mut view = lock(&self.inner).view.clone();
        view["artifacts"] = json!(self.artifacts());
        view
    }

    pub fn state(&self) -> String {
        lock(&self.inner).view["state"].as_str().unwrap_or_default().to_owned()
    }

    pub fn finished(&self) -> bool {
        finished_state(&self.state())
    }

    fn artifacts(&self) -> Vec<String> {
        let entries = fs::read_dir(self.work()).into_iter().flatten().flatten();
        let mut names: Vec<String> =
            entries.map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        names
    }

    /// Bytes masscan keeps in files.
    pub fn size(&self) -> u64 {
        let entries = fs::read_dir(self.work()).into_iter().flatten().flatten();
        entries.filter_map(|e| e.metadata().ok()).map(|m| m.len()).sum()
    }

    fn event(&self, inner: &mut Inner, kind: &str, data: Value) {
        inner.seq += 1;
        inner.view["events"] = json!(inner.seq);
        inner
            .events
            .push_back(json!({"seq": inner.seq, "time": now_ms(), "type": kind, "data": data}));
        if inner.events.len() > KEPT_EVENTS {
            inner.events.pop_front();
        }
        self.changed.send_replace(inner.seq);
    }

    pub fn log(&self, line: &str) {
        self.event(&mut lock(&self.inner), "log", json!({"line": line}));
    }

    pub fn progress(&self, progress: Value) {
        let mut inner = lock(&self.inner);
        if inner.view["progress"] != progress {
            inner.view["progress"] = progress.clone();
            self.event(&mut inner, "progress", progress);
        }
    }

    /// The records, one line of JSON each. They are read from here, never held in memory.
    fn records_file(&self) -> PathBuf {
        self.dir.join("records.ndjson")
    }

    pub fn record(&self, record: Value) -> std::io::Result<()> {
        let mut inner = lock(&self.inner);
        // One write per line, so that a reader never sees half of one.
        let line = format!("{record}\n");
        OpenOptions::new()
            .append(true)
            .create(true)
            .mode(0o600)
            .open(self.records_file())?
            .write_all(line.as_bytes())?;
        inner.view["records"] = json!(inner.view["records"].as_u64().unwrap_or(0) + 1);
        self.event(&mut inner, "record", record);
        Ok(())
    }

    /// Moves the job on and writes it down. A finished job never changes again.
    pub fn change(&self, state: &str, facts: Value) -> std::io::Result<()> {
        let mut inner = lock(&self.inner);
        if finished_state(inner.view["state"].as_str().unwrap_or_default()) {
            return Ok(());
        }
        inner.view["state"] = json!(state);
        for (k, v) in facts.as_object().into_iter().flatten() {
            inner.view[k] = v.clone();
        }
        let data = json!({"state": state, "reason": inner.view["reason"], "partial": inner.view["partial"]});
        self.event(&mut inner, "state", data);
        self.save(&inner.view)
    }

    fn save(&self, view: &Value) -> std::io::Result<()> {
        let part = self.dir.join("job.json.part");
        private_file(
            &part,
            json!({"job": view, "input": self.input, "asked": self.asked}).to_string().as_bytes(),
        )?;
        fs::rename(part, self.dir.join("job.json"))
    }

    /// A page of the records whose fields equal `want`, and how many there are in all.
    pub fn records(
        &self,
        offset: usize,
        limit: usize,
        want: &Map<String, Value>,
    ) -> (Vec<Value>, usize) {
        let file = File::open(self.records_file()).into_iter();
        let lines = file.flat_map(|f| BufReader::new(f).lines()).map_while(Result::ok);
        let (mut page, mut total) = (Vec::new(), 0);
        for line in lines {
            let inside = total >= offset && page.len() < limit;
            if inside || !want.is_empty() {
                let record: Value = serde_json::from_str(&line).unwrap_or_default();
                if want.iter().any(|(k, v)| record[k] != *v) {
                    continue;
                }
                if inside {
                    page.push(record);
                }
            }
            total += 1;
        }
        (page, total)
    }

    /// Events after a cursor, the next cursor, how many retention dropped, and whether more can come.
    pub fn events(&self, after: u64, limit: usize) -> (Vec<Value>, u64, u64, bool) {
        let inner = lock(&self.inner);
        let first = inner.seq - inner.events.len() as u64;
        let missed = first.saturating_sub(after);
        let skip = after.saturating_sub(first) as usize;
        let page: Vec<Value> = inner.events.iter().skip(skip).take(limit).cloned().collect();
        let cursor = page.last().and_then(|e| e["seq"].as_u64()).unwrap_or(after.max(first));
        let done =
            cursor >= inner.seq && finished_state(inner.view["state"].as_str().unwrap_or_default());
        (page, cursor, missed, done)
    }

    /// Returns once there is an event after `after`, or the job is finished.
    pub async fn wait(&self, after: u64) {
        let mut seen = self.changed.subscribe();
        while *seen.borrow_and_update() <= after && !self.finished() {
            // The sender lives as long as this job, which the caller holds.
            let _ = seen.changed().await;
        }
    }

    /// The job with its first records: what a caller that waited is answered.
    pub fn summary(&self) -> Value {
        let (records, total) = self.records(0, FIRST_RECORDS, &Map::new());
        json!({"job": self.view(), "records": records, "truncated": total > FIRST_RECORDS})
    }
}

/// Cancels its job unless the caller stayed to the end: a closed request stops its own scan.
pub struct Owned(pub Arc<Job>);

impl Drop for Owned {
    fn drop(&mut self) {
        self.0.cancel.notify_one();
    }
}

/// A directory that disappears with this value, unless a job keeps it.
pub struct Workspace {
    pub dir: PathBuf,
    kept: bool,
}

impl Drop for Workspace {
    fn drop(&mut self) {
        if !self.kept {
            let _ = fs::remove_dir_all(&self.dir);
        }
    }
}

type Key = (String, String, String);

/// The numbers of the directories beside the usual one, and the file that says masscand made one.
/// Whoever names a directory themselves may call it the same, and that one is left alone.
const NUMBERS: std::ops::RangeInclusive<usize> = 2..=32;
const MARK: &str = "made-beside-another";

pub struct Store {
    root: PathBuf,
    keep: usize,
    jobs: Mutex<BTreeMap<String, Arc<Job>>>,
    keys: Mutex<BTreeMap<Key, (String, String)>>,
    creating: Mutex<()>,
    /// Held while this process owns the directory.
    lock: File,
    /// The usual directory, when another process holds that one.
    other: Option<PathBuf>,
}

/// What a job's directory says of it, when it can be read.
fn read(dir: &Path) -> Option<Value> {
    serde_json::from_str(&fs::read_to_string(dir.join("job.json")).ok()?).ok()
}

impl Drop for Store {
    /// Closing the file would not be enough: a masscan that is being started right now holds a copy
    /// of it for a moment, and the next owner of the directory would be turned away.
    fn drop(&mut self) {
        let _ = self.lock.unlock();
    }
}

impl Store {
    /// Opens the directory for this process alone. Another owner is a conflict that names it.
    pub fn open(root: &Path, keep: usize) -> Result<Self, Fault> {
        private_dir(&root.join("jobs"))?;
        let path = root.join("lock");
        let lock = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .mode(0o600)
            .open(&path)?;
        // Between opening and locking it, the holder of the usual directory may have removed this one.
        let same = |now: fs::Metadata| lock.metadata().is_ok_and(|own| own.ino() == now.ino());
        if lock.try_lock().is_err() || !fs::metadata(&path).is_ok_and(same) {
            let owner = fs::read_to_string(&path).unwrap_or_default();
            let root = root.display();
            let why = match owner.as_str() {
                "" => format!("{root} is in use; give this one another --state-dir"),
                url => format!(
                    "{root} is in use by the service at {url}; use that one, or give this one another --state-dir"
                ),
            };
            let named = Some(owner).filter(|url| !url.is_empty());
            return Err(Fault::new(Code::Conflict, why).with(named.into_iter().collect()));
        }
        lock.set_len(0)?;
        let _ = fs::remove_dir_all(root.join("tmp"));
        let store = Self {
            root: root.to_owned(),
            keep,
            jobs: Mutex::default(),
            keys: Mutex::default(),
            creating: Mutex::default(),
            lock,
            other: None,
        };
        store.recover()?;
        Ok(store)
    }

    /// The directories masscand may have made beside `usual`, and their numbers' marks.
    fn numbered(usual: &Path) -> impl Iterator<Item = (PathBuf, PathBuf)> {
        let name = usual.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let dirs = NUMBERS.map(move |n| usual.with_file_name(format!("{name}-{n}")));
        dirs.map(|dir| (dir.join(MARK), dir))
    }

    /// Opens the first free directory beside `usual`, which another process holds.
    pub fn beside(usual: &Path, keep: usize) -> Result<Option<Self>, Fault> {
        for (mark, dir) in Self::numbered(usual) {
            if !mark.exists() {
                if dir.exists() {
                    continue;
                }
                private_dir(&dir)?;
                private_file(&mark, b"masscand made this directory and may remove it\n")?;
            }
            match Self::open(&dir, keep) {
                Ok(mut store) => {
                    store.other = Some(usual.to_owned());
                    return Ok(Some(store));
                }
                // Held, or removed at this very moment by the holder of the usual one.
                Err(f) if f.code == Code::Conflict || !mark.exists() => {}
                Err(f) => return Err(f),
            }
        }
        Ok(None)
    }

    /// Takes the jobs of every process that worked beside this directory and is gone, and then the
    /// directory it left. One whose jobs could not all be read here stays as it is.
    pub fn take_over(&self) -> Result<(), Fault> {
        for (mark, dir) in Self::numbered(&self.root) {
            if !mark.exists() {
                continue;
            }
            let Ok(left) = OpenOptions::new().write(true).open(dir.join("lock")) else { continue };
            if left.try_lock().is_err() {
                continue;
            }
            for entry in fs::read_dir(dir.join("jobs"))? {
                let entry = entry?;
                let here = self.root.join("jobs").join(entry.file_name());
                if read(&entry.path()).is_some() && !here.exists() {
                    fs::rename(entry.path(), &here)?;
                    self.restore(here)?;
                }
            }
            if fs::read_dir(dir.join("jobs"))?.next().is_none() {
                fs::remove_dir_all(&dir)?;
            }
        }
        self.prune();
        Ok(())
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// The usual directory, when another process holds it and this one works beside.
    pub fn other(&self) -> Option<&Path> {
        self.other.as_deref()
    }

    /// Says where the owner of the directory answers, for a command line that finds it locked.
    pub fn publish(&self, url: &str) -> std::io::Result<()> {
        (&self.lock).write_all(url.as_bytes())
    }

    /// Reads back every job. One that was under way ended with its server.
    fn recover(&self) -> std::io::Result<()> {
        for entry in fs::read_dir(self.root.join("jobs"))? {
            let dir = entry?.path();
            if !self.restore(dir.clone())? {
                fs::remove_dir_all(&dir)?;
            }
        }
        Ok(())
    }

    /// Reads one job back, or says that there is none to read.
    fn restore(&self, dir: PathBuf) -> std::io::Result<bool> {
        let Some(mut saved) = read(&dir) else { return Ok(false) };
        let records = fs::read_to_string(dir.join("records.ndjson")).unwrap_or_default();
        let mut view = saved["job"].take();
        view["records"] = json!(records.lines().count());
        let input = saved["input"].as_object().cloned().unwrap_or_default();
        let job = Job::new(dir, input, crate::contract::text(&saved["asked"]), view);
        let reason = "the server stopped while the job was under way";
        let resumable = job.work().join("paused.conf").exists();
        let end = json!({"reason": reason, "partial": true, "finished": now_ms(), "resumable": resumable});
        job.change("interrupted", end)?;
        self.remember(&job);
        lock(&self.jobs).insert(job.id.clone(), Arc::new(job));
        Ok(true)
    }

    fn remember(&self, job: &Job) {
        let view = job.view();
        if let Some(key) = job.input.get("idempotency-key").and_then(Value::as_str) {
            let key = (
                crate::contract::text(&view["caller"]),
                crate::contract::text(&view["operation"]),
                key.to_owned(),
            );
            lock(&self.keys).insert(key, (job.asked.clone(), job.id.clone()));
        }
    }

    /// The job an idempotency key already stands for.
    pub fn known(
        &self,
        caller: &str,
        op: &str,
        input: &Map<String, Value>,
        asked: &str,
    ) -> Result<Option<Arc<Job>>, Fault> {
        let Some(key) = input.get("idempotency-key").and_then(Value::as_str) else {
            return Ok(None);
        };
        let keys = lock(&self.keys);
        match keys.get(&(caller.to_owned(), op.to_owned(), key.to_owned())) {
            Some((hash, id)) if hash == asked => Ok(lock(&self.jobs).get(id).cloned()),
            Some(_) => {
                Err(Fault::new(Code::Conflict, "this idempotency-key was used with another input"))
            }
            None => Ok(None),
        }
    }

    pub fn workspace(&self) -> std::io::Result<Workspace> {
        let dir = self.root.join("tmp").join(random_hex(8));
        private_dir(&dir)?;
        Ok(Workspace { dir, kept: false })
    }

    /// Turns a planned workspace into a job, or finds the job its idempotency key already stands
    /// for. Says whether the job is new; of two equal requests at once, one makes it.
    pub fn create(
        &self,
        mut ws: Workspace,
        caller: &str,
        op: &str,
        input: Map<String, Value>,
        asked: &str,
        plan: &Value,
    ) -> Result<(Arc<Job>, bool), Fault> {
        let _one_at_a_time = lock(&self.creating);
        if let Some(job) = self.known(caller, op, &input, asked)? {
            return Ok((job, false));
        }
        let id = format!("{}-{}", stamp(now_ms() / 1000), random_hex(6));
        let dir = self.root.join("jobs").join(&id);
        fs::rename(&ws.dir, &dir)?;
        ws.kept = true;
        private_dir(&dir.join("work"))?;
        let view = json!({
            "id": id, "operation": op, "state": "queued", "partial": false, "reason": null,
            "label": input.get("label"), "caller": caller, "created": now_ms(), "started": null, "finished": null,
            "records": 0,
            "progress": {"percent": 0.0, "sent": 0, "total": 0, "found": 0, "pps": 0.0, "phase": "waiting"},
            "plan": plan, "artifacts": [], "events": 0, "resumable": false,
        });
        let job = Arc::new(Job::new(dir, input, asked.to_owned(), view));
        job.change("queued", json!({}))?;
        self.remember(&job);
        lock(&self.jobs).insert(job.id.clone(), job.clone());
        self.prune();
        Ok((job, true))
    }

    fn prune(&self) {
        let done: Vec<String> =
            lock(&self.jobs).values().filter(|j| j.finished()).map(|j| j.id.clone()).collect();
        for id in done.iter().take(done.len().saturating_sub(self.keep)) {
            let _ = self.delete(id);
        }
    }

    pub fn get(&self, id: &str) -> Result<Arc<Job>, Fault> {
        let job = lock(&self.jobs).get(id).cloned();
        job.ok_or_else(|| Fault::new(Code::NotFound, format!("no job {id}")))
    }

    /// Newest first.
    pub fn list(&self) -> Vec<Arc<Job>> {
        lock(&self.jobs).values().rev().cloned().collect()
    }

    pub fn delete(&self, id: &str) -> Result<(), Fault> {
        let job = self.get(id)?;
        if !job.finished() {
            return Err(Fault::new(Code::Conflict, "the job is under way; cancel it first"));
        }
        lock(&self.jobs).remove(id);
        lock(&self.keys).retain(|_, (_, owner)| owner != id);
        Ok(fs::remove_dir_all(&job.dir)?)
    }
}

/// What two requests with one idempotency key have to share.
pub fn input_hash(input: &Map<String, Value>) -> String {
    let sorted: BTreeMap<_, _> = input.iter().collect();
    sha256(json!(sorted).to_string().as_bytes())
}

/// The queue: first come, first served, within the operator's number of jobs and shared rate.
#[derive(Default)]
pub struct Queue {
    state: Mutex<(VecDeque<String>, usize, f64)>,
    moved: Notify,
}

/// A place among the running jobs.
pub struct Slot<'a>(&'a Queue, f64);

impl Drop for Slot<'_> {
    fn drop(&mut self) {
        let mut s = lock(&self.0.state);
        s.1 -= 1;
        s.2 -= self.1;
        drop(s);
        self.0.moved.notify_waiters();
    }
}

/// A place in the line; leaving it lets the next one through.
struct Ticket<'a>(&'a Queue, &'a str);

impl Drop for Ticket<'_> {
    fn drop(&mut self) {
        lock(&self.0.state).0.retain(|id| id != self.1);
        self.0.moved.notify_waiters();
    }
}

impl Queue {
    pub async fn slot(&self, id: &str, rate: f64, max_jobs: usize, max_rate: f64) -> Slot<'_> {
        lock(&self.state).0.push_back(id.to_owned());
        let _ticket = Ticket(self, id);
        loop {
            let moved = self.moved.notified();
            tokio::pin!(moved);
            moved.as_mut().enable();
            {
                let mut s = lock(&self.state);
                if s.0.front().is_some_and(|f| f == id) && s.1 < max_jobs && s.2 + rate <= max_rate
                {
                    s.1 += 1;
                    s.2 += rate;
                    return Slot(self, rate);
                }
            }
            moved.await;
        }
    }
}
