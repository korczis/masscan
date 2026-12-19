//! The program against a fake libpcap: every error libpcap can answer, every way a capture ends,
//! and what the output says of it. Nothing here opens anything.

mod common;

use capture::frames::{Loss, Reason, Record, UNKNOWN};
use capture::pcap::{
    Direction, END_OF_FILE, ERROR, IFACE_NOT_UP, NO_SUCH_DEVICE, PERM_DENIED, PROMISC_PERM_DENIED,
    WARNING_PROMISC_NOTSUP,
};
use capture::run::{Env, USAGE, advice, backend, main, parse};
use common::{Fake, Outcome, Read, decode, error, run};
use std::ffi::OsString;
use std::io::{self, ErrorKind, Write};
use std::os::unix::ffi::OsStringExt;
use std::time::Duration;

const TICK: Duration = Duration::from_millis(10);

fn live(fake: Fake, args: &[&str]) -> Outcome {
    let mut all = vec!["--interface", "fake1"];
    all.extend(args);
    run(Some(fake), &all, "linux", Some(3), TICK)
}

fn failed(outcome: &Outcome, exit: i32, code: &str, says: &str) {
    let (got, message) = error(&outcome.err);
    assert_eq!((outcome.code, got.as_str()), (exit, code), "{message}");
    assert!(message.contains(says), "{message:?} does not say {says:?}");
}

fn ended(outcome: &Outcome) -> (capture::frames::Header, Vec<Record>, Record) {
    let (header, mut records) = decode(&outcome.out);
    let end = records.pop().unwrap();
    (header, records, end)
}

#[test]
fn wrong_use_is_told_with_exit_2() {
    let cases: [(&[&str], &str); 16] = [
        (&[], "give --list, or one --interface or --read"),
        (&["--list", "--read", "x"], "give --list"),
        (&["--read", "x", "--interface", "fake0"], "give --list"),
        (&["--bogus"], "\"--bogus\" is not an option"),
        (&["--read"], "--read takes a value"),
        (&["--read", "x", "--snaplen", "0"], "--snaplen takes a number from 1 to 262144"),
        (&["--read", "x", "--snaplen", "262145"], "not \"262145\""),
        (&["--read", "x", "--snaplen", "many"], "not \"many\""),
        (&["--read", "x", "--buffer", "2147483648"], "from 1 to 2147483647"),
        (&["--read", "x", "--latency", "1001"], "--latency takes a number from 1 to 1000"),
        (&["--read", "x", "--seconds", "0"], "--seconds takes a number from 1 to 4294967295"),
        (&["--read", "x", "--direction", "up"], "--direction is in, out or both, not \"up\""),
        (&["--read", "x", "--precision", "pico"], "--precision is micro or nano"),
        (&["--read", "x", "--latency", "5", "--immediate"], "exclude each other"),
        (&["--read", "x", "--filter"], "--filter takes a value"),
        (&["--interface"], "--interface takes a value"),
    ];
    for (args, says) in cases {
        let outcome = run(Some(Fake::default()), args, "linux", None, TICK);
        failed(&outcome, 2, "usage", says);
        assert!(outcome.out.is_empty());
    }
    let args = [OsString::from("--read"), OsString::from_vec(vec![0xff, 0xfe])];
    assert_eq!(parse(&args).unwrap_err().message, "an argument is no text");
}

#[test]
fn help_is_the_usage() {
    let outcome = run(None, &["--help", "--bogus"], "linux", None, TICK);
    assert_eq!((outcome.code, outcome.out.as_slice()), (2, &b""[..]));
    let outcome = run(None, &["-h"], "linux", None, TICK);
    assert_eq!((outcome.code, String::from_utf8(outcome.out).unwrap()), (0, USAGE.to_string()));
}

#[test]
fn without_libpcap_the_exit_is_6() {
    failed(&run(None, &["--list"], "linux", None, TICK), 6, "libpcap", "no libpcap here");
    failed(&run(None, &["--read", "x"], "linux", None, TICK), 6, "libpcap", "no libpcap here");
}

#[test]
fn the_list_names_interfaces_and_leaves_addresses_out() {
    let outcome = run(Some(Fake::default()), &["--list"], "linux", None, TICK);
    assert_eq!(outcome.code, 0);
    let list: serde_json::Value = serde_json::from_slice(&outcome.out).unwrap();
    let expected = serde_json::json!([
        {"name": "fake0", "description": "the first", "up": true, "loopback": true},
        {"name": "fake1", "description": null, "up": false, "loopback": false},
    ]);
    assert_eq!(list, expected);
    let fake = Fake { list: ERROR, ..Fake::default() };
    failed(&run(Some(fake), &["--list"], "linux", None, TICK), 1, "list", "what the fake says");
}

#[test]
fn an_interface_that_is_not_listed_is_not_opened() {
    // The fake opens anything; the refusal must come before it is asked.
    let outcome = run(Some(Fake::default()), &["--interface", "nosuch0"], "linux", None, TICK);
    failed(&outcome, 4, "no-such-interface", "there is no interface nosuch0");
    assert!(outcome.out.is_empty());
    let fake = Fake { list: ERROR, ..Fake::default() };
    failed(&live(fake, &[]), 1, "list", "the interfaces can not be listed");
}

#[test]
fn every_refusal_while_opening_is_an_error() {
    let fake = Fake { open: Err("no memory"), ..Fake::default() };
    failed(&live(fake, &[]), 1, "open", "no memory");
    for (setting, args) in [
        ("snaplen", &[][..]),
        ("promiscuous", &[][..]),
        ("latency", &[][..]),
        ("buffer", &["--buffer", "1048576"][..]),
    ] {
        let fake = Fake { refuse: Some(setting), ..Fake::default() };
        failed(&live(fake, args), 1, "open", &format!("libpcap refuses the {setting}"));
    }
    let cases = [
        (PERM_DENIED, 3, "permission"),
        (PROMISC_PERM_DENIED, 3, "permission"),
        (NO_SUCH_DEVICE, 4, "no-such-interface"),
        (ERROR, 1, "open"),
    ];
    for (activate, exit, code) in cases {
        let outcome = live(Fake { activate, ..Fake::default() }, &[]);
        failed(&outcome, exit, code, "");
        assert!(outcome.out.is_empty());
    }
}

#[test]
fn the_advice_on_rights_fits_the_system_and_never_says_root_is_fine() {
    for (os, says) in [("macos", "/dev/bpf*"), ("linux", "cap_net_raw"), ("plan9", "the right")] {
        let outcome = run(
            Some(Fake { activate: PERM_DENIED, ..Fake::default() }),
            &["--interface", "fake0"],
            os,
            None,
            TICK,
        );
        failed(&outcome, 3, "permission", says);
        assert!(advice(os).ends_with("do not run it as root"));
        assert!(!advice(os).contains("sudo"));
    }
}

#[test]
fn what_libpcap_does_not_honour_is_named() {
    let fake =
        Fake { refuse: Some("immediate"), activate: WARNING_PROMISC_NOTSUP, ..Fake::default() };
    let outcome = live(fake, &["--immediate", "--promiscuous"]);
    let (header, _, _) = ended(&outcome);
    let named: Vec<&str> = header.unsupported.iter().map(|u| u.setting.as_str()).collect();
    assert_eq!(named, ["immediate", "promiscuous"]);
    assert_eq!((header.promiscuous.requested, header.promiscuous.effective), (true, false));
    assert_eq!((header.latency.immediate, header.latency.ms), (true, 100));

    let fake = Fake { refuse: Some("precision"), activate: 3, ..Fake::default() };
    let (header, _, _) = ended(&live(fake, &["--precision", "nano"]));
    let named: Vec<&str> = header.unsupported.iter().map(|u| u.setting.as_str()).collect();
    assert_eq!(named, ["precision", "open"]);
    assert_eq!(
        (header.precision.requested.as_str(), header.precision.effective.as_str()),
        ("nano", "micro")
    );
}

#[test]
fn a_direction_that_can_not_be_set_ends_it() {
    let outcome = live(Fake { direction: ERROR, ..Fake::default() }, &["--direction", "out"]);
    failed(&outcome, 1, "direction", "only out packets can not be read: what the fake says");
    let (header, _, _) = ended(&live(Fake::default(), &["--direction", "in"]));
    assert_eq!(header.direction, "in");
}

#[test]
fn directions_are_the_codes_of_pcap_h() {
    let all = [(Direction::Both, 0, "both"), (Direction::In, 1, "in"), (Direction::Out, 2, "out")];
    for (direction, code, name) in all {
        assert_eq!((direction.code(), direction.name()), (code, name));
        let (header, _, _) = ended(&live(Fake::default(), &["--direction", name]));
        assert_eq!(header.direction, name);
    }
}

#[test]
fn a_filter_is_checked_compiled_bounded_and_installed() {
    let filter = ["--filter", "tcp port 80"];
    failed(&live(Fake::default(), &["--filter", "host www.example.com"]), 5, "filter", "is a name");
    let fake = Fake { compile: (ERROR, 0), ..Fake::default() };
    failed(&live(fake, &filter), 5, "filter", "libpcap refuses the filter: what the fake says");
    let fake = Fake { compile: (0, 4097), ..Fake::default() };
    failed(&live(fake, &filter), 5, "filter", "the filter has 4097 instructions");
    let fake = Fake { install: ERROR, ..Fake::default() };
    failed(&live(fake, &filter), 5, "filter", "can not be installed");
    let (header, _, _) = ended(&live(Fake { compile: (0, 4096), ..Fake::default() }, &filter));
    assert_eq!((header.filter.as_str(), header.instructions), ("tcp port 80", 4096));
}

#[test]
fn a_link_type_without_a_name_ends_it() {
    failed(&live(Fake { link: -3, ..Fake::default() }, &[]), 1, "link", "no link type -3");
    let fake = Fake { link_name: None, ..Fake::default() };
    failed(&live(fake, &[]), 1, "link", "no link type 1");
}

#[test]
fn packets_are_cut_to_the_snaplen_and_timed_in_nanoseconds() {
    let reads = vec![
        Read::Packet(10, 5, 300, vec![7; 300]),
        Read::Packet(-1, -1, 10, vec![1; 10]),
        Read::Code(0),
        Read::Packet(11, 0, 4, vec![2; 4]),
    ];
    let fake = Fake { reads: reads.clone(), snapshot: 100, ..Fake::default() };
    let (header, records, end) = ended(&live(fake, &["--snaplen", "200"]));
    assert_eq!((header.snaplen.requested, header.snaplen.effective), (200, 100));
    let expected = [
        Record::Packet { time: 10_000_005_000, wire: 300, data: vec![7; 100] },
        Record::Packet { time: 0, wire: 10, data: vec![1; 10] },
        Record::Packet { time: 11_000_000_000, wire: 4, data: vec![2; 4] },
    ];
    assert_eq!(records[..3], expected);
    assert_eq!(end, Record::End { reason: Reason::Signal, text: String::new() });

    let fake = Fake { reads, snapshot: 0, precision: 1, ..Fake::default() };
    let (header, records, _) = ended(&live(fake, &["--snaplen", "200", "--precision", "nano"]));
    assert_eq!((header.snaplen.effective, header.precision.effective.as_str()), (200, "nano"));
    assert_eq!(records[0], Record::Packet { time: 10_000_000_005, wire: 300, data: vec![7; 200] });
}

#[test]
fn a_full_batch_is_written_and_reading_goes_on() {
    let reads = (0..1200).map(|i| Read::Packet(i, 0, 1, vec![1])).collect();
    let (_, records, _) = ended(&live(Fake { reads, ..Fake::default() }, &[]));
    let packets = records.iter().filter(|r| matches!(r, Record::Packet { .. })).count();
    assert_eq!(packets, 1200);
}

#[test]
fn loss_is_told_every_second_and_at_the_end() {
    let stats = vec![(0, [4_294_967_290, 1, 1]), (0, [5, 2, 3])];
    let fake = Fake { stats: stats.clone(), ..Fake::default() };
    let outcome =
        run(Some(fake), &["--interface", "fake0", "--seconds", "3"], "linux", None, TICK * 30);
    let (_, records, end) = ended(&outcome);
    assert_eq!(
        (outcome.code, end),
        (0, Record::End { reason: Reason::Seconds, text: String::new() })
    );
    let losses: Vec<&Record> = records.iter().filter(|r| matches!(r, Record::Loss(_))).collect();
    // The clock moves 300 ms a look from 0.3 s: a second has passed at 1.5 s and again at 2.7 s,
    // and the end at 3 s tells the loss once more.
    let first = Loss { received: 4_294_967_290, kernel: 1, interface: 1 };
    let then = Loss { received: 4_294_967_301, kernel: 2, interface: 3 };
    assert_eq!(losses, [&Record::Loss(first), &Record::Loss(then), &Record::Loss(then)]);

    let fake = Fake { stats, ..Fake::default() };
    let outcome = run(Some(fake), &["--interface", "fake0", "--seconds", "1"], "macos", None, TICK);
    let (header, records, _) = ended(&outcome);
    assert!(!header.backend.counters.interface);
    let last = Loss { received: 4_294_967_290, kernel: 1, interface: UNKNOWN };
    assert_eq!(records.last(), Some(&Record::Loss(last)));

    let fake = Fake { stats: vec![(ERROR, [9, 9, 9])], ..Fake::default() };
    let (_, records, _) = ended(&live(fake, &[]));
    assert_eq!(records, [Record::Loss(Loss::UNKNOWN)]);
}

#[test]
fn each_way_a_read_ends_is_told() {
    let gone = "The interface disappeared";
    let cases = [
        (vec![Read::Code(END_OF_FILE)], "", 0, Reason::EndOfFile, ""),
        (
            vec![Read::Code(IFACE_NOT_UP)],
            "The interface went down",
            1,
            Reason::InterfaceGone,
            "interface-gone",
        ),
        (
            vec![Read::Code(NO_SUCH_DEVICE)],
            "no such device",
            1,
            Reason::InterfaceGone,
            "interface-gone",
        ),
        (vec![Read::Code(ERROR)], gone, 1, Reason::InterfaceGone, "interface-gone"),
        (vec![Read::Code(ERROR)], "the kernel is out of buffers", 1, Reason::Error, "capture"),
    ];
    for (reads, said, exit, reason, code) in cases {
        let fake = Fake { reads, error: said, ..Fake::default() };
        let outcome = run(Some(fake), &["--interface", "fake0"], "linux", None, TICK);
        let (_, records, end) = ended(&outcome);
        assert_eq!(
            end,
            Record::End { reason, text: if exit == 0 { String::new() } else { said.into() } }
        );
        assert_eq!(records, [Record::Loss(Loss { received: 0, kernel: 0, interface: 0 })]);
        assert_eq!(outcome.code, exit);
        if exit != 0 {
            failed(&outcome, 1, code, said);
        }
    }
    // A read a signal broke ends as the signal's doing.
    let fake = Fake { reads: vec![Read::Code(ERROR)], ..Fake::default() };
    let outcome = run(Some(fake), &["--interface", "fake0"], "linux", Some(1), TICK);
    assert_eq!(ended(&outcome).2, Record::End { reason: Reason::Signal, text: String::new() });
}

#[test]
fn a_file_has_no_interface_settings() {
    let args = ["--read", "example.pcap", "--promiscuous", "--buffer", "65536", "--immediate"];
    let outcome = run(Some(Fake::default()), &args, "linux", Some(2), TICK);
    let (header, _, _) = ended(&outcome);
    let named: Vec<&str> = header.unsupported.iter().map(|u| u.setting.as_str()).collect();
    assert_eq!(named, ["promiscuous", "buffer", "latency"]);
    assert_eq!((header.file.as_deref(), header.interface), (Some("example.pcap"), None));
    assert_eq!(header.backend, backend("linux", true, "libpcap version 1.10.4"));
    let fake = Fake { open: Err("example.pcap: unknown file format"), ..Fake::default() };
    failed(
        &run(Some(fake), &["--read", "example.pcap"], "linux", None, TICK),
        1,
        "read",
        "unknown",
    );

    let args = [OsString::from("--read"), OsString::from_vec(b"a\0b".to_vec())];
    let load = || Ok(Box::new(Fake::default()) as Box<dyn capture::pcap::Pcap>);
    let env = Env { os: "linux", stopped: &|| false, elapsed: &|| Duration::ZERO };
    let (mut out, mut err) = (Vec::new(), Vec::new());
    assert_eq!(main(&args, &load, &mut out, &mut err, &env), 2);
    assert_eq!(error(std::str::from_utf8(&err).unwrap()).1, "a file name has no NUL byte");
}

#[test]
fn the_backend_claims_only_what_libpcap_reports() {
    let linux = backend("linux", false, "libpcap version 1.10.4 (with TPACKET_V3)");
    assert_eq!((linux.kind.as_str(), linux.counters.interface), ("packet socket", true));
    assert_eq!(
        linux.notes,
        [
            "libpcap was built with TPACKET_V3; which ring version this capture uses is not reported by libpcap"
        ]
    );
    let old = backend("linux", false, "libpcap version 1.8.1");
    assert_eq!(old.notes, ["which ring version this capture uses is not reported by libpcap"]);
    for os in ["macos", "freebsd"] {
        let bsd = backend(os, false, "libpcap version 1.10.1");
        assert_eq!(
            (bsd.kind.as_str(), bsd.counters.received, bsd.counters.interface),
            ("bpf", true, false)
        );
    }
    let other = backend("plan9", false, "");
    assert_eq!((other.kind.as_str(), other.counters.received), ("unknown", false));
    let file = backend("linux", true, "");
    assert_eq!(
        (file.kind.as_str(), file.counters.received, file.counters.kernel),
        ("savefile", false, false)
    );
}

/// Fails every write with `kind`.
struct Failing(ErrorKind);

impl Write for Failing {
    fn write(&mut self, _: &[u8]) -> io::Result<usize> {
        Err(self.0.into())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

#[test]
fn a_closed_output_ends_it_well_and_other_write_errors_do_not() {
    let fake = Fake::default();
    let load = || Ok(Box::new(fake.clone()) as Box<dyn capture::pcap::Pcap>);
    let env = Env { os: "linux", stopped: &|| false, elapsed: &|| Duration::ZERO };
    for args in [&["--help"][..], &["--list"], &["--interface", "fake0"]] {
        let args: Vec<OsString> = args.iter().map(OsString::from).collect();
        for (kind, exit) in [(ErrorKind::BrokenPipe, 0), (ErrorKind::StorageFull, 1)] {
            let mut err = Vec::new();
            assert_eq!(main(&args, &load, &mut Failing(kind), &mut err, &env), exit, "{args:?}");
            if exit == 1 {
                assert_eq!(error(std::str::from_utf8(&err).unwrap()).0, "output");
            }
        }
    }
}
