//! The parts that need no server: names, spans, values, and what masscan's lines mean.

mod common;

use common::Dir;
use masscand::contract::{Contract, scalar};
use masscand::jobs::{Queue, Store, stamp};
use masscand::masscan::{
    complaints, count_ports, decode_port, needs_privilege, part, progress, record, target,
};
use masscand::policy::Span;
use serde_json::{Map, Value, json};
use std::sync::Arc;
use std::time::Duration;

fn object(v: Value) -> Map<String, Value> {
    v.as_object().cloned().unwrap()
}

#[test]
fn spans_read_what_masscan_writes_and_nothing_else() {
    let size = |s: &str| Span::parse(s).unwrap().size();
    assert_eq!(size("10.0.0.1"), 1);
    assert_eq!(size("10.0.0.7/24"), 256);
    assert_eq!(size("0.0.0.0/0"), 1 << 32);
    assert_eq!(size("10.0.0.1-10.0.0.9"), 9);
    assert_eq!(size("[2001:db8::]/64"), 1 << 64);
    assert_eq!(size("::/0"), u128::MAX);
    for bad in [
        "",
        "x",
        "10.0.0.1/33",
        "10.0.0.1/x",
        "10.0.0.9-10.0.0.1",
        "10.0.0.1-::1",
        "::/129",
        "10.0.0.1-x",
    ] {
        assert!(Span::parse(bad).is_err(), "{bad}");
    }
}

#[test]
fn a_scope_covers_only_what_lies_wholly_inside_it() {
    let p = common::policy(&["10.0.0.0/25", "10.0.0.128/25", "2001:db8::/32"]);
    let covers = |s: &str| p.covers(Span::parse(s).unwrap());
    assert!(covers("10.0.0.0/24"), "two ranges cover it together");
    assert!(covers("2001:db8::1"));
    assert!(!covers("10.0.0.0/23"));
    assert!(!covers("9.255.255.255-10.0.0.1"));
    assert!(!covers("::10.0.0.1"), "an IPv6 address is not the IPv4 one with the same number");
    let fault = p.admit(&["10.0.0.1".into(), "10.0.1.1".into(), "junk".into()]).unwrap_err();
    assert_eq!(fault.details, ["10.0.1.1", "junk"]);
    assert!(common::policy(&[]).admit(&[]).is_err(), "no scope admits nothing, not even nothing");
}

#[test]
fn a_whole_family_can_be_allowed() {
    let p = common::policy(&["::/0"]);
    assert!(p.covers(Span::parse("ffff::-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff").unwrap()));
}

#[test]
fn ports_are_decoded_as_masscan_numbers_them() {
    let want = [
        (80, ("tcp", 80)),
        (65589, ("udp", 53)),
        (131_112, ("sctp", 40)),
        (196_610, ("arp", 0)),
        (196_865, ("oproto", 1)),
        (196_608, ("icmp", 0)),
    ];
    want.iter().for_each(|(n, p)| assert_eq!(decode_port(*n), *p));
    assert_eq!(count_ports("80,U:53,S:1-10,O:1,I:8,,"), (14, Some(("tcp", 80))));
    assert_eq!(count_ports("U:53"), (1, Some(("udp", 53))));
    assert_eq!(count_ports(""), (0, None));
}

#[test]
fn a_part_of_a_scan_is_counted_as_masscan_walks_it() {
    for (index, count, shard, adapters, places) in [
        (0, 0, "1/1", 1, 20),
        (0, 6, "", 1, 6),
        (5, 0, "1/1", 1, 15),
        (18, 6, "1/1", 1, 2),
        (0, 0, "2/3", 1, 7),
        (0, 0, "3/3", 1, 6),
        (5, 0, "21/21", 1, 0),
        (0, 0, "1/1", 3, 20),
        (0, 0, "2/2", 2, 10),
    ] {
        let found = part(20, index, count, shard, adapters);
        assert_eq!(found, places, "{index} {count} {shard} {adapters}");
    }
    assert_eq!(part(u128::MAX, 1, 0, "1/1", 1), u128::MAX - 1);
}

#[test]
fn targets_are_read_in_every_form_masscan_prints() {
    let only = ("udp", 53);
    assert_eq!(
        target("10.0.0.1", only).unwrap(),
        json!({"ip": "10.0.0.1", "port": 53, "proto": "udp"})
    );
    assert_eq!(
        target(" 10.0.0.1:80 ", only).unwrap(),
        json!({"ip": "10.0.0.1", "port": 80, "proto": "tcp"})
    );
    assert_eq!(
        target("[2001:db8::1]:443", only).unwrap(),
        json!({"ip": "2001:db8::1", "port": 443, "proto": "tcp"})
    );
    assert_eq!(target("2001:db8::1", only).unwrap()["port"], 53);
    for bad in ["", "hello", "10.0.0.1:x"] {
        assert!(target(bad, only).is_none(), "{bad}");
    }
}

#[test]
fn result_lines_become_records_and_other_lines_do_not() {
    let status = r#"{"ip":"10.0.0.1","timestamp":"1700000000","port":80,"proto":"tcp","rec_type":"status","data":{"status":"open","reason":"syn-ack","ttl":64}}"#;
    assert_eq!(
        record(status).unwrap(),
        json!({"ip": "10.0.0.1", "port": 80, "proto": "tcp", "time": 1_700_000_000, "kind": "status", "status": "open", "reason": "syn-ack", "ttl": 64})
    );
    let banner = r#"{"ip":"10.0.0.1","timestamp":"1700000000","port":80,"proto":"tcp","rec_type":"banner","data":{"service_name":"http","banner":"x"}}"#;
    assert_eq!(record(banner).unwrap()["banner"], "x");
    for bad in [
        "",
        "{}",
        "nonsense",
        &status.replace("status\",\"data", "other\",\"data"),
        &status.replace("ttl", "hop"),
        &status.replace("1700000000", "x"),
    ] {
        assert!(record(bad).is_none(), "{bad}");
    }
}

#[test]
fn status_lines_become_progress() {
    let p = progress(r#"{"state":"*","rate":{"kpps":0.1,"pps":100.5},"progress":{"percent":50,"seconds":1,"found":3,"syn":{"sent":1,"total":3}}}"#).unwrap();
    assert_eq!(
        p,
        json!({"percent": 33.33, "sent": 1, "total": 3, "found": 3, "pps": 100.5, "phase": "running"})
    );
    let p = progress(r#"{"state":"waiting","rate":{},"syn":7}"#).unwrap();
    assert_eq!(
        (&p["sent"], &p["phase"], &p["percent"]),
        (&json!(7), &json!("listening"), &json!(0.0))
    );
    assert!(progress("Scanning 4 hosts").is_none() && progress("{}").is_none());
}

#[test]
fn complaints_are_found_whatever_the_exit_status_says() {
    assert_eq!(
        complaints("ok\nERROR: bad IP address/range: x\r\nCONF: unknown config option: y"),
        ["ERROR: bad IP address/range: x", "CONF: unknown config option: y"]
    );
    assert!(complaints("Starting masscan").is_empty());
    let optional = "pfring: error: dlopen('libpfring.so'): No such file or directory";
    assert!(complaints(optional).is_empty(), "what every verbose run on Linux says");
    assert_eq!(complaints("pfring:'zc:eth1': OPEN ERROR: x").len(), 1, "asked for and not there");
    assert!(
        needs_privilege("FAIL: Permission denied") && !needs_privilege("FAIL: no such adapter")
    );
}

#[test]
fn text_takes_the_type_the_schema_asks_for() {
    let (int, num, flag) =
        (json!({"type": "integer"}), json!({"type": "number"}), json!({"type": "boolean"}));
    assert_eq!(scalar(&int, "7"), 7);
    assert_eq!(scalar(&int, "7.5"), "7.5");
    assert_eq!(scalar(&num, "7.5"), 7.5);
    assert_eq!(scalar(&flag, "YES"), true);
    assert_eq!(scalar(&flag, "off"), false);
    assert_eq!(scalar(&flag, "maybe"), "maybe");
    assert_eq!(
        scalar(&json!({"anyOf": [{"type": "integer"}, {"type": "string"}]}), "forever"),
        "forever"
    );
}

/// Configuration and back: what `prepare` writes, `read_conf` reads, for every option that is not
/// the content of a file.
#[test]
fn every_option_survives_the_way_to_a_configuration_file_and_back() {
    let c = Contract::get();
    let lost: Vec<String> = c
        .options
        .iter()
        .filter(|o| o.is_input() && !o.pseudo)
        .filter_map(|o| {
            let example = common::example(o);
            let prepared = c.prepare(&object(json!({&o.name: example})), "/d").unwrap();
            let (back, skipped) = c.read_conf(&prepared.conf);
            let content = !prepared.files.is_empty();
            let same = if content {
                skipped.len() == prepared.files.len()
            } else {
                back.get(&o.name) == Some(&example)
            };
            (!same).then(|| {
                format!("{}: {example} -> {:?} -> {back:?} {skipped:?}", o.name, prepared.conf)
            })
        })
        .collect();
    assert_eq!(lost, Vec::<String>::new());
}

#[test]
fn options_without_a_configuration_name_become_arguments() {
    let input = object(
        json!({"scan-types": ["udp", "sctp"], "verbosity": 2, "offline": false, "pcap-filename": false}),
    );
    let prepared = Contract::get().prepare(&input, "/d").unwrap();
    assert_eq!(
        (prepared.argv, prepared.conf.as_str()),
        (["-sU", "-sZ", "-v", "-v"].map(str::to_owned).to_vec(), "")
    );
}

#[test]
fn a_value_cannot_smuggle_in_a_line_of_configuration() {
    let c = Contract::get();
    for bad in ["x\nrange = 0.0.0.0/0", " x", "x ", ""] {
        let fault = c.prepare(&object(json!({"http-user-agent": bad})), "/d").unwrap_err();
        assert!(fault.message.contains("control characters"), "{bad:?}");
    }
    let bad = c.prepare(&object(json!({"hello-string": [{"port": 80, "data": "a\nb"}]})), "/d");
    assert!(bad.is_err());
}

#[test]
fn a_configuration_file_says_what_it_left_out_and_why() {
    let text = "# comment\n# rate = 9\n\nrange = 10.0.0.0/30\nrange = 10.0.1.0/30\nincludefile = /etc/passwd\nbogus = 1\nrate = fast\noutput-filename = /etc/x\necho = true\nrandomize-hosts = true\nno equals sign\n";
    let (options, skipped) = Contract::get().read_conf(text);
    assert_eq!(options["range"], json!(["10.0.0.0/30", "10.0.1.0/30"]));
    let names: Vec<&str> = skipped.iter().map(|s| s["name"].as_str().unwrap()).collect();
    assert!(
        ["includefile", "bogus", "rate", "output-filename", "echo"]
            .iter()
            .all(|n| names.contains(n)),
        "{skipped:?}"
    );
    assert!(skipped.iter().all(|s| s["reason"] != ""), "{skipped:?}");
}

#[test]
fn times_are_written_as_dates() {
    assert_eq!(stamp(0), "19700101000000");
    assert_eq!(stamp(951_782_400), "20000229000000");
    assert_eq!(stamp(1_797_605_445), "20261218145045");
}

fn plan() -> Value {
    json!({"ranges": [], "ports": "80", "addresses": "0", "probes": "0", "rate": 1.0, "seconds": 0.0, "transmits": false, "admitted": true, "refusal": null, "fingerprint": "", "policy": ""})
}

#[test]
fn a_store_has_one_owner_and_names_it() {
    let dir = Dir::new();
    let store = Store::open(&dir.0, 10).unwrap();
    store.publish("http://127.0.0.1:1").unwrap();
    let fault = Store::open(&dir.0, 10).err().unwrap();
    assert_eq!((fault.code.name(), fault.details[0].as_str()), ("conflict", "http://127.0.0.1:1"));
    let said = fault.to_string();
    assert!(said.contains("in use by the service at http://127.0.0.1:1; use that one"), "{said}");
    assert_eq!(said.lines().count(), 1, "an address the sentence names is not said twice: {said}");
    drop(store);
    let _silent = Store::open(&dir.0, 10).unwrap();
    let fault = Store::open(&dir.0, 10).err().unwrap();
    assert!(fault.details.is_empty() && fault.message.ends_with("another --state-dir"), "{fault}");
}

fn one_job(store: &Store) -> String {
    let ws = store.workspace().unwrap();
    let (job, _) = store.create(ws, "cli", "scan.start", Default::default(), "", &plan()).unwrap();
    job.change("succeeded", json!({})).unwrap();
    job.id.clone()
}

/// Whoever holds the usual directory next finds what the others left, and nothing stays behind.
#[test]
fn what_a_store_beside_another_leaves_goes_to_the_next_holder() {
    let dir = Dir::new();
    let usual = dir.0.join("masscand");
    let beside = || Store::beside(&usual, 10).unwrap().unwrap();
    let holder = Store::open(&usual, 10).unwrap();
    assert_eq!(holder.other(), None);
    let (ended, running) = (beside(), beside());
    assert_eq!((ended.root(), ended.other()), (&*dir.0.join("masscand-2"), Some(&*usual)));
    let (left, kept) = (one_job(&ended), one_job(&running));
    drop((holder, ended));
    let next = Store::open(&usual, 10).unwrap();
    next.take_over().unwrap();
    assert_eq!(next.get(&left).unwrap().state(), "succeeded");
    assert!(next.get(&left).unwrap().work().starts_with(&usual), "it is kept in the new place");
    assert!(!dir.0.join("masscand-2").exists());
    assert!(next.get(&kept).is_err() && running.get(&kept).is_ok(), "a running one keeps its own");
    drop(next);
    assert_eq!(Store::open(&usual, 10).unwrap().list().len(), 1, "and it is there after a start");
}

/// Its name alone makes no directory masscand's: a service may keep its jobs in masscand-shared,
/// and somebody may have named masscand-2 with --state-dir.
#[test]
fn a_directory_somebody_else_named_is_neither_used_nor_taken() {
    let dir = Dir::new();
    let usual = dir.0.join("masscand");
    let theirs = ["masscand-shared", "masscand-2", "masscand-33"].map(|name| dir.0.join(name));
    let jobs = theirs.clone().map(|root| one_job(&Store::open(&root, 10).unwrap()));
    let holder = Store::open(&usual, 10).unwrap();
    assert_eq!(Store::beside(&usual, 10).unwrap().unwrap().root(), dir.0.join("masscand-3"));
    holder.take_over().unwrap();
    assert!(holder.list().is_empty() && !dir.0.join("masscand-3").exists());
    for (root, job) in theirs.iter().zip(&jobs) {
        assert!(Store::open(root, 10).unwrap().get(job).is_ok(), "{}", root.display());
    }
}

#[test]
fn a_directory_is_removed_only_when_all_its_jobs_were_taken() {
    let dir = Dir::new();
    let usual = dir.0.join("masscand");
    let holder = Store::open(&usual, 10).unwrap();
    let beside = Store::beside(&usual, 10).unwrap().unwrap();
    let (good, torn) = (one_job(&beside), one_job(&beside));
    let root = beside.root().to_owned();
    drop(beside);
    std::fs::write(root.join("jobs").join(&torn).join("job.json"), "{").unwrap();
    holder.take_over().unwrap();
    assert!(holder.get(&good).is_ok() && holder.get(&torn).is_err());
    assert!(root.join("jobs").join(&torn).exists(), "what could not be read is still there");
    // A directory that cannot be opened for another reason is an error, not a reason to go on.
    std::fs::remove_file(root.join("lock")).unwrap();
    holder.take_over().unwrap();
    std::fs::create_dir(root.join("lock")).unwrap();
    assert_eq!(Store::beside(&usual, 10).err().unwrap().code.name(), "internal");
}

#[test]
fn a_person_reads_a_fault_as_a_sentence_with_what_else_is_known_below() {
    let fault = masscand::fault::Fault::invalid("no such port").with(vec!["99999".into()]);
    assert_eq!(fault.to_string(), "masscan: no such port\n  99999");
}

#[test]
fn jobs_survive_their_server_and_one_under_way_is_interrupted() {
    let dir = Dir::new();
    let store = Store::open(&dir.0, 10).unwrap();
    let make = |key: &str| {
        store
            .create(
                store.workspace().unwrap(),
                "http",
                "scan.start",
                object(json!({"idempotency-key": key, "rate": 5})),
                key,
                &plan(),
            )
            .unwrap()
    };
    let ((done, new), (running, _)) = (make("a"), make("b"));
    assert!(new && !make("a").1, "the same key makes one job");
    done.record(json!({"ip": "10.0.0.1", "port": 80})).unwrap();
    done.change("succeeded", json!({"finished": 1})).unwrap();
    done.change("failed", json!({})).unwrap();
    running.change("running", json!({})).unwrap();
    let (done, running) = (done.id.clone(), running.id.clone());
    std::fs::create_dir_all(dir.0.join("jobs/torn")).unwrap();
    // masscan wrote down where it was, and the server was killed before it could say so.
    std::fs::write(dir.0.join("jobs").join(&running).join("work/paused.conf"), "seed = 1\n")
        .unwrap();
    drop(store);

    let store = Store::open(&dir.0, 10).unwrap();
    assert!(!dir.0.join("jobs/torn").exists(), "a directory without a job is cleared");
    let view = store.get(&done).unwrap().view();
    assert_eq!(
        (&view["state"], &view["records"]),
        (&json!("succeeded"), &json!(1)),
        "a finished job never changes"
    );
    let view = store.get(&running).unwrap().view();
    assert_eq!((&view["state"], &view["partial"]), (&json!("interrupted"), &json!(true)));
    assert_eq!(view["resumable"], true);
    let again = store
        .create(
            store.workspace().unwrap(),
            "http",
            "scan.start",
            object(json!({"idempotency-key": "a", "rate": 9})),
            "a",
            &plan(),
        )
        .unwrap();
    assert_eq!(
        (again.0.id.as_str(), again.1),
        (done.as_str(), false),
        "the key outlives the server, and other defaults since then"
    );
    let other = store.create(
        store.workspace().unwrap(),
        "http",
        "scan.start",
        object(json!({"idempotency-key": "a"})),
        "another input",
        &plan(),
    );
    assert_eq!(other.err().unwrap().code.name(), "conflict");
    let elsewhere = store
        .create(
            store.workspace().unwrap(),
            "mcp",
            "scan.start",
            object(json!({"idempotency-key": "a"})),
            "a",
            &plan(),
        )
        .unwrap();
    assert!(elsewhere.1, "a key belongs to its caller");
}

#[test]
fn only_so_many_finished_jobs_are_kept() {
    let dir = Dir::new();
    let store = Store::open(&dir.0, 2).unwrap();
    for _ in 0..4 {
        let (job, _) = store
            .create(store.workspace().unwrap(), "http", "scan.start", Map::new(), "", &plan())
            .unwrap();
        job.change("succeeded", json!({})).unwrap();
    }
    store
        .create(store.workspace().unwrap(), "http", "scan.start", Map::new(), "", &plan())
        .unwrap();
    assert_eq!(store.list().len(), 3, "two finished and the new one");
    assert_eq!(std::fs::read_dir(dir.0.join("tmp")).unwrap().count(), 0);
}

#[test]
fn a_reader_that_fell_behind_is_told_how_much_it_missed() {
    let dir = Dir::new();
    let store = Store::open(&dir.0, 2).unwrap();
    let (job, _) = store
        .create(store.workspace().unwrap(), "http", "scan.start", Map::new(), "", &plan())
        .unwrap();
    (0..masscand::jobs::KEPT_EVENTS + 4).for_each(|i| job.log(&i.to_string()));
    let (events, cursor, missed, done) = job.events(0, 2);
    assert_eq!((events.len(), cursor, missed, done), (2, 7, 5, false));
    assert_eq!(job.events(u64::MAX, 2).0.len(), 0);
}

#[tokio::test]
async fn the_queue_keeps_its_order_the_number_of_jobs_and_the_shared_rate() {
    let queue = Arc::new(Queue::default());
    let first = queue.slot("a", 600.0, 2, 1000.0).await;
    let soon = Duration::from_millis(50);
    let held = tokio::time::timeout(soon, queue.slot("b", 600.0, 2, 1000.0)).await;
    assert!(held.is_err(), "two scans never send more than the operator's rate together");
    let second = queue.slot("c", 400.0, 2, 1000.0).await;
    assert!(
        tokio::time::timeout(soon, queue.slot("d", 0.0, 2, 1000.0)).await.is_err(),
        "two jobs at once"
    );
    drop((first, second));
    let waiting = queue.clone();
    let last = tokio::spawn(async move { drop(waiting.slot("e", 1000.0, 2, 1000.0).await) });
    tokio::time::timeout(Duration::from_secs(5), last).await.unwrap().unwrap();
}

/// Every way Linux gives or withholds the right to send raw packets.
#[test]
fn the_right_to_send_raw_packets_is_read_from_linux() {
    let status = |uid: u32, ambient: u64, bound: u64, locked: u8| {
        format!(
            "Name:\tmasscand\nUid:\t{uid}\t{uid}\t{uid}\t{uid}\nCapInh:\t0000000000000000\n\
             CapAmb:\t{ambient:016x}\nCapBnd:\t{bound:016x}\nNoNewPrivs:\t{locked}\n"
        )
    };
    let (net, all) = (1 << 13, 0x1ff_ffff_ffff);
    // As setcap cap_net_raw,cap_net_admin+ep writes it, revision 2, and without its effective flag.
    let file = |flags: u8| {
        let mut bytes = vec![flags, 0, 0, 2];
        bytes.extend(0x3000u32.to_le_bytes());
        bytes.extend([0; 12]);
        bytes
    };
    for (status, bytes, allowed, how) in [
        (status(0, 0, all, 0), None, true, "root"),
        (status(0, 0, all & !net, 0), None, false, "barred"),
        (status(1000, net, all, 1), None, true, "passes"),
        (status(1000, 0, all, 0), Some(file(1)), true, "file has"),
        (status(1000, 0, all, 1), Some(file(1)), false, "NoNewPrivileges"),
        (status(1000, 0, all & !net, 0), Some(file(1)), false, "barred"),
        (status(1000, 0, all, 0), Some(file(0)), false, "setcap"),
        (status(1000, 0, all, 0), Some(vec![1, 0]), false, "setcap"),
        (status(1000, 0, all, 0), None, false, "setcap"),
        (String::new(), None, false, "barred"),
    ] {
        let (may, why) = masscand::masscan::raw_packets(&status, bytes.as_deref());
        assert!(may == allowed && why.contains(how), "{why}, not {how}");
    }
}
