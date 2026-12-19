//! masscan as a service: which surfaces one process serves, its settings and where they come from,
//! how it stops and comes back, and the systemd unit it prints. Every test here starts the program.

mod common;

use common::{Dir, Response, TOKEN, fetch, real, root};
use masscand::contract::{Contract, Role, Use};
use masscand::service::{config_schema, version};
use masscand::systemd::{notify, word};
use serde_json::{Value, json};
use std::collections::BTreeSet;
use std::io::{BufRead, BufReader, Read, Write};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::net::UnixDatagram;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdout, Command, Output, Stdio};
use std::time::{Duration, Instant};

const PROGRAM: &str = env!("CARGO_BIN_EXE_masscand");
const PAGE: (&str, &str) = ("x-masscan-surface", "web");
/// A scan that takes minutes, and one that is over at once. Neither transmits.
const SCAN: &str = r#"{"range":["10.0.0.0/24"],"ports":"80","offline":true,"rate":1}"#;
const SHORT: &str = r#"{"range":["10.0.0.0/30"],"ports":"80","offline":true,"wait":0}"#;

/// The program with a state directory of its own and nothing of this machine's settings.
fn program(dir: &Dir, args: &[&str]) -> Command {
    let mut c = Command::new(PROGRAM);
    c.env_remove("NOTIFY_SOCKET").env("XDG_STATE_HOME", dir.0.join("xdg")).args(args);
    c
}

fn say(dir: &Dir, args: &[&str]) -> (i32, String, String) {
    let Output { status, stdout, stderr } = program(dir, args).output().unwrap();
    let text = |bytes: Vec<u8>| String::from_utf8(bytes).unwrap();
    (status.code().unwrap_or(-1), text(stdout), text(stderr))
}

/// What the program says is wrong, from the JSON on its error stream.
fn refusal(dir: &Dir, args: &[&str]) -> (i32, String) {
    let (code, out, err) = say(dir, args);
    assert_eq!(out, "", "a refusal says nothing on standard output: {args:?}");
    let fault: Value = serde_json::from_str(&err).unwrap_or_else(|e| panic!("{e}: {err}"));
    let error = &fault["error"];
    (code, format!("{} {}", error["message"].as_str().unwrap(), error["details"]))
}

/// A running service; it ends with the test, whatever the test finds.
struct Service {
    child: Child,
    url: String,
    /// What it says after its first line. Held, so that it can go on talking.
    out: BufReader<ChildStdout>,
}

impl Service {
    fn start(mut command: Command) -> Self {
        let mut child = command.stdout(Stdio::piped()).spawn().unwrap();
        let mut out = BufReader::new(child.stdout.take().unwrap());
        let mut line = String::new();
        out.read_line(&mut line).unwrap();
        let url = line.split_whitespace().find(|w| w.starts_with("http://"));
        Self { url: url.unwrap_or_else(|| panic!("no address in {line:?}")).to_owned(), child, out }
    }

    fn new(dir: &Dir, args: &[&str]) -> Self {
        let masscan = real();
        let mut all = vec!["--listen", "127.0.0.1:0", "--masscan", masscan.to_str().unwrap()];
        all.extend(args);
        Self::start(program(dir, &all))
    }

    fn get(&self, path: &str) -> Response {
        fetch(&self.url, &format!("GET {path}"), &[], "")
    }

    /// Starts a scan that does not end by itself, and waits until masscan runs it.
    fn scan(&self) -> String {
        let started = fetch(&self.url, "POST /api/v1/scans", &[], SCAN);
        assert_eq!(started.status, 202, "{started:?}");
        let id = started.json()["id"].as_str().unwrap().to_owned();
        eventually("the scan runs", || self.job(&id)["state"] == "running");
        id
    }

    fn job(&self, id: &str) -> Value {
        self.get(&format!("/api/v1/jobs/{id}")).json()
    }

    fn signal(&self, name: &str) {
        let pid = self.child.id().to_string();
        assert!(Command::new("kill").args([name, &pid]).status().unwrap().success());
    }

    /// Asks it to stop, and says how it ended and how long that took.
    fn stop(&mut self, name: &str) -> (Option<i32>, Duration) {
        let asked = Instant::now();
        self.signal(name);
        (self.child.wait().unwrap().code(), asked.elapsed())
    }
}

impl Drop for Service {
    /// Asks first, because only a program that ends by itself writes down which lines it ran.
    fn drop(&mut self) {
        let asked = Instant::now();
        let _ = Command::new("kill").arg(self.child.id().to_string()).status();
        while self.child.try_wait().is_ok_and(|ended| ended.is_none()) {
            if asked.elapsed() > Duration::from_secs(15) {
                let _ = self.child.kill();
                let _ = self.child.wait();
            }
            std::thread::sleep(Duration::from_millis(5));
        }
    }
}

fn eventually(what: &str, check: impl Fn() -> bool) {
    let start = Instant::now();
    while !check() {
        assert!(start.elapsed() < Duration::from_secs(20), "never: {what}");
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// How many processes have `mark` on their command line.
fn processes(mark: &Path) -> usize {
    let ps = Command::new("ps").args(["-axww", "-o", "command"]).output().unwrap();
    let text = String::from_utf8_lossy(&ps.stdout).into_owned();
    text.lines().filter(|l| l.contains(mark.to_str().unwrap()) && !l.contains("ps -axww")).count()
}

fn write(dir: &Dir, name: &str, text: &str) -> String {
    let path = dir.0.join(name);
    std::fs::write(&path, text).unwrap();
    path.to_str().unwrap().to_owned()
}

/// Every choice of surfaces, each in another order and with a word said twice.
#[test]
fn every_combination_serves_what_it_names_and_nothing_else_from_one_address() {
    let dir = Dir::new();
    let fake = dir.fake("exit 0");
    for (args, on) in [
        (vec!["--api"], vec!["api"]),
        (vec!["--mcp"], vec!["mcp"]),
        (vec!["--webmcp"], vec!["webmcp"]),
        (vec!["--mcp", "--api", "--mcp"], vec!["api", "mcp"]),
        (vec!["--webmcp", "--api"], vec!["api", "webmcp"]),
        (vec!["--webmcp", "--mcp", "--webmcp"], vec!["mcp", "webmcp"]),
        (vec!["--webmcp", "--api", "--mcp", "--api"], vec!["api", "mcp", "webmcp"]),
        (vec!["--mcp", "--webmcp", "--api=true"], vec!["api", "mcp", "webmcp"]),
        (vec!["--api", "--mcp", "--mcp=false"], vec!["api"]),
    ] {
        let home = Dir::new();
        let mut all = vec!["--listen=127.0.0.1:0", "--masscan", fake.to_str().unwrap()];
        all.extend(&args);
        let s = Service::start(program(&home, &all));
        let ready = s.get("/readyz");
        assert_eq!((ready.status, &ready.json()["surfaces"]), (200, &json!(on)), "{args:?}");
        assert_eq!(s.get("/healthz").body, "ok\n");
        let ping = r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#;
        let accept = [("Accept", "application/json, text/event-stream")];
        for (surface, request, headers, body) in [
            ("api", "GET /api/v1/system/status", &[][..], ""),
            ("api", "GET /openapi.json", &[], ""),
            ("api", "GET /schema.graphql", &[], ""),
            ("api", "POST /graphql", &[], r#"{"query":"{ systemStatus { name } }"}"#),
            ("api", "GET /swagger", &[], ""),
            ("api", "GET /graphiql", &[], ""),
            ("mcp", "POST /mcp", &accept, ping),
            ("webmcp", "GET /webmcp.json", &[], ""),
            ("webmcp", "GET /app.js", &[], ""),
            ("webmcp", "GET /web/v1/system/status", &[PAGE], ""),
        ] {
            let answer = fetch(&s.url, request, headers, body);
            if on.contains(&surface) {
                assert_eq!(answer.status, 200, "{args:?}: {request}: {answer:?}");
            } else {
                let why = answer.json()["error"]["message"].as_str().unwrap().to_owned();
                assert_eq!(answer.status, 404, "{args:?}: {request}");
                assert!(why.ends_with(&format!("--{surface} serves it")), "{args:?}: {why}");
            }
        }
        let front = s.get("/");
        match (on.contains(&"webmcp"), on.contains(&"api")) {
            (true, _) => assert!(front.status == 200 && front.body.contains("<!doctype html>")),
            (false, true) => assert_eq!(front.header("location"), Some("/swagger")),
            (false, false) => assert_eq!(front.status, 404),
        }
        assert_eq!(s.get("/theme.js").status == 200, on != ["mcp"], "{args:?}");
        if on.contains(&"api") {
            let service = s.get("/api/v1/system/status").json()["service"].clone();
            assert_eq!(service["surfaces"], json!(on));
            assert_eq!(service["address"], json!(s.url), "one address for all of them");
            assert_eq!(service["transport"], "http");
            assert_eq!(service["contract"], json!(Contract::get().fingerprint));
        }
    }
}

/// `--webmcp` alone is a whole product: the page starts a scan and reads it without the API.
#[test]
fn the_page_has_its_own_way_in_and_it_is_the_page_s_alone() {
    let dir = Dir::new();
    let s = Service::new(&dir, &["--webmcp"]);
    let tools = s.get("/webmcp.json").json();
    assert_eq!(tools["surfaces"], json!(["webmcp"]));
    for tool in tools["tools"].as_array().unwrap() {
        let path = |of: &str| tool["route"][of].as_str().unwrap().to_owned();
        assert_eq!(path("page"), path("path").replacen("/api/v1/", "/web/v1/", 1));
    }
    let started = fetch(&s.url, "POST /web/v1/scans", &[PAGE], SHORT);
    assert_eq!(started.status, 202, "{started:?}");
    let place = started.header("location").unwrap().to_owned();
    assert!(place.starts_with("/web/v1/jobs/"), "{place}");
    let job = || fetch(&s.url, &format!("GET {place}"), &[PAGE], "").json();
    eventually("the scan ends", || job()["state"] == "succeeded");
    assert_eq!(job()["caller"], "web");
    // A program is told where programs go, also one that takes another surface's name.
    for headers in [&[][..], &[("x-masscan-surface", "cli")], &[("x-masscan-surface", "mcp")]] {
        let refused = fetch(&s.url, "POST /web/v1/scans", headers, SHORT);
        assert_eq!((refused.status, refused.code().as_str()), (403, "scope_denied"));
    }
    // Another site cannot send that header without asking first, and is told nothing when it does.
    let foreign = [PAGE, ("Origin", "http://elsewhere.example")];
    assert_eq!(fetch(&s.url, "POST /web/v1/scans", &foreign, SHORT).status, 403);
}

#[test]
fn an_address_in_use_is_an_error_and_never_another_address() {
    let dir = Dir::new();
    let first = Service::new(&dir, &["--api"]);
    let address = first.url.strip_prefix("http://").unwrap();
    let other = Dir::new();
    let (code, why) = refusal(&other, &["--mcp", "--listen", address]);
    assert_eq!(code, 5, "{why}");
    assert!(why.contains(&format!("--listen {address}")), "{why}");
    // It offers an address that works as it is printed.
    let (_, free) = why.split_once("this one is free: --listen ").expect(&why);
    let free = free.split(['"', '\\', ' ']).next().unwrap();
    assert_ne!(free, address);
    let mut offered = Service::new(&other, &["--mcp", "--listen", free]);
    assert_eq!(offered.url, format!("http://{free}"));
    offered.stop("-TERM");
    // The same state directory is the other thing only one service can have; it says who does.
    let (code, why) = refusal(&dir, &["--api", "--listen", "127.0.0.1:0"]);
    assert!(code == 5 && why.contains(&first.url), "{why}");
}

/// An MCP client that starts masscan for itself, as Claude Code does, and goes on holding it.
fn held_by_a_client(dir: &Dir) -> (Child, String) {
    let mut client = program(dir, &["--mcp", "--mcp-transport=stdio"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let ping = json!({"jsonrpc": "2.0", "id": 1, "method": "ping"});
    writeln!(client.stdin.as_mut().unwrap(), "{ping}").unwrap();
    let mut answer = String::new();
    BufReader::new(client.stdout.as_mut().unwrap()).read_line(&mut answer).unwrap();
    (client, answer)
}

#[test]
fn a_service_starts_beside_a_masscan_that_an_mcp_client_started() {
    let dir = Dir::new();
    let usual = dir.0.join("xdg/masscand");
    let (mut client, answer) = held_by_a_client(&dir);
    assert!(answer.contains("result") && usual.join("lock").exists(), "{answer}");
    // A command works too, and says where its jobs are.
    let (code, _, note) = say(&dir, &["jobs", "list"]);
    assert!(code == 0 && note.contains("masscand-2"), "{code}: {note}");
    // It plans, and it transmits nothing: one --max-rate counts for both. No adapter has this name,
    // so nothing would leave this machine if it tried.
    let masscan = real();
    let masscan = ["--masscan", masscan.to_str().unwrap()];
    let scope = [&masscan[..], &["--adapter", "nosuch0", "--allow", "10.20.0.0/24"]].concat();
    let asked = |words: &[&str]| say(&dir, &[words, &scope].concat());
    let (code, plan, _) = asked(&["scan", "plan", "10.20.0.0/30", "-p80"]);
    let plan: Value = serde_json::from_str(&plan).unwrap();
    let why = plan["refusal"].as_str().unwrap();
    assert!(code == 0 && plan["admitted"] == false && why.contains("only the holder transmits"));
    for words in [&["scan", "run", "10.20.0.0/30", "-p80"][..], &["system", "adapter-check"]] {
        let (code, out, err) = asked(words);
        assert!(code == 5 && out.is_empty() && err.contains("only the holder transmits"), "{err}");
    }
    let (code, _, err) = asked(&["scan", "run", "10.20.0.0/30", "-p80", "--offline"]);
    assert_eq!(code, 0, "offline work goes on: {err}");
    let mut command = program(&dir, &["--api", "--mcp", "--webmcp", "--listen", "127.0.0.1:0"]);
    command.stderr(Stdio::piped());
    let mut service = Service::start(command);
    assert_eq!(service.get("/readyz").status, 200);
    let status = service.get("/api/v1/system/status").json();
    assert!(status["missing"].to_string().contains("only the holder transmits"), "{status}");
    let mut note = String::new();
    BufReader::new(service.child.stderr.take().unwrap()).read_line(&mut note).unwrap();
    assert!(note.starts_with("note: ") && note.contains(usual.to_str().unwrap()), "{note}");
    assert!(dir.0.join("xdg/masscand-2/lock").exists(), "{note}");
    // A second client starts as well: whoever opens a second window is not turned away.
    let (mut second, answer) = held_by_a_client(&dir);
    assert!(answer.contains("result"), "{answer}");
    assert!(dir.0.join("xdg/masscand-3/lock").exists());
    for client in [&mut client, &mut second] {
        drop(client.stdin.take());
        assert!(client.wait().unwrap().success());
    }
    assert_eq!(service.stop("-TERM").0, Some(0));
}

#[test]
fn a_service_is_one_and_the_next_is_told_where_it_is() {
    let dir = Dir::new();
    let service = Service::start(program(&dir, &["--api", "--listen", "127.0.0.1:0"]));
    let (code, why) = refusal(&dir, &["--api", "--listen", "127.0.0.1:0"]);
    assert!(code == 5 && why.contains(&format!("service at {}", service.url)), "{why}");
    // The client of a service may still start masscan for itself.
    let (mut client, answer) = held_by_a_client(&dir);
    assert!(answer.contains("result"), "{answer}");
    drop(client.stdin.take());
    assert!(client.wait().unwrap().success());
}

#[test]
fn a_state_directory_that_was_named_is_never_another_and_the_search_ends() {
    let dir = Dir::new();
    let xdg = dir.0.join("xdg");
    let open = |name: &str| masscand::jobs::Store::open(&xdg.join(name), 1).unwrap();
    let mut held = vec![open("masscand")];
    let named = xdg.join("masscand");
    let (code, why) = refusal(&dir, &["jobs", "list", "--state-dir", named.to_str().unwrap()]);
    assert!(code == 5 && why.contains("another --state-dir"), "{why}");
    assert!(!xdg.join("masscand-2").exists());
    held.extend((2..=32).map(|n| open(&format!("masscand-{n}"))));
    let (code, why) = refusal(&dir, &["jobs", "list"]);
    assert!(code == 5 && why.contains("another --state-dir"), "{why}");
    assert!(!xdg.join("masscand-33").exists());
}

/// `script` gives the program a terminal, with its other arguments in the order of each system.
#[test]
fn a_person_at_a_terminal_reads_a_sentence_and_a_program_reads_json() {
    let dir = Dir::new();
    let args = ["--api", "--listen", "nowhere"];
    let mut command = Command::new("script");
    if cfg!(target_os = "macos") {
        command.args(["-q", "/dev/null", PROGRAM]).args(args);
    } else {
        command.args(["-qec", &format!("{PROGRAM} {}", args.join(" ")), "/dev/null"]);
    }
    let said = command.stdin(Stdio::null()).output().unwrap();
    let said = String::from_utf8(said.stdout).unwrap();
    let (code, why) = refusal(&dir, &args);
    assert_eq!(code, 2, "{why}");
    assert!(said.contains("masscan: ") && !said.contains('{'), "{said}");
}

#[test]
fn it_listens_where_it_is_told_and_takes_only_addresses() {
    let dir = Dir::new();
    let mut six = Service::new(&dir, &["--api", "--listen", "[::1]:0"]);
    assert!(six.url.starts_with("http://[::1]:"), "{}", six.url);
    assert_eq!(six.get("/readyz").status, 200);
    six.stop("-TERM");
    let local = Service::new(&dir, &["--api", "--listen=localhost:0"]);
    assert!(local.url.starts_with("http://127.0.0.1:"), "{}", local.url);
    let dir = Dir::new();
    for wrong in ["nowhere", "example.org:80", "127.0.0.1", ":8080", "127.0.0.1:99999", "::1:80"] {
        let (code, why) = refusal(&dir, &["--api", "--listen", wrong]);
        assert!(code == 2 && why.contains("not an address with a port"), "{wrong}: {why}");
    }
    let (code, why) = refusal(&dir, &["--api", "--listen", "0.0.0.0:0"]);
    assert!(code == 2 && why.contains("--token-file"), "{why}");
    // The documentation address range is never this machine's.
    let token = write(&dir, "token", TOKEN);
    let (code, _) = refusal(&dir, &["--api", "--listen", "192.0.2.1:0", "--token-file", &token]);
    assert_eq!(code, 1, "its network may only be late, so the unit does not give up on it");
    // An address that no network could bring: without its interface, and for a group.
    let never = if cfg!(target_os = "linux") { "[fe80::1]:0" } else { "224.0.0.1:0" };
    let (code, why) = refusal(&dir, &["--api", "--listen", never, "--token-file", &token]);
    assert!(code == 2 && why.contains(never), "{code} {why}");
    let mut open = Service::new(&dir, &["--api", "--listen", "0.0.0.0:0", "--token-file", &token]);
    open.url = open.url.replace("0.0.0.0", "127.0.0.1");
    let local = open;
    assert_eq!(local.get("/api/v1/system/status").status, 401);
    assert_eq!(local.get("/readyz").status, 200, "a supervisor has no token");
    // It may ask by an address this server was never told about. Nobody else may.
    let other = [("Host", "10.9.8.7:8080"), ("Authorization", &format!("Bearer {TOKEN}"))];
    assert_eq!(fetch(&local.url, "GET /readyz", &other[..1], "").status, 200);
    assert_eq!(fetch(&local.url, "GET /healthz", &other[..1], "").status, 200);
    assert_eq!(fetch(&local.url, "GET /api/v1/system/status", &other, "").status, 403);
    let bearer = format!("Bearer {TOKEN}");
    let with = fetch(&local.url, "GET /api/v1/system/status", &[("Authorization", &bearer)], "");
    assert_eq!(with.status, 200);
    assert!(!with.body.contains(TOKEN), "the token is never shown");
}

/// Nothing that begins a scan has a place on the command line of a service.
#[test]
fn a_service_is_not_a_scan_and_says_so() {
    let dir = Dir::new();
    for (args, why) in [
        (vec!["--api", "10.0.0.0/8"], "--allow 10.0.0.0/8"),
        (vec!["10.0.0.0/8", "--api"], "--allow 10.0.0.0/8"),
        (vec!["--mcp", "-p80"], "send ports with a request"),
        (vec!["--mcp", "--rate", "5"], "send rate with a request"),
        (vec!["--rate=5", "--webmcp"], "job-defaults"),
        (vec!["--webmcp", "--banners"], "job-defaults"),
        (vec!["--api", "scan", "run"], "a command does one thing"),
        (vec!["--api", "--bogus"], "no switch"),
        (vec!["--api", "-c", "scan.conf"], "-c: it is an option of a scan"),
        (vec!["--api", "--listen"], "--listen needs a value"),
        (vec!["--api=maybe"], "--api takes true|false"),
        (vec!["--api", "--max-jobs", "0"], "--max-jobs takes N"),
        (vec!["--api", "--max-jobs", "many"], "--max-jobs takes N"),
        (vec!["--api", "--shutdown-timeout", "2"], "--shutdown-timeout takes SECONDS"),
        (vec!["--api", "--public-host", "https://scans.example"], "--public-host takes NAME"),
        (vec!["--api", "--public-host", "scans.example:80"], "--public-host takes NAME"),
        (vec!["--api", "--systemd-unit", "global"], "user|system"),
        (vec!["--api=false"], "nothing to serve"),
        (vec!["--listen", "127.0.0.1:0"], "nothing to serve"),
        (vec!["--api", "--allow", "x"], "--allow"),
        (vec!["--api", "--token-file", "/no/such"], "--token-file: No such file"),
        (vec!["--api", "--server-config", "/no/such"], "/no/such"),
    ] {
        let (code, said) = refusal(&dir, &args);
        assert!(code == 2 && said.contains(why), "{args:?}: {said}");
    }
    // A secret given to a name that does not exist is not repeated, and so not logged.
    let file = write(&dir, "server.yaml", "api: true\n");
    for (args, named) in [
        (&["--api", "--token=hunter2"][..], "--token: "),
        (&["--token=hunter2"], "--token; "),
        (&["--server-config", &file, "--token", "hunter2"], "--token; "),
        (&["--api", "--token-file", "hunter2"], "--token-file: "),
        (&["--api", "-Zhunter2"], "-Z: "),
        (&["--api", "http-cookie=hunter2"], "http-cookie: "),
        (&["-Zhunter2"], "-Z; "),
        (&["x", "--token=hunter2"], "no command x; "),
        (&["scan", "--token=hunter2"], "no command scan; "),
        (&["generate", "--token=hunter2"], "--token is unknown"),
        (&["scan", "run", "--token=hunter2"], "--token: "),
        (&["scan", "run", "-Ztoken=hunter2"], "-Z: "),
        (&["scan", "run", "-é"], "-: "),
    ] {
        let (code, said) = refusal(&dir, args);
        assert!(code == 2 && said.contains(named), "{args:?}: {said}");
        assert!(!said.contains("hunter2"), "{args:?}: {said}");
    }
    let odd = std::ffi::OsStr::from_bytes(b"--listen=\xff");
    let said = Command::new(PROGRAM).args([std::ffi::OsStr::new("--api"), odd]).output().unwrap();
    assert_eq!(said.status.code(), Some(2));
    assert!(String::from_utf8_lossy(&said.stderr).contains("UTF-8"), "{said:?}");
    assert!(!dir.0.join("xdg").exists(), "a refused start leaves nothing behind");
}

/// Help, the version, the check and the unit answer and end, in this order.
#[test]
fn one_shot_answers_never_open_anything() {
    let dir = Dir::new();
    // Whoever opened this address would end with 5, because it is taken.
    let taken = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let file = write(&dir, "s.yaml", &format!("listen: {}\n", taken.local_addr().unwrap()));
    for one in ["--check-server-config", "--systemd-unit=user", "--systemd-unit=system"] {
        let (code, _, err) = say(&dir, &["--api", "--server-config", &file, one]);
        assert_eq!(code, 0, "{one}: {err}");
    }
    assert_eq!(refusal(&dir, &["--api", "--server-config", &file]).0, 5, "a start does open it");
    std::fs::remove_dir_all(dir.0.join("xdg")).unwrap();
    let all = ["--api", "--check-server-config", "--systemd-unit=user", "--version", "--help"];
    let (code, text, _) = say(&dir, &all);
    assert!(code == 0 && text.starts_with("usage:"), "{text}");
    assert_eq!(say(&dir, &all[..4]), (0, version(), String::new()));
    assert_eq!(say(&dir, &["--version"]), (0, version(), String::new()));
    let (code, text, _) = say(&dir, &all[..3]);
    let report: Value = serde_json::from_str(&text).unwrap();
    assert_eq!((code, &report["valid"]), (0, &json!(true)));
    let (code, text, _) = say(&dir, &[all[0], all[2]]);
    assert!(code == 0 && text.contains("[Service]"), "{text}");
    assert!(!dir.0.join("xdg").exists(), "no state directory, so nothing was started");
}

/// A path is read from where the command was given, although masscan itself is run elsewhere.
#[test]
fn a_masscan_may_be_named_by_a_relative_path() {
    let dir = Dir::new();
    std::os::unix::fs::symlink(real(), dir.0.join("mine")).unwrap();
    let mut command = program(&dir, &["--api", "--masscan", "./mine", "--check-server-config"]);
    let said = command.current_dir(&dir.0).output().unwrap();
    let report: Value = serde_json::from_slice(&said.stdout).unwrap();
    assert_eq!(report["worker"]["available"], true, "{report}");
}

/// As a checkout is used: `bin/masscand`, from the directory above.
#[test]
fn a_masscand_started_by_a_relative_path_finds_the_masscan_beside_it() {
    let dir = Dir::new();
    let bin = dir.0.join("bin");
    std::fs::create_dir(&bin).unwrap();
    for (name, program) in [("masscand", Path::new(PROGRAM)), ("masscan", &real())] {
        std::os::unix::fs::symlink(program, bin.join(name)).unwrap();
    }
    // Nothing is on the path, so no other masscan can stand in for it.
    let mut command = Command::new("/bin/sh");
    command
        .env("PATH", "")
        .args(["-c", "cd \"$1\" && shift && exec bin/masscand \"$@\"", "sh"])
        .arg(&dir.0);
    command.args(["scan", "plan", "10.0.0.0/30", "-p80", "--offline", "--state-dir", "state"]);
    let Output { status, stdout, stderr } = command.output().unwrap();
    assert!(status.success(), "{}", String::from_utf8_lossy(&stderr));
    assert!(String::from_utf8_lossy(&stdout).contains("\"admitted\": true"));
}

#[test]
fn the_command_line_counts_more_than_the_file_and_the_file_more_than_the_default() {
    let dir = Dir::new();
    let masscan = real();
    let file = write(
        &dir,
        "server.yaml",
        &format!(
            "api: true\nwebmcp: true\nlisten: 127.0.0.1:0\nmax-jobs: 7\nmax-rate: 250.5\n\
             allow: [10.0.0.0/24, 10.0.1.0/24]\nstate-dir: here/state\nmasscan: {}\n\
             job-defaults:\n  wait: 0\n  rate: 50\n",
            masscan.display()
        ),
    );
    let check = |more: &[&str]| -> Value {
        let mut all = vec!["--server-config", &file, "--check-server-config"];
        all.extend(more);
        let (code, text, err) = say(&dir, &all);
        assert_eq!(code, 0, "{err}");
        serde_json::from_str(&text).unwrap()
    };
    let plain = check(&[]);
    assert_eq!(plain["surfaces"], json!(["api", "webmcp"]));
    let setting = |report: &Value, name: &str| report["settings"][name].clone();
    assert_eq!(setting(&plain, "max-jobs"), json!({"value": 7, "from": "file"}));
    assert_eq!(setting(&plain, "max-rate"), json!({"value": 250.5, "from": "file"}));
    assert_eq!(setting(&plain, "keep-jobs"), json!({"value": 200, "from": "default"}));
    assert_eq!(setting(&plain, "token-file"), json!({"value": null, "from": "not set"}));
    assert_eq!(plain["job-defaults"], json!({"wait": 0, "rate": 50}));
    let state = dir.0.join("here/state");
    assert_eq!(plain["state-dir"], json!(state), "a path counts from the file that names it");
    assert_eq!(
        (&plain["transport"], &plain["worker"]["available"]),
        (&json!("http"), &json!(true))
    );
    let over = check(&["--mcp", "--max-jobs=3", "--allow", "192.0.2.0/24"]);
    assert_eq!(over["surfaces"], json!(["mcp"]), "a selector replaces all those of the file");
    let instead =
        |value: Value| json!({"value": value, "from": "command line", "instead-of": "file"});
    assert_eq!(setting(&over, "max-jobs"), instead(json!(3)));
    let allow = instead(json!(["192.0.2.0/24"]));
    assert_eq!(setting(&over, "allow"), allow, "a list replaces the list");
    assert_ne!(plain["policy"], over["policy"]);
    assert!(!state.exists(), "a check creates nothing");
    // The file alone is enough to start it.
    let s = Service::start(program(&dir, &["--server-config", &file]));
    assert_eq!(s.get("/readyz").json()["surfaces"], json!(["api", "webmcp"]));
    let status = s.get("/api/v1/system/status").json();
    assert_eq!(status["policy"]["max-jobs"], 7);
    assert_eq!(status["policy"]["fingerprint"], plain["policy"]);
    assert_eq!(status["job-defaults"], json!({"wait": 0, "rate": 50}));
    assert!(state.join("jobs").exists());
}

/// What is wrong is named by its place. What stands there may be a secret, and is not repeated.
#[test]
fn a_wrong_file_is_refused_without_repeating_it() {
    let dir = Dir::new();
    for (text, wants) in [
        ("api: [", vec!["not YAML, line "]),
        ("rate = 100\nrange = 10.0.0.0/8\n", vec!["-c of a scan"]),
        ("", vec!["-c of a scan"]),
        ("api: yes please\n", vec!["api: "]),
        ("max-jobs: hunter2-hunter2\n", vec!["max-jobs: "]),
        ("max-jobs: 0\n", vec!["max-jobs: "]),
        ("bearer: hunter2-hunter2\n", vec!["bearer"]),
        ("systemd-unit: user\n", vec!["systemd-unit"]),
        ("job-defaults: {range: [10.0.0.0/8]}\n", vec!["job-defaults: ", "range"]),
        ("job-defaults: {includefile: hunter2-hunter2}\n", vec!["job-defaults: "]),
        ("job-defaults: {rate: hunter2-hunter2}\n", vec!["job-defaults/rate: "]),
        ("job-defaults: {rate: 1001}\n", vec!["job-defaults/rate: above --max-rate"]),
        ("job-defaults: {http-cookie: [hunter2-hunter2]}\n", vec!["job-defaults: "]),
        ("job-defaults: {http-payload: hunter2-hunter2}\n", vec!["job-defaults: "]),
    ] {
        let file = write(&dir, "server.yaml", text);
        for mode in [&["--check-server-config"][..], &[], &["--systemd-unit=user"]] {
            let mut args = vec!["--api", "--server-config", &file];
            args.extend(mode);
            let (code, said) = refusal(&dir, &args);
            assert_eq!(code, 2, "{text}: {said}");
            assert!(wants.iter().all(|w| said.contains(w)), "{text}: {said}");
            assert!(!said.contains("hunter2"), "{said}");
        }
    }
}

/// The file's schema is the contract's, so a new setting or option is in it without being written.
#[test]
fn the_file_takes_every_setting_and_no_option_that_would_aim_a_scan() {
    let c = Contract::get();
    let schema = config_schema(c);
    let keys = schema["properties"].as_object().unwrap();
    for s in &c.switches {
        assert_eq!(keys.contains_key(&s.name), s.role != Role::Start, "{}", s.name);
    }
    let options = schema["properties"]["job-defaults"]["properties"].as_object().unwrap();
    for o in &c.options {
        let open = !o.secret && !o.credential && o.reach != Use::Content;
        let may = o.is_input() && open && o.group != "targets";
        assert_eq!(options.contains_key(&o.name), may, "{}", o.name);
    }
    assert!(options.contains_key("rate"));
    // Whatever aims a scan, and whatever a caller may put a login into.
    for aims_or_tells in [
        "range",
        "redis-pwd",
        "http-cookie",
        "http-header",
        "http-payload",
        "http-url",
        "hello-string",
        "hello-file",
        "script",
    ] {
        assert!(c.option(aims_or_tells).is_some(), "{aims_or_tells} is an option");
        assert!(!options.contains_key(aims_or_tells), "{aims_or_tells}");
    }
    // The names a scan and a service share, read as masscan reads them, are known and written down.
    let plain = |name: &str| name.replace(['-', '_', '.'], "").to_lowercase();
    let scan = c.options.iter().filter(|o| o.group != "surfaces");
    let scan: Vec<String> =
        scan.flat_map(|o| o.aliases.iter().chain([&o.name])).map(|n| plain(n)).collect();
    let both = c.switches.iter().filter(|s| scan.contains(&plain(&s.name)));
    assert_eq!(both.map(|s| s.name.as_str()).collect::<Vec<_>>(), ["max-rate"]);
    let page = std::fs::read_to_string(root().join("docs/surfaces/operate.md")).unwrap();
    assert!(page.contains("`max-rate`") && page.contains("alias"), "operate.md explains it");
}

/// The operator's habits fill in what a caller leaves out, and limit nobody.
#[test]
fn job_defaults_reach_a_scan_and_nothing_else() {
    let dir = Dir::new();
    let file = write(&dir, "server.yaml", "job-defaults: {rate: 50, wait: 0, retries: 2}\n");
    let s = Service::new(&dir, &["--api", "--server-config", &file]);
    let to = |s: &Service, path: &str, body: &str| {
        let answer = fetch(&s.url, &format!("POST /api/v1/{path}"), &[], body);
        assert!(answer.status < 300, "{answer:?}");
        answer.json()
    };
    let post = |path: &str, body: &str| to(&s, path, body);
    let scan = r#"{"range":["10.0.0.0/30"],"ports":"80","offline":true}"#;
    assert_eq!(post("scans/plan", scan)["rate"], json!(50.0));
    let own = scan.replace("true", "true,\"rate\":80");
    assert_eq!(post("scans/plan", &own)["rate"], json!(80.0), "the caller's word counts");
    let job = post("scans/run", scan)["job"].clone();
    assert_eq!(job["plan"]["probes"], "12", "four addresses, each asked again twice: {job}");
    post("targets/cidr", r#"{"range":["10.0.0.0/30"]}"#);
    let echo = post("config/echo", scan).to_string();
    assert!(!echo.contains("retries = 2"), "an answer about a configuration is about that one");
    // A key stands for what its caller said. New defaults do not make that another request.
    let keyed = scan.replace("true", "true,\"idempotency-key\":\"once\"");
    let first = post("scans", &keyed)["id"].clone();
    assert_eq!(post("scans", &keyed)["id"], first);
    drop(s);
    write(&dir, "server.yaml", "job-defaults: {rate: 60, wait: 0}\n");
    let s = Service::new(&dir, &["--api", "--server-config", &file]);
    assert_eq!(to(&s, "scans", &keyed)["id"], first, "also after a restart");
    drop(s);
    // Also when the same scan would be refused now. Whoever lost the answer must not read that
    // nothing ran.
    let s = Service::new(&dir, &["--api", "--max-packets=1"]);
    assert_eq!(to(&s, "scans", &keyed)["id"], first, "also under a smaller budget");
    let other = keyed.replace("once", "twice");
    let refused = fetch(&s.url, "POST /api/v1/scans", &[], &other);
    assert_eq!((refused.status, refused.code().as_str()), (403, "scope_denied"));
    drop(s);
    // The ceiling on the rate is for what transmits, so a default that never does may be above it.
    write(&dir, "server.yaml", "job-defaults: {offline: true, rate: 100000, wait: 0}\n");
    let s = Service::new(&dir, &["--api", "--server-config", &file]);
    let plan = to(&s, "scans/plan", r#"{"range":["10.0.0.0/30"],"ports":"80"}"#);
    assert_eq!((&plan["transmits"], &plan["rate"]), (&json!(false), &json!(100_000.0)));
}

#[test]
fn stdio_is_for_one_client_and_speaks_nothing_but_mcp() {
    let dir = Dir::new();
    let masscan = real();
    let own = ["--mcp", "--mcp-transport=stdio"];
    let mut child = program(&dir, &own)
        .args(["--masscan", masscan.to_str().unwrap()])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let ask = [
        json!({"jsonrpc": "2.0", "id": 1, "method": "ping"}),
        json!({"jsonrpc": "2.0", "id": 2, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "0"}}}),
        json!({"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "masscan_system_status", "arguments": {}}}),
    ];
    let mut stdin = child.stdin.take().unwrap();
    ask.iter().for_each(|m| writeln!(stdin, "{m}").unwrap());
    drop(stdin);
    let mut text = String::new();
    child.stdout.take().unwrap().read_to_string(&mut text).unwrap();
    assert!(child.wait().unwrap().success());
    let mut answers: Vec<Value> = text.lines().map(|l| serde_json::from_str(l).unwrap()).collect();
    answers.sort_by_key(|a| a["id"].as_u64());
    assert_eq!(answers.len(), 3, "nothing else on standard output: {text}");
    assert_eq!(answers[0]["result"], json!({}));
    let service = &answers[2]["result"]["structuredContent"]["service"];
    assert_eq!(service["surfaces"], json!(["mcp"]));
    assert_eq!((&service["transport"], &service["address"]), (&json!("stdio"), &Value::Null));
    let token = write(&dir, "token", TOKEN);
    let file = write(&dir, "server.yaml", "listen: 127.0.0.1:0\n");
    for (more, why) in [
        (vec!["--api"], "leave out --api"),
        (vec!["--webmcp", "--api"], "leave out --api, --webmcp"),
        (vec!["--listen", "127.0.0.1:0"], "leave out --listen"),
        (vec!["--public-host", "x"], "leave out --public-host"),
        (vec!["--token-file", &token], "leave out --token-file"),
        (vec!["--systemd-unit=user"], "leave out --systemd-unit"),
        (vec!["--server-config", &file], "leave out --listen"),
    ] {
        let (code, said) = refusal(&dir, &[&own[..], &more].concat());
        assert!(code == 2 && said.contains(why), "{more:?}: {said}");
    }
    let (code, said) = refusal(&dir, &["--api", "--mcp-transport=stdio"]);
    assert!(code == 2 && said.contains("add --mcp"), "{said}");
    let (code, text, _) = say(&dir, &[&own[..], &["--check-server-config"]].concat());
    assert!(code == 0 && text.contains("\"transport\": \"stdio\""), "{text}");
}

/// Ready is about this server. Whether a scan could transmit is said apart, and is not hidden.
#[test]
fn readiness_says_what_is_missing_and_nothing_private() {
    let dir = Dir::new();
    let broken = Service::new(&dir, &["--api", "--masscan", "/no/such", "--allow", "10.9.8.0/24"]);
    let ready = broken.get("/readyz");
    assert_eq!(ready.status, 503);
    assert_eq!(ready.json()["checks"]["named-masscan"], false);
    assert_eq!(ready.json()["scans"]["masscan"], false);
    assert_eq!(broken.get("/healthz").status, 200, "it lives, and can say what is wrong");
    for private in ["/no/such", "10.9.8", dir.0.to_str().unwrap()] {
        assert!(!ready.body.contains(private), "{ready:?}");
    }
    let worker = broken.get("/api/v1/system/status").json()["worker"].clone();
    assert_eq!((&worker["available"], &worker["required"]), (&json!(false), &json!(true)));
    assert!(worker["reason"].as_str().unwrap().contains("/no/such"));
    let (code, said) = refusal(&dir, &["--api", "--masscan", "/no/such", "--check-server-config"]);
    assert!(code == 6 && said.contains("/no/such"), "{code} {said}");
    // It worked at the start and is gone now. That is not hidden behind the start's answer.
    let dir = Dir::new();
    let mine = dir.0.join("mine");
    std::os::unix::fs::symlink(real(), &mine).unwrap();
    let named = Service::new(&dir, &["--api", "--masscan", mine.to_str().unwrap()]);
    assert_eq!(named.get("/readyz").status, 200);
    std::fs::remove_file(&mine).unwrap();
    let ready = named.get("/readyz");
    assert_eq!((ready.status, &ready.json()["scans"]["masscan"]), (503, &json!(false)));
    let status = named.get("/api/v1/system/status").json();
    let why = |value: &Value| value.as_str().is_some_and(|text| text.ends_with("mine is gone"));
    assert!(why(&status["worker"]["reason"]) && why(&status["missing"][0]), "{status}");
    assert_eq!((&status["ready"], &status["masscan"]), (&json!(false), &json!(null)));
    let operations = named.get("/api/v1/contract/operations").json()["operations"].clone();
    let blocked = |id: &str| -> Value {
        let operations = operations.as_array().unwrap_or_else(|| panic!("{operations}"));
        operations.iter().find(|o| o["id"] == id).unwrap()["blocked"].clone()
    };
    assert!(why(&blocked("scan.run")) && blocked("jobs.list").is_null(), "{operations}");
    let refused = fetch(&named.url, "POST /api/v1/scans", &[], SHORT);
    assert_eq!((refused.status, refused.code().as_str()), (503, "prerequisite_missing"));
    // Not named, it is only missing: the server plans nothing, and still answers.
    let dir = Dir::new();
    let mut command = program(&dir, &["--api", "--listen", "127.0.0.1:0"]);
    command.env("PATH", "/no/such");
    let mut s = Service::start(command);
    let ready = s.get("/readyz");
    assert_eq!((ready.status, &ready.json()["scans"]["masscan"]), (200, &json!(false)));
    let said: Vec<String> = s.out.by_ref().lines().take(4).map(Result::unwrap).collect();
    assert!(said.iter().any(|l| l.contains("masscan is not available")), "{said:?}");
    assert!(said.iter().any(|l| l.contains("no --allow")), "{said:?}");
}

/// The supervisor hears when it is ready and when it stops. A scan cannot speak in its place.
#[test]
fn the_service_manager_is_told_and_masscan_cannot_tell_it_anything() {
    let dir = Dir::new();
    let path = dir.0.join("n");
    let supervisor = UnixDatagram::bind(&path).unwrap();
    supervisor.set_read_timeout(Some(Duration::from_secs(20))).unwrap();
    let hear = || {
        let mut held = [0u8; 64];
        let length = supervisor.recv(&mut held).unwrap();
        String::from_utf8(held[..length].to_vec()).unwrap()
    };
    let seen = dir.0.join("seen");
    let fake = dir.fake(&format!("env > {}; exit 0", seen.display()));
    let mut command = program(&dir, &["--api", "--listen=127.0.0.1:0", "--masscan"]);
    command.arg(&fake).env("NOTIFY_SOCKET", &path);
    let mut s = Service::start(command);
    assert_eq!(hear(), "READY=1");
    assert_eq!(s.get("/readyz").status, 200, "ready means that it answers");
    fetch(&s.url, "POST /api/v1/scans/run", &[], SCAN);
    let environment = std::fs::read_to_string(&seen).unwrap();
    assert!(!environment.contains("NOTIFY_SOCKET"), "{environment}");
    assert_eq!(s.stop("-TERM").0, Some(0));
    assert_eq!(hear(), "STOPPING=1");
    // Nobody there to hear it is not a reason to stop, and neither is nobody who asked.
    let mut command = program(&dir, &["--api", "--listen=127.0.0.1:0", "--masscan"]);
    command.arg(&fake).env("NOTIFY_SOCKET", dir.0.join("nobody")).stderr(Stdio::null());
    assert_eq!(Service::start(command).get("/healthz").status, 200);
    assert!(notify(None, "READY=1").is_ok());
}

/// Linux also has sockets that are a name and no file. systemd writes them down with an `@`.
#[cfg(target_os = "linux")]
#[test]
fn the_service_manager_may_listen_under_a_name_alone() {
    use std::os::linux::net::SocketAddrExt;
    let name = format!("masscand-test-{}", masscand::jobs::random_hex(6));
    let address = std::os::unix::net::SocketAddr::from_abstract_name(&name).unwrap();
    let manager = UnixDatagram::bind_addr(&address).unwrap();
    manager.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
    notify(Some(format!("@{name}").as_ref()), "READY=1").unwrap();
    let mut heard = [0; 16];
    let length = manager.recv(&mut heard).unwrap();
    assert_eq!(&heard[..length], b"READY=1");
    drop(manager);
    assert!(notify(Some(format!("@{name}").as_ref()), "READY=1").is_err(), "and nobody is told");
}

/// A stop keeps what was found, says why each job ended, and a later start begins none of them.
#[test]
fn a_stopped_service_comes_back_with_its_jobs_and_starts_none() {
    for signal in ["-TERM", "-INT", "-HUP"] {
        let dir = Dir::new();
        let mut s = Service::new(&dir, &["--api", "--max-jobs=1"]);
        let running = s.scan();
        // Only a masscan that has begun to send has a place to write down.
        let sent = || s.job(&running)["progress"]["sent"].as_u64() > Some(0);
        eventually("the first probe is sent", sent);
        let waiting = fetch(&s.url, "POST /api/v1/scans", &[], SCAN).json()["id"].clone();
        let waiting = waiting.as_str().unwrap().to_owned();
        let state = dir.0.join("xdg/masscand");
        assert_eq!(processes(&state), 1);
        let (code, took) = s.stop(signal);
        assert!(code == Some(0) && took < Duration::from_secs(10), "{signal}: {code:?} {took:?}");
        assert_eq!(processes(&state), 0, "{signal}: no masscan is left");
        let again = Service::new(&dir, &["--api"]);
        for (id, reason) in [
            (&running, "the server was stopped"),
            (&waiting, "the server was stopped before it started"),
        ] {
            let job = again.job(id);
            assert_eq!((&job["state"], &job["reason"]), (&json!("interrupted"), &json!(reason)));
        }
        assert_eq!(again.job(&running)["resumable"], true, "going on is for someone to ask");
        assert_eq!(processes(&state), 0, "and nobody did");
    }
}

/// `nohup` starts a program with the hangup ignored, so that it outlives its terminal.
#[test]
fn a_service_started_to_outlive_its_terminal_does() {
    let dir = Dir::new();
    let mut command = Command::new("sh");
    command.args(["-c", "trap '' HUP; exec \"$@\"", "sh", PROGRAM, "--api"]);
    command.args(["--listen=127.0.0.1:0", "--state-dir"]).arg(dir.0.join("state"));
    let mut s = Service::start(command);
    s.signal("-HUP");
    // A signal that is listened to ends an idle service within milliseconds.
    std::thread::sleep(Duration::from_millis(300));
    assert_eq!(s.get("/readyz").status, 200, "it goes on");
    assert_eq!(s.stop("-TERM").0, Some(0), "and still hears the others");
}

/// A masscan that does not listen is ended with the service, in the time the operator gave.
#[test]
fn the_deadline_holds_and_so_does_a_second_signal() {
    let dir = Dir::new();
    let deaf = dir.fake("trap '' INT TERM; while :; do sleep 1; done");
    let start = |timeout: &str| {
        let mut command = program(&dir, &["--api", "--listen=127.0.0.1:0", "--masscan"]);
        command.arg(&deaf).args(["--shutdown-timeout", timeout]).stderr(Stdio::null());
        Service::start(command)
    };
    let mut s = start("3");
    s.scan();
    let (code, took) = s.stop("-TERM");
    assert!(code == Some(1) && took < Duration::from_secs(6), "{code:?} after {took:?}");
    eventually("the masscan ended", || processes(&deaf) == 0);
    let mut s = start("600");
    s.scan();
    s.signal("-TERM");
    eventually("it stops", || s.get("/readyz").status == 503);
    let late = fetch(&s.url, "POST /api/v1/scans", &[], SCAN);
    assert_eq!((late.status, late.code().as_str()), (503, "prerequisite_missing"));
    let (code, took) = s.stop("-TERM");
    assert!(code == Some(1) && took < Duration::from_secs(4), "{code:?} after {took:?}");
    eventually("the masscan ended", || processes(&deaf) == 0);
}

/// The value of every `key=` in a unit.
fn lines(unit: &str, key: &str) -> Vec<String> {
    unit.lines().filter_map(|l| l.strip_prefix(&format!("{key}="))).map(str::to_owned).collect()
}

fn unit(dir: &Dir, args: &[&str]) -> (String, String) {
    let (code, text, notes) = say(dir, args);
    assert_eq!(code, 0, "{notes}");
    (text, notes)
}

#[test]
fn a_unit_starts_what_it_was_printed_for() {
    let dir = Dir::new();
    let file = write(&dir, "server.yaml", "max-jobs: 3\nshutdown-timeout: 25\n");
    let token = write(&dir, "token", TOKEN);
    let masscan = real();
    let base = [
        "--webmcp",
        "--api",
        "--listen=127.0.0.1:9090",
        "--allow",
        "10.0.0.0/8",
        "--allow",
        "192.0.2.0/24",
        "--server-config",
        &file,
        "--token-file",
        &token,
        "--masscan",
        masscan.to_str().unwrap(),
    ];
    let (user, _) = unit(&dir, &[&base[..], &["--systemd-unit=user"]].concat());
    let state = dir.0.join("xdg/masscand");
    let exec = lines(&user, "ExecStart");
    let program = std::fs::canonicalize(PROGRAM).unwrap();
    let want = format!(
        ":{} --api --webmcp --server-config={file} --shutdown-timeout=25 --listen=127.0.0.1:9090 \
         --allow=10.0.0.0/8 --allow=192.0.2.0/24 --masscan={} --state-dir={} --token-file={token}",
        program.display(),
        masscan.display(),
        state.display()
    );
    assert_eq!(exec, [want.replace(&*program.display().to_string(), PROGRAM)]);
    for (key, value) in [
        ("Type", "notify"),
        ("NotifyAccess", "main"),
        ("Restart", "on-failure"),
        ("RestartPreventExitStatus", "2 3"),
        ("KillMode", "mixed"),
        ("TimeoutStopSec", "35"),
        ("WantedBy", "default.target"),
        ("RestartSec", "5"),
        ("StartLimitBurst", "20"),
        ("StartLimitIntervalSec", "180"),
    ] {
        assert_eq!(lines(&user, key), [value], "{key}");
    }
    // What a user's own manager could not do, or would do to the wrong account.
    for key in ["User", "CapabilityBoundingSet", "ProtectSystem", "LoadCredential", "After"] {
        assert_eq!(lines(&user, key), Vec::<String>::new(), "{key}");
    }
    let (system, notes) = unit(&dir, &[&base[..], &["--systemd-unit=system"]].concat());
    let exec = lines(&system, "ExecStart").remove(0);
    assert!(exec.contains("--state-dir=/var/lib/masscand"), "{exec}");
    assert!(exec.ends_with("--token-file=%d/token"), "{exec}");
    assert_eq!(lines(&system, "LoadCredential"), [format!("token:{token}")]);
    for (key, value) in [
        ("User", "masscand"),
        ("StateDirectory", "masscand"),
        ("StateDirectoryMode", "0700"),
        ("CapabilityBoundingSet", "CAP_NET_RAW CAP_NET_ADMIN"),
        ("NoNewPrivileges", "no"),
        ("ProtectSystem", "strict"),
        ("After", "network.target"),
        ("WantedBy", "multi-user.target"),
    ] {
        assert_eq!(lines(&system, key), [value], "{key}");
    }
    assert!(notes.contains(&file), "who installs it is told who reads the file: {notes}");
    for text in [&user, &system, &notes] {
        assert!(!text.contains(TOKEN), "a unit names the token's file, never the token");
        assert!(!text.contains("systemd-unit=") && !text.contains('~'), "{text}");
    }
    assert!(!state.exists(), "printing a unit creates nothing");
}

/// What the file decides is not written into the unit, where it would win over the file for good.
#[test]
fn a_unit_leaves_to_the_file_what_the_file_says() {
    let dir = Dir::new();
    let file = write(&dir, "server.yaml", "api: true\nwebmcp: true\nmax-jobs: 3\n");
    let (text, _) = unit(&dir, &["--server-config", &file, "--systemd-unit=user"]);
    let exec = lines(&text, "ExecStart").remove(0);
    let args: Vec<&str> = exec.split(' ').skip(1).collect();
    let state = format!("--state-dir={}", dir.0.join("xdg/masscand").display());
    let config = format!("--server-config={file}");
    assert_eq!(args, [&config, "--shutdown-timeout=10", &state]);
    assert_eq!(lines(&text, "Description"), ["masscan as a service"]);
    // So the very same arguments serve something else once the file says so.
    let check = [&args[..], &["--check-server-config"]].concat();
    let serves = || -> Value {
        let (code, said, err) = say(&dir, &check);
        assert_eq!(code, 0, "{err}");
        serde_json::from_str::<Value>(&said).unwrap()["surfaces"].clone()
    };
    assert_eq!(serves(), json!(["api", "webmcp"]));
    write(&dir, "server.yaml", "mcp: true\n");
    assert_eq!(serves(), json!(["mcp"]));
    let mut command = program(&dir, &args);
    command.args(["--listen=127.0.0.1:0"]);
    assert_eq!(Service::start(command).get("/readyz").json()["surfaces"], json!(["mcp"]));
}

/// A restart is enough for what the file says, except for the settings that systemd acts on too.
/// The page for operators names them, and these are all of them.
#[test]
fn the_settings_that_need_a_new_unit_are_the_documented_ones() {
    let dir = Dir::new();
    write(&dir, "first", TOKEN);
    write(&dir, "second", TOKEN);
    let mut pairs: Vec<(&str, &str, &str)> = vec![
        ("listen", "127.0.0.1:8080", "127.0.0.1:80"),
        ("listen", "127.0.0.1:8080", "0.0.0.0:8080"),
        ("masscan", "/usr/libexec/masscan/masscan", "/home/someone/masscan"),
        ("state-dir", "/srv/one", "/srv/two"),
        ("token-file", "first", "second"),
        ("shutdown-timeout", "10", "20"),
        ("allow", "[10.0.0.0/24]", "[10.0.0.0/8]"),
        ("public-host", "[one.example]", "[two.example]"),
        ("allow-scripts", "false", "true"),
    ];
    let numbers =
        ["max-rate", "max-packets", "max-duration", "max-jobs", "max-output", "keep-jobs"];
    pairs.extend(numbers.map(|name| (name, "5", "6")));
    let settings = Contract::get().switches.iter().filter(|s| s.role == Role::Setting);
    let settings: BTreeSet<&str> = settings.map(|s| s.name.as_str()).collect();
    let tried: BTreeSet<&str> = pairs.iter().map(|(name, ..)| *name).collect();
    assert_eq!(settings, tried, "each setting of the file is tried");
    let mut followed = BTreeSet::new();
    for (name, one, other) in pairs {
        let print = |value: &str| {
            let token = if name == "token-file" { "" } else { "token-file: first\n" };
            let file = write(&dir, "server.yaml", &format!("{name}: {value}\n{token}"));
            // The notes as well: where this very program lies in a home or a temporary directory,
            // as on CI, the unit opens those anyway, and only the notes tell one path from another.
            unit(&dir, &["--api", "--systemd-unit=system", "--server-config", &file])
        };
        if print(one) != print(other) {
            followed.insert(name);
        }
    }
    let page = std::fs::read_to_string(root().join("docs/surfaces/service.md")).unwrap();
    let said = page.split("because systemd acts on them too:").nth(1).expect("the page says it");
    let said = said.split('.').next().unwrap();
    let named: BTreeSet<&str> = said.split('`').skip(1).step_by(2).collect();
    assert_eq!(followed, named);
}

/// Away from loopback, in another state directory, and with a program that lies in a home.
#[test]
fn a_unit_fits_what_the_service_needs() {
    let dir = Dir::new();
    let token = write(&dir, "token", TOKEN);
    let (text, notes) = unit(
        &dir,
        &[
            "--api",
            "--listen=0.0.0.0:80",
            "--token-file",
            &token,
            "--systemd-unit=system",
            "--state-dir=/srv/scans",
            "--masscan=/home/someone/masscan",
            "--server-config",
            &write(&dir, "server.yaml", "max-jobs: 1\n"),
        ],
    );
    let (_, both) = unit(
        &dir,
        &["--api", "--systemd-unit=system", "--masscan=/home/a/m", "--state-dir=/home/b/s"],
    );
    for path in ["/home/a/m", "/home/b/s"] {
        assert!(both.contains(&format!("{path} is in a home directory")), "each one: {both}");
    }
    assert_eq!(lines(&text, "After"), ["network-online.target"]);
    assert_eq!(lines(&text, "Wants"), ["network-online.target"]);
    assert_eq!(lines(&text, "ReadWritePaths"), ["/srv/scans"]);
    assert_eq!(lines(&text, "StateDirectory"), Vec::<String>::new());
    assert_eq!(lines(&text, "ProtectHome"), ["read-only"]);
    assert!(notes.contains("/home/someone/masscan is in a home directory"), "{notes}");
    assert!(notes.contains("does not create /srv/scans"), "{notes}");
    assert_eq!(lines(&text, "AmbientCapabilities"), ["CAP_NET_BIND_SERVICE"]);
    let bounds = lines(&text, "CapabilityBoundingSet");
    assert_eq!(bounds, ["CAP_NET_RAW CAP_NET_ADMIN CAP_NET_BIND_SERVICE"]);
    let (text, notes) = unit(&dir, &["--api", "--listen=127.0.0.1:80", "--systemd-unit=user"]);
    assert!(notes.contains("below 1024"), "{notes}");
    assert_eq!(lines(&text, "AmbientCapabilities"), Vec::<String>::new());
    // systemd names its directory only in the way it accepts; /tmp is then not a private one.
    for (state, named, tmp) in [
        ("/var/lib/scans/one", true, "yes"),
        ("/var/lib/a:b", false, "yes"),
        ("/var/lib/a b", false, "yes"),
        ("/var/tmp/scans", false, "no"),
    ] {
        let state = format!("--state-dir={state}");
        let masscan = "--masscan=/usr/libexec/masscan/masscan";
        let (text, _) = unit(&dir, &["--api", "--systemd-unit=system", &state, masscan]);
        assert_eq!(lines(&text, "StateDirectory").len(), usize::from(named), "{state}");
        assert_eq!(lines(&text, "ReadWritePaths").len(), usize::from(!named), "{state}");
        assert!(tmp == "no" || PROGRAM.starts_with("/tmp") || lines(&text, "PrivateTmp") == [tmp]);
        assert!(tmp == "yes" || lines(&text, "PrivateTmp") == [tmp], "{state}");
    }
    // The file names its token from where it stands itself, which is one step up.
    std::fs::create_dir(dir.0.join("conf")).unwrap();
    let file = write(&dir, "conf/server.yaml", "token-file: ../token\n");
    let config = format!("--server-config={file}");
    for (name, setting) in [("state-dir", "--state-dir=/srv/../x"), ("token-file", &config)] {
        let (code, said) = refusal(&dir, &["--api", "--systemd-unit=system", setting]);
        let why = format!("--{name}: a unit takes no path with a step up");
        assert!(code == 2 && said.contains(&why), "{said}");
    }
    let (text, notes) = unit(&dir, &["--mcp", "--systemd-unit=system"]);
    assert!(notes.contains("no masscan beside"), "{notes}");
    assert_eq!(lines(&text, "ExecStart").len(), 1);
}

/// systemd's quoting is not a shell's.
#[test]
fn a_word_of_a_unit_is_quoted_for_systemd() {
    for (plain, quoted) in [
        ("/usr/bin/masscand", "/usr/bin/masscand"),
        ("--listen=[::1]:8080", "--listen=[::1]:8080"),
        ("--allow=10.0.0.0/8", "--allow=10.0.0.0/8"),
        ("", "\"\""),
        ("a b", "\"a b\""),
        ("100%h", "100%%h"),
        ("50% $HOME", "\"50%% $HOME\""),
        ("it's \"it\"", "\"it's \\\"it\\\"\""),
        ("a\\b", "\"a\\\\b\""),
        ("a\nExecStartPre=/bin/evil", "\"a\\nExecStartPre=/bin/evil\""),
        ("tab\there", "\"tab\\x09here\""),
        ("; rm", "\"; rm\""),
        ("účet", "\"účet\""),
    ] {
        assert_eq!(word(plain), quoted, "{plain:?}");
    }
    let dir = Dir::new();
    let odd = dir.0.join("50% of it\nExecStartPre=x");
    std::fs::create_dir(&odd).unwrap();
    let state = format!("--state-dir={}", odd.display());
    let (text, _) = unit(&dir, &["--api", "--systemd-unit=user", &state]);
    assert_eq!(lines(&text, "ExecStartPre"), Vec::<String>::new(), "{text}");
    assert!(text.contains("50%% of it\\nExecStartPre=x"), "{text}");
    // LoadCredential= knows no quoting at all, so such a path is refused there.
    for name in ["tok\nExecStartPre=x", "tok\\"] {
        let token = write(&dir, name, TOKEN);
        let (code, said) =
            refusal(&dir, &["--api", "--token-file", &token, "--systemd-unit=system"]);
        assert!(code == 2 && said.contains("--token-file"), "{said}");
    }
}

/// A unit may name another program, such as the one a package installs, if it is this build.
#[test]
fn another_program_in_a_unit_is_asked_who_it_is() {
    let dir = Dir::new();
    let packaged: PathBuf = dir.0.join("packaged");
    std::os::unix::fs::symlink(PROGRAM, &packaged).unwrap();
    let name = |path: &str| {
        ["--api", "--systemd-unit=user", "--service-executable", path].map(str::to_owned)
    };
    let ask = |path: &str| {
        let args = name(path);
        say(&dir, &args.each_ref().map(String::as_str))
    };
    let (code, text, _) = ask(packaged.to_str().unwrap());
    assert!(code == 0 && text.contains(&format!("ExecStart=:{} ", packaged.display())), "{text}");
    for (path, code) in [("/no/such", 2), ("/bin/echo", 5), ("relative/masscand", 2)] {
        assert_eq!(ask(path).0, code, "{path}");
    }
}

/// masscan hands over by replacing itself: one process, whose end is the service's end.
#[test]
fn masscan_itself_becomes_the_service() {
    let dir = Dir::new();
    let masscan = dir.0.join("masscan");
    std::fs::copy(real(), &masscan).unwrap();
    std::os::unix::fs::symlink(PROGRAM, dir.0.join("masscand")).unwrap();
    let by = |args: &[&str]| {
        let mut c = Command::new(&masscan);
        c.env("PATH", "/usr/bin:/bin").env("XDG_STATE_HOME", dir.0.join("xdg")).args(args);
        c
    };
    for args in [vec!["--api", "--version"], vec!["--version", "--systemd-unit=user"]] {
        assert_eq!(by(&args).output().unwrap().stdout, version().as_bytes(), "{args:?}");
    }
    let mut s = Service::start(by(&["--listen", "127.0.0.1:0", "--webmcp", "--mcp", "--api"]));
    let pid = s.child.id().to_string();
    let ps = Command::new("ps").args(["-o", "args=", "-p", &pid]).output().unwrap();
    let args = String::from_utf8(ps.stdout).unwrap();
    assert!(args.contains("masscand --listen"), "the process that was started serves: {args}");
    assert_eq!(s.get("/readyz").json()["surfaces"], json!(["api", "mcp", "webmcp"]));
    assert_eq!(s.stop("-TERM").0, Some(0));
    assert_eq!(by(&["--api", "10.0.0.0/8"]).output().unwrap().status.code(), Some(2));
    // Without one of these words nothing changed: masscan answers itself, also without a server.
    std::fs::remove_file(dir.0.join("masscand")).unwrap();
    let own = by(&["-p80", "10.0.0.0/30", "--echo"]).output().unwrap();
    assert!(own.status.success() && String::from_utf8_lossy(&own.stdout).contains("rate = "));
    let gone = by(&["-p80", "--mcp"]).output().unwrap();
    assert_eq!(gone.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&gone.stderr).contains("make surfaces"));
}
