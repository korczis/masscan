//! The command line: as a library call, and as the program masscan's front door starts.

mod common;

use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use common::{Dir, Server, TOKEN, policy, real, root, with_token};
use masscand::cli;
use masscand::contract::Contract;
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

async fn run(args: &[&str]) -> (i32, String) {
    let mut out = Vec::new();
    let code = cli::main(args.iter().map(|a| (*a).to_owned()).collect(), &mut out).await;
    (code, String::from_utf8(out).unwrap())
}

/// The same with a masscan and a state directory of its own.
async fn local(dir: &Dir, args: &[&str]) -> (i32, String) {
    let (state, masscan) = (dir.0.join("state"), real());
    let mut all =
        vec!["--state-dir", state.to_str().unwrap(), "--masscan", masscan.to_str().unwrap()];
    all.extend(args);
    run(&all).await
}

fn program(dir: &Dir, args: &[&str]) -> Command {
    let mut c = Command::new(env!("CARGO_BIN_EXE_masscand"));
    c.arg("--state-dir").arg(dir.0.join("state")).arg("--masscan").arg(real()).args(args);
    c
}

/// Starts `masscand serve` and reads where it answers.
fn serve(dir: &Dir, args: &[&str]) -> (Child, String, BufReader<std::process::ChildStdout>) {
    let mut child = program(dir, &["serve", "--listen", "127.0.0.1:0"])
        .args(args)
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut out = BufReader::new(child.stdout.take().unwrap());
    let mut line = String::new();
    out.read_line(&mut line).unwrap();
    let url = line.split_whitespace().find(|w| w.starts_with("http")).unwrap().to_owned();
    (child, url, out)
}

fn signal(child: &Child, name: &str) {
    assert!(Command::new("kill").args([name, &child.id().to_string()]).status().unwrap().success());
}

#[tokio::test(flavor = "multi_thread")]
async fn help_names_every_command_switch_and_option() {
    let (code, text) = run(&["--help"]).await;
    assert_eq!((code, run(&[]).await.1), (0, text.clone()));
    let c = Contract::get();
    assert!(c.operations.iter().all(|o| text.contains(&o.command())));
    assert!(c.switches.iter().all(|s| text.contains(&format!("--{}", s.name))));
    let (_, text) = run(&["scan", "start", "--help"]).await;
    assert!(
        c.options.iter().filter(|o| o.is_input()).all(|o| text.contains(&format!("--{}", o.name))),
        "{text}"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn options_are_written_the_way_masscan_writes_them() {
    let dir = Dir::new();
    let one = local(&dir, &["targets", "list", "10.0.0.0/30", "-p80,U:53", "--seed", "7"]).await;
    assert_eq!(one.0, 0, "{one:?}");
    for same in [
        vec!["targets", "list", "--range", "10.0.0.0/30", "-p", "80,U:53", "--seed=7"],
        vec![
            "targets",
            "list",
            "--json",
            r#"{"range":["10.0.0.0/30"],"ports":"80,U:53","seed":7}"#,
        ],
    ] {
        assert_eq!(local(&dir, &same).await, one, "{same:?}");
    }
    let udp = local(&dir, &["targets", "list", "10.0.0.1", "-sU", "-p53", "-vv", "-v"]).await;
    assert!(udp.0 == 0 && udp.1.contains("\"udp\""), "{udp:?}");
    let (_, text) = local(
        &dir,
        &[
            "config",
            "echo",
            "10.0.0.0/30",
            "--banners",
            "--rate",
            "50",
            "--adapter",
            "eth0",
            "--all",
        ],
    )
    .await;
    assert!(text.contains("rate =") && text.contains("banners = true"), "{text}");
}

/// `--top-ports` takes a number or stands alone for masscan's own twenty; both as in masscan.
#[tokio::test(flavor = "multi_thread")]
async fn a_switch_with_an_optional_number_may_stand_alone() {
    let dir = Dir::new();
    for (words, probes) in [
        (vec!["--top-ports", "5"], "5"),
        (vec!["--top-ports=7"], "7"),
        (vec!["--top-ports"], "20"),
        (vec!["--top-ports", "--rate", "50"], "20"),
    ] {
        let all = [vec!["scan", "plan", "10.0.0.1"], words.clone()].concat();
        let (code, text) = local(&dir, &all).await;
        let plan: Value = serde_json::from_str(&text).unwrap();
        assert_eq!((code, &plan["probes"]), (0, &json!(probes)), "{words:?}: {text}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn an_option_that_is_a_file_is_read() {
    let dir = Dir::new();
    let file = |name: &str, text: &str| -> String {
        std::fs::write(dir.0.join(name), text).unwrap();
        dir.0.join(name).to_str().unwrap().to_owned()
    };
    let skip = file("skip", "10.0.0.2\n");
    let (code, text) =
        local(&dir, &["targets", "cidr", "10.0.0.0/30", "--excludefile", &skip]).await;
    assert_eq!((code, text.contains("10.0.0.0/31")), (0, true), "{text}");
    let scan = file("scan", "not a scan");
    assert_eq!(local(&dir, &["results", "convert", "--data", &scan]).await.0, 2);
    assert_eq!(local(&dir, &["results", "convert", "--data", "/no/such"]).await.0, 2);
    let payload = file("payload", "GET");
    let binary = Contract::get()
        .options
        .iter()
        .find(|o| o.content.is_some() && o.encode == Some(masscand::contract::Encode::Value));
    if let Some(o) = binary {
        let name = format!("--{}", o.name);
        assert_ne!(local(&dir, &["config", "echo", "10.0.0.0/30", &name, &payload]).await.0, 6);
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn what_the_command_line_does_not_know_is_refused() {
    let dir = Dir::new();
    let ended = dir.0.join("short");
    std::fs::write(&ended, "short").unwrap();
    for args in [
        vec!["scan", "fly"],
        vec!["scan"],
        vec!["targets", "cidr", "--bogus"],
        vec!["targets", "cidr", "--echo"],
        vec!["targets", "cidr", "-Z"],
        vec!["targets", "cidr", "10.0.0.1", "-sT"],
        vec!["targets", "cidr", "--exclude", "over there"],
        vec!["targets", "cidr", "--rate"],
        vec!["targets", "cidr", "--rate", "fast", "10.0.0.1"],
        vec!["targets", "cidr", "--json", "{"],
        vec!["targets", "cidr", "--exclude-ports"],
        vec!["jobs", "list", "10.0.0.1"],
        vec!["serve", "--bogus"],
        vec!["generate", "--bogus"],
        vec!["--allow"],
        vec!["--allow", "x", "jobs", "list"],
        vec!["--max-jobs", "many", "jobs", "list"],
        vec!["--token-file", "/no/such", "jobs", "list"],
        vec!["--token-file", ended.to_str().unwrap(), "jobs", "list"],
        vec!["serve", "--listen", "nowhere"],
        vec!["serve", "--listen", "0.0.0.0:0"],
    ] {
        assert_eq!(local(&dir, &args).await.0, 2, "{args:?}");
    }
    assert_eq!(
        local(&dir, &["scan", "start", "10.0.0.0/30", "-p80", "--offline"]).await.0,
        5,
        "a job needs a server"
    );
    assert_eq!(local(&dir, &["jobs", "get", "--job", "20200101000000-000000000000"]).await.0, 4);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_stream_prints_a_line_per_event() {
    let dir = Dir::new();
    let (code, text) = local(
        &dir,
        &["scan", "stream", "10.0.0.0/30", "-p80", "--offline", "--wait", "0", "--allow-scripts"],
    )
    .await;
    assert_eq!(code, 0, "{text}");
    let lines: Vec<Value> = text.lines().map(|l| serde_json::from_str(l).unwrap()).collect();
    assert!(lines.len() > 3 && lines[0]["type"] == "state");
    assert_eq!(lines.last().unwrap()["job"]["state"], "succeeded");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_running_server_is_asked_over_its_api() {
    let s = Server::start(real(), with_token(policy(&[]))).await;
    let url = format!("http://{}/", s.address);
    let token = s.dir.0.join("token");
    std::fs::write(&token, TOKEN).unwrap();
    let ask = async |args: &[&str]| {
        let mut all = args.to_vec();
        all.extend(["--server", &url, "--token-file", token.to_str().unwrap()]);
        run(&all).await
    };
    let (code, job) =
        ask(&["scan", "start", "10.0.0.0/30", "-p80", "--offline", "--wait", "0"]).await;
    assert_eq!(code, 0, "{job}");
    let job: Value = serde_json::from_str(&job).unwrap();
    let id = job["id"].as_str().unwrap();
    assert_eq!(job["caller"], "cli");
    let (_, text) = ask(&["jobs", "stream", "--job", id]).await;
    assert_eq!(
        serde_json::from_str::<Value>(text.lines().last().unwrap()).unwrap()["job"]["state"],
        "succeeded"
    );
    assert_eq!(ask(&["jobs", "list", "--limit", "1"]).await.0, 0);
    assert_eq!(ask(&["jobs", "delete", "--job", id]).await.0, 0);
    assert_eq!(
        ask(&["jobs", "get", "--job", id]).await.0,
        4,
        "the server's refusal keeps its exit status"
    );
    assert_eq!(ask(&["scan", "run", "10.0.0.0/30", "-p80"]).await.0, 3);
    assert_eq!(run(&["jobs", "list", "--server", &url]).await.0, 3, "without the token");
    assert_eq!(run(&["jobs", "list", "--server", "http://127.0.0.1:1"]).await.0, 6);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_locked_state_directory_leads_to_its_server() {
    let dir = Dir::new();
    let (mut child, url, _out) = serve(&dir, &["--allow", "10.0.0.0/24"]);
    let (code, text) =
        local(&dir, &["scan", "start", "10.0.0.0/30", "-p80", "--offline", "--wait", "0"]).await;
    assert_eq!(code, 0, "{text}");
    assert!(local(&dir, &["jobs", "list"]).await.1.contains("\"caller\": \"cli\""), "{url}");
    signal(&child, "-TERM");
    assert!(child.wait().unwrap().success(), "a server that is told to stop has not failed");
    std::fs::write(dir.0.join("state/lock"), "").unwrap();
    let held = masscand::jobs::Store::open(&dir.0.join("state"), 1).unwrap();
    assert_eq!(
        local(&dir, &["jobs", "list"]).await.0,
        5,
        "held by something that names no address"
    );
    drop(held);
}

fn scanning(dir: &Dir) -> usize {
    let mark = dir.0.join("state").to_str().unwrap().to_owned();
    let ps = Command::new("ps").args(["-axww", "-o", "command"]).output().unwrap();
    let text = String::from_utf8_lossy(&ps.stdout).into_owned();
    text.lines().filter(|l| l.contains("scan.conf") && l.contains(&mark)).count()
}

fn eventually(what: &str, check: impl Fn() -> bool) {
    let start = Instant::now();
    while !check() {
        assert!(start.elapsed() < Duration::from_secs(20), "never: {what}");
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// masscan is in a process group of its own, so nothing but masscand can end it.
#[tokio::test(flavor = "multi_thread")]
async fn no_scan_outlives_the_server_however_the_server_ends() {
    for (name, graceful) in [("-TERM", true), ("-INT", true), ("-KILL", false)] {
        let dir = Dir::new();
        let (mut child, url, _out) = serve(&dir, &[]);
        let started = run(&[
            "scan",
            "start",
            "10.0.0.0/30",
            "-p80",
            "--offline",
            "--wait",
            "50",
            "--server",
            &url,
        ])
        .await;
        assert_eq!(started.0, 0, "{started:?}");
        eventually("the scan runs", || scanning(&dir) == 1);
        signal(&child, name);
        assert_eq!(child.wait().unwrap().success(), graceful);
        eventually("the scan ended", || scanning(&dir) == 0);
        let (_, jobs) = local(&dir, &["jobs", "list"]).await;
        let state = serde_json::from_str::<Value>(&jobs).unwrap()["jobs"][0]["state"].clone();
        assert_eq!(state, if graceful { "cancelled" } else { "interrupted" }, "{name}");
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn an_interrupted_command_stops_its_scan() {
    let dir = Dir::new();
    let args = ["scan", "run", "10.0.0.0/30", "-p80", "--offline", "--wait", "50"];
    let mut child =
        program(&dir, &args).stdout(Stdio::null()).stderr(Stdio::null()).spawn().unwrap();
    eventually("the scan runs", || scanning(&dir) == 1);
    signal(&child, "-INT");
    assert_eq!(child.wait().unwrap().code(), Some(1));
    assert_eq!(scanning(&dir), 0);
}

#[test]
fn mcp_speaks_over_the_program_s_streams() {
    let dir = Dir::new();
    let mut child =
        program(&dir, &["mcp"]).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(b"{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}\n")
        .unwrap();
    let mut text = String::new();
    child.stdout.take().unwrap().read_to_string(&mut text).unwrap();
    assert_eq!(serde_json::from_str::<Value>(&text).unwrap()["result"], json!({}));
    assert!(child.wait().unwrap().success());
}

#[test]
fn a_server_says_what_it_cannot_do() {
    let dir = Dir::new();
    let mut child = Command::new(env!("CARGO_BIN_EXE_masscand"))
        .args(["serve", "--listen", "127.0.0.1:0", "--masscan", "/no/such", "--state-dir"])
        .arg(dir.0.join("state"))
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let lines = BufReader::new(child.stdout.take().unwrap())
        .lines()
        .take(3)
        .map(Result::unwrap)
        .collect::<Vec<_>>();
    assert!(lines[1].contains("/no/such") && lines[2].contains("no --allow"), "{lines:?}");
    signal(&child, "-TERM");
    child.wait().unwrap();
}

/// Where jobs go and which masscan is used, when no switch says.
#[test]
fn the_defaults_come_from_the_environment() {
    let dir = Dir::new();
    let says = |set: &[(&str, &str)], drop: &[&str]| {
        let mut c = Command::new(env!("CARGO_BIN_EXE_masscand"));
        c.args(["contract", "options", "--name", "rate"]).env_remove("XDG_STATE_HOME");
        drop.iter().for_each(|k| drop_env(&mut c, k));
        c.envs(set.iter().copied()).output().unwrap().status.success()
    };
    let home = dir.0.to_str().unwrap();
    assert!(says(&[("HOME", home)], &[]) && dir.0.join(".local/state/masscand/jobs").exists());
    assert!(says(&[("XDG_STATE_HOME", home)], &[]) && dir.0.join("masscand/jobs").exists());
    assert!(says(&[("TMPDIR", home)], &["HOME"]));
}

fn drop_env(c: &mut Command, name: &str) {
    c.env_remove(name);
}

#[tokio::test(flavor = "multi_thread")]
async fn generated_documents_are_current_and_a_stale_one_is_refused() {
    let repository = root();
    let checked = run(&["generate", "--check", "--root", repository.to_str().unwrap()]).await;
    assert_eq!(checked.0, 0, "run masscand generate");
    let dir = Dir::new();
    let copy = dir.0.to_str().unwrap();
    assert_eq!(run(&["generate", "--check", "--root", copy]).await.0, 1, "missing is stale");
    assert_eq!(run(&["generate", "--root", copy]).await.0, 0);
    assert_eq!(run(&["generate", "--check", "--root", copy]).await.0, 0);
    let api = dir.0.join("docs/generated/openapi.json");
    std::fs::write(&api, std::fs::read_to_string(&api).unwrap().replace("scan.run", "scan.ran"))
        .unwrap();
    assert_eq!(
        run(&["generate", "--check", "--root", copy]).await.0,
        1,
        "a projection that drifted"
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn the_closure_command_compares_with_the_source_it_is_given() {
    let repository = root();
    let (code, text) = run(&["closure", "--root", repository.to_str().unwrap()]).await;
    assert!(code == 0 && text.contains("are in the contract"), "{text}");
    let dir = Dir::new();
    std::fs::create_dir(dir.0.join("src")).unwrap();
    for name in ["main-conf.c", "main-surfaces.c"] {
        let text = std::fs::read_to_string(repository.join("src").join(name)).unwrap();
        std::fs::write(dir.0.join("src").join(name), text.replace("\"max-rate\"", "\"top-rate\""))
            .unwrap();
    }
    assert_eq!(run(&["closure", "--root", dir.0.to_str().unwrap()]).await.0, 1);
    assert_eq!(run(&["closure", "--root", "/no/such"]).await.0, 1);
}

/// `masscan --serve`, `--mcp` and `--call` start the masscand beside masscan.
#[test]
fn masscan_s_own_front_door_leads_here() {
    let dir = Dir::new();
    let (masscan, beside) = (dir.0.join("masscan"), dir.0.join("masscand"));
    std::fs::copy(real(), &masscan).unwrap();
    let call = |args: &[&str]| {
        Command::new(&masscan).args(args).env("PATH", "/usr/bin:/bin").output().unwrap()
    };
    let missing = call(&["--serve"]);
    assert_eq!(missing.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&missing.stderr).contains("make surfaces"));
    std::os::unix::fs::symlink(env!("CARGO_BIN_EXE_masscand"), &beside).unwrap();
    let state = dir.0.join("state");
    let done =
        call(&["--call", "targets", "cidr", "10.0.0.0/30", "--state-dir", state.to_str().unwrap()]);
    let answer: Value = serde_json::from_slice(&done.stdout).unwrap();
    assert_eq!(answer["ranges"], json!(["10.0.0.0/30"]));
    assert_eq!(call(&["--serve", "--bogus"]).status.code(), Some(2));
    assert_eq!(call(&["--mcp", "--bogus"]).status.code(), Some(2));
    assert!(BASE64.encode(b"x").len() == 4);
}
