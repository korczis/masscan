//! What every test file shares: the real masscan, a scripted one for the ways it can fail, a
//! running server, and an HTTP client small enough to send what a library would refuse to.
#![allow(dead_code)]

use masscand::contract::{Contract, sha256};
use masscand::engine::{Engine, Setup};
use masscand::http::{Site, router};
use masscand::jobs::{Job, Store, random_hex};
use masscand::policy::{Policy, Span};
use masscand::service::Surfaces;
use serde_json::{Value, json};
use std::io::{Read, Write};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

pub const TOKEN: &str = "a-token-for-the-tests";

pub fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// The masscan of this checkout. Tests that use it only ever scan with `offline`.
pub fn real() -> PathBuf {
    let path = root().join("bin/masscan").canonicalize();
    path.expect("the tests drive the real masscan: run make first")
}

/// A directory that goes away with the test.
pub struct Dir(pub PathBuf);

impl Dir {
    pub fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("masscand-test-{}", random_hex(6)));
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir.canonicalize().unwrap())
    }

    /// A stand-in for masscan. `$last` is its last argument, `--echo` and the like; a fixture, so
    /// what it "finds" is never a scan's result.
    pub fn fake(&self, scan: &str) -> PathBuf {
        let path = self.0.join(format!("fake-{}", random_hex(4)));
        let script = format!(
            r#"#!/bin/sh
for last; do :; done
case "$last" in
--version) echo "Masscan version 0.0-fixture ( x )"; exit 1;;
--echo) echo "range = 10.0.0.0/30"; echo "ports = 80"; echo "rate = 100"; grep offline "$2"; exit 0;;
--echo-cidr) echo "10.0.0.0/30"; exit 0;;
esac
{scan}
"#
        );
        std::fs::write(&path, script).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path
    }
}

impl Drop for Dir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// An option's example; a switch is tried on, because off writes nothing at all.
pub fn example(o: &masscand::contract::Opt) -> Value {
    let example = o.example.clone().unwrap();
    if example.is_boolean() { json!(true) } else { example }
}

pub fn policy(allow: &[&str]) -> Policy {
    Policy {
        allow: allow.iter().map(|a| (*a).to_owned()).collect(),
        spans: allow.iter().map(|a| Span::parse(a).unwrap()).collect(),
        max_rate: 1000.0,
        max_packets: 1_000_000,
        max_duration: 60,
        max_jobs: 2,
        max_output: 1 << 20,
        keep_jobs: 50,
        allow_scripts: false,
        allow_handlers: false,
        handlers: None,
        handler_rights: 0,
        token: None,
    }
}

pub async fn engine(dir: &Dir, masscan: PathBuf, policy: Policy) -> Arc<Engine> {
    let store = Store::open(&dir.0.join("state"), policy.keep_jobs).unwrap();
    let setup = Setup {
        state: dir.0.join("state"),
        masscan,
        required: true,
        policy,
        job_defaults: Default::default(),
    };
    Engine::new(setup, store).await
}

pub struct Server {
    pub address: String,
    pub engine: Arc<Engine>,
    pub dir: Dir,
}

impl Server {
    pub async fn start(masscan: PathBuf, policy: Policy) -> Self {
        Self::start_in(Dir::new(), masscan, policy).await
    }

    pub async fn start_in(dir: Dir, masscan: PathBuf, policy: Policy) -> Self {
        let engine = engine(&dir, masscan, policy).await;
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap().to_string();
        let app = router(Arc::new(Site {
            engine: engine.clone(),
            hosts: vec!["127.0.0.1".into()],
            surfaces: Surfaces::ALL,
            address: format!("http://{address}"),
        }));
        tokio::spawn(async move { axum::serve(listener, app).await });
        Self { address, engine, dir }
    }

    pub async fn offline() -> Self {
        Self::start(real(), policy(&[])).await
    }

    pub async fn open(
        &self,
        method: &str,
        path: &str,
        headers: &[(&str, &str)],
        body: &str,
    ) -> TcpStream {
        let mut head = format!(
            "{method} {path} HTTP/1.1\r\nConnection: close\r\nContent-Length: {}\r\n",
            body.len()
        );
        if !headers.iter().any(|(k, _)| *k == "Host") {
            head.push_str(&format!("Host: {}\r\n", self.address));
        }
        headers.iter().for_each(|(k, v)| head.push_str(&format!("{k}: {v}\r\n")));
        let mut stream = TcpStream::connect(&self.address).await.unwrap();
        stream.write_all(format!("{head}\r\n{body}").as_bytes()).await.unwrap();
        stream
    }

    pub async fn raw(
        &self,
        method: &str,
        path: &str,
        headers: &[(&str, &str)],
        body: &str,
    ) -> Response {
        let mut bytes = Vec::new();
        // The server may close early on a body it refuses; what it said is still there.
        let _ = self.open(method, path, headers, body).await.read_to_end(&mut bytes).await;
        Response::read(&bytes)
    }

    /// One operation over its own route, as the contract describes it.
    pub async fn call(&self, id: &str, input: Value) -> Response {
        let op = Contract::get().operation(id).unwrap();
        let mut input = input.as_object().cloned().unwrap();
        let mut path = op.path.clone();
        for name in op.input.keys() {
            let hole = format!("{{{name}}}");
            if path.contains(&hole) {
                path = path.replace(&hole, input.remove(name).unwrap().as_str().unwrap());
            }
        }
        if op.method == "POST" {
            return self
                .raw(
                    "POST",
                    &path,
                    &[("Content-Type", "application/json")],
                    &json!(input).to_string(),
                )
                .await;
        }
        let pairs = input.iter().map(|(k, v)| {
            format!("{k}={}", v.as_str().map_or_else(|| v.to_string(), str::to_owned))
        });
        let query = pairs.collect::<Vec<_>>().join("&");
        self.raw(&op.method, &format!("{path}?{query}"), &[], "").await
    }

    pub async fn mcp(&self, headers: &[(&str, &str)], message: &Value) -> Response {
        let mut all = vec![
            ("Content-Type", "application/json"),
            ("Accept", "application/json, text/event-stream"),
        ];
        all.extend(headers);
        self.raw("POST", "/mcp", &all, &message.to_string()).await
    }

    /// The first job `wanted` accepts once it runs. A scan that ended instead fails here and says
    /// how, where waiting for it to run would only end with the whole suite.
    pub async fn running(&self, wanted: impl Fn(&Job) -> bool) -> String {
        for _ in 0..600 {
            let jobs = self.engine.store.list();
            if let Some(job) = jobs.iter().find(|j| wanted(j)) {
                match job.state().as_str() {
                    "running" => return job.id.clone(),
                    "queued" => {}
                    _ => panic!("the scan ended before it ran: {}", job.view()),
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("no scan ran within 30 s");
    }

    /// Waits until a job has reached `state`, or fails saying where it got to.
    pub async fn until(&self, job: &str, state: &str) -> Value {
        for _ in 0..600 {
            let view = self.engine.store.get(job).unwrap().view();
            if view["state"] == state {
                return view;
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        panic!("{job} is not {state}: {}", self.engine.store.get(job).unwrap().view());
    }
}

/// One request to a server that runs as a process of its own, at `url`.
pub fn fetch(url: &str, request: &str, headers: &[(&str, &str)], body: &str) -> Response {
    let address = url.strip_prefix("http://").unwrap();
    let mut stream = std::net::TcpStream::connect(address).unwrap();
    stream.set_read_timeout(Some(Duration::from_secs(30))).unwrap();
    let length = body.len();
    let host = headers.iter().find(|(name, _)| *name == "Host").map_or(address, |(_, v)| *v);
    let mut text = format!("{request} HTTP/1.1\r\nHost: {host}\r\nConnection: close\r\n");
    text.push_str(&format!("Content-Type: application/json\r\nContent-Length: {length}\r\n"));
    let others = headers.iter().filter(|(name, _)| *name != "Host");
    others.for_each(|(k, v)| text.push_str(&format!("{k}: {v}\r\n")));
    stream.write_all(format!("{text}\r\n{body}").as_bytes()).unwrap();
    let mut bytes = Vec::new();
    stream.read_to_end(&mut bytes).unwrap();
    Response::read(&bytes)
}

#[derive(Debug)]
pub struct Response {
    pub status: u16,
    pub head: String,
    pub body: String,
}

impl Response {
    fn read(bytes: &[u8]) -> Self {
        let text = String::from_utf8_lossy(bytes);
        let (head, body) = text.split_once("\r\n\r\n").unwrap_or((&text, ""));
        let status = head.split(' ').nth(1).and_then(|s| s.parse().ok()).unwrap_or(0);
        let chunked = head.to_ascii_lowercase().contains("transfer-encoding: chunked");
        let body = if chunked { unchunk(body) } else { body.to_owned() };
        Self { status, head: head.to_owned(), body }
    }

    pub fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap_or_else(|e| panic!("{e}: {self:?}"))
    }

    pub fn header(&self, name: &str) -> Option<&str> {
        let found = self
            .head
            .lines()
            .filter_map(|l| l.split_once(": "))
            .find(|(k, _)| k.eq_ignore_ascii_case(name));
        found.map(|(_, v)| v)
    }

    /// The refusal's code; a success has none.
    pub fn code(&self) -> String {
        self.json()["error"]["code"].as_str().unwrap_or_default().to_owned()
    }

    /// Server-sent events as `(event, data)`.
    pub fn events(&self) -> Vec<(String, Value)> {
        let frames = self.body.split("\n\n").filter(|f| f.contains("data: "));
        let field = |f: &str, name: &str| {
            f.lines().find_map(|l| l.strip_prefix(name).map(str::to_owned)).unwrap()
        };
        frames
            .map(|f| (field(f, "event: "), serde_json::from_str(&field(f, "data: ")).unwrap()))
            .collect()
    }
}

fn unchunk(mut body: &str) -> String {
    let mut out = String::new();
    while let Some((size, rest)) = body.split_once("\r\n") {
        let size = usize::from_str_radix(size, 16).unwrap_or(0);
        if size == 0 || rest.len() < size {
            break;
        }
        out.push_str(&rest[..size]);
        body = &rest[size + 2..];
    }
    out
}

pub fn with_token(mut policy: Policy) -> Policy {
    policy.token = Some(sha256(TOKEN.as_bytes()));
    policy
}
