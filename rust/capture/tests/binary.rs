//! `masscan-capture` as a process, with the real libpcap reading files made here: what it writes,
//! how it ends, and its exit codes. It never opens an interface: `nosuch0` is refused before
//! anything is opened.

mod common;

use capture::frames::{Loss, Reason, Record};
use common::{Temp, decode, error, ether, ipv4, pcap_file};
use std::io::{Read, Write};
use std::process::{Command, Output, Stdio};
use std::time::{Duration, Instant};

const BIN: &str = env!("CARGO_BIN_EXE_masscan-capture");

fn capture(args: &[&str]) -> Output {
    Command::new(BIN).args(args).env_remove("MASSCAN_LIBPCAP").output().unwrap()
}

fn failed(output: &Output, exit: i32, code: &str, says: &str) {
    let (got, message) = error(std::str::from_utf8(&output.stderr).unwrap());
    assert_eq!((output.status.code(), got.as_str()), (Some(exit), code), "{message}");
    assert!(message.contains(says), "{message:?} does not say {says:?}");
}

fn three() -> [Vec<u8>; 3] {
    [
        ether(&ipv4(6, [192, 0, 2, 1], [198, 51, 100, 2], (40000, 80), b"GET")),
        ether(&ipv4(6, [192, 0, 2, 1], [198, 51, 100, 2], (40001, 443), b"")),
        ether(&ipv4(17, [203, 0, 113, 5], [192, 0, 2, 1], (5353, 53), b"query")),
    ]
}

fn three_file(name: &str) -> Temp {
    let [a, b, c] = three();
    let packets = [
        (1_700_000_000, 123_456, a.len() as u32, &a[..]),
        (1_700_000_001, 0, 1500, &b[..]),
        (1_700_000_002, 999_999, c.len() as u32, &c[..]),
    ];
    Temp::new(name, &pcap_file(false, 1, 65535, &packets))
}

#[test]
fn a_file_is_read_through_libpcap_with_its_filter() {
    let file = three_file("filter");
    let output = capture(&["--read", file.path(), "--filter", "tcp port 80"]);
    assert_eq!(output.status.code(), Some(0), "{}", String::from_utf8_lossy(&output.stderr));
    let (header, records) = decode(&output.stdout);
    assert_eq!((header.link.number, header.link.name.as_str()), (1, "EN10MB"));
    assert_eq!((header.snaplen.requested, header.snaplen.effective), (262_144, 65535));
    assert_eq!(header.file.as_deref(), Some(file.path()));
    assert_eq!(
        (header.filter.as_str(), header.precision.effective.as_str()),
        ("tcp port 80", "micro")
    );
    assert!(header.instructions > 0 && header.instructions <= 4096);
    assert!(header.libpcap.starts_with("libpcap version"), "{}", header.libpcap);
    assert_eq!((header.backend.kind.as_str(), header.unsupported.len()), ("savefile", 0));
    let [a, ..] = three();
    let expected = [
        Record::Packet { time: 1_700_000_000_123_456_000, wire: a.len() as u32, data: a },
        Record::Loss(Loss::UNKNOWN),
        Record::End { reason: Reason::EndOfFile, text: String::new() },
    ];
    assert_eq!(records, expected);
}

#[test]
fn every_packet_without_a_filter_cut_to_the_snaplen() {
    let file = three_file("snaplen");
    let output = capture(&["--read", file.path(), "--snaplen", "20"]);
    let (header, records) = decode(&output.stdout);
    assert_eq!(header.snaplen.effective, 20);
    let three = three();
    let wires = [three[0].len() as u32, 1500, three[2].len() as u32];
    for (i, record) in records[..3].iter().enumerate() {
        let Record::Packet { wire, data, .. } = record else { panic!("{record:?}") };
        assert_eq!((*wire, &data[..]), (wires[i], &three[i][..20]));
    }
    assert_eq!(records.len(), 5);
}

#[test]
fn a_raw_ip_file_is_filtered_for_its_own_link_type() {
    let a = ipv4(17, [192, 0, 2, 1], [198, 51, 100, 2], (1000, 53), b"x");
    let b = ipv4(17, [203, 0, 113, 1], [198, 51, 100, 2], (1000, 53), b"y");
    let packets = [(1, 0, a.len() as u32, &a[..]), (2, 0, b.len() as u32, &b[..])];
    let file = Temp::new("raw", &pcap_file(false, 101, 65535, &packets));
    let output = capture(&["--read", file.path(), "--filter", "src host 192.0.2.1 and udp"]);
    let (header, records) = decode(&output.stdout);
    // LINKTYPE_RAW in a file is DLT_RAW, 12, on the systems this runs on.
    assert_eq!((header.link.number, header.link.name.as_str()), (12, "RAW"));
    assert_eq!(records[0], Record::Packet { time: 1_000_000_000, wire: a.len() as u32, data: a });
    assert_eq!(records.len(), 3);
}

#[test]
fn timestamps_keep_their_precision_in_nanoseconds() {
    let [a, ..] = three();
    let nano = Temp::new("nano", &pcap_file(true, 1, 65535, &[(5, 123_456_789, 60, &a)]));
    let micro = Temp::new("micro", &pcap_file(false, 1, 65535, &[(5, 123, 60, &a)]));
    let cases = [
        (&nano, "nano", 5_123_456_789),
        (&nano, "micro", 5_123_456_000),
        (&micro, "nano", 5_000_123_000),
        (&micro, "micro", 5_000_123_000),
    ];
    for (file, precision, time) in cases {
        let output = capture(&["--read", file.path(), "--precision", precision]);
        let (header, records) = decode(&output.stdout);
        assert_eq!(header.precision.effective, precision);
        let Record::Packet { time: got, .. } = records[0] else { panic!() };
        assert_eq!(got, time, "{precision} of {}", file.path());
    }
}

#[test]
fn a_cut_file_ends_with_an_error_after_what_could_be_read() {
    let [a, b, _] = three();
    let mut bytes = pcap_file(false, 1, 65535, &[(1, 0, 60, &a), (2, 0, 60, &b)]);
    bytes.truncate(bytes.len() - 10);
    let file = Temp::new("cut", &bytes);
    let output = capture(&["--read", file.path()]);
    failed(&output, 1, "capture", "truncated");
    let (_, records) = decode(&output.stdout);
    assert!(matches!(&records[0], Record::Packet { data, .. } if *data == a));
    let Record::End { reason, text } = &records[2] else { panic!("{records:?}") };
    assert_eq!(*reason, Reason::Error);
    assert!(text.contains("truncated"), "{text}");
}

#[test]
fn what_libpcap_can_not_open_is_an_error() {
    let junk = Temp::new("junk", b"this is no capture file at all");
    failed(&capture(&["--read", junk.path()]), 1, "read", "");
    let missing = format!("{}/capture-missing.pcap", env!("CARGO_TARGET_TMPDIR"));
    failed(&capture(&["--read", &missing]), 1, "read", "");
}

#[test]
fn filters_are_refused_with_exit_5() {
    let file = three_file("refused");
    let path = file.path();
    failed(
        &capture(&["--read", path, "--filter", "host www.example.com"]),
        5,
        "filter",
        "is a name",
    );
    failed(&capture(&["--read", path, "--filter", "tcp port"]), 5, "filter", "syntax error");
    let long: Vec<String> = (1..=250).map(|i| format!("ip6 host 2001:db8::{i:x}")).collect();
    let output = capture(&["--read", path, "--filter", &long.join(" or ")]);
    failed(&output, 5, "filter", "instructions; a kernel loads 4096");
    assert!(output.stdout.is_empty());
}

#[test]
fn a_file_has_no_direction_and_no_interface_settings() {
    let file = three_file("settings");
    let output = capture(&["--read", file.path(), "--direction", "in"]);
    failed(&output, 1, "direction", "only in packets can not be read");
    let output =
        capture(&["--read", file.path(), "--promiscuous", "--buffer", "65536", "--latency", "10"]);
    let (header, _) = decode(&output.stdout);
    let named: Vec<&str> = header.unsupported.iter().map(|u| u.setting.as_str()).collect();
    assert_eq!(named, ["promiscuous", "buffer", "latency"]);
}

#[test]
fn no_such_interface_gives_4_and_captures_nothing() {
    let output = capture(&["--interface", "nosuch0", "--filter", "tcp"]);
    failed(&output, 4, "no-such-interface", "nosuch0");
    assert!(output.stdout.is_empty());
}

#[test]
fn the_list_has_names_and_flags_and_no_addresses() {
    let output = capture(&["--list"]);
    assert_eq!(output.status.code(), Some(0));
    let list: Vec<serde_json::Value> = serde_json::from_slice(&output.stdout).unwrap();
    for device in &list {
        let mut keys: Vec<&str> = device.as_object().unwrap().keys().map(String::as_str).collect();
        keys.sort();
        assert_eq!(keys, ["description", "loopback", "name", "up"]);
    }
    assert!(list.iter().any(|d| d["loopback"] == true), "{list:?}");
}

#[test]
fn wrong_use_and_help() {
    failed(&capture(&[]), 2, "usage", "give --list");
    let output = capture(&["--help"]);
    assert_eq!(output.status.code(), Some(0));
    assert!(String::from_utf8(output.stdout).unwrap().starts_with("usage: masscan-capture"));
}

#[test]
fn without_libpcap_the_exit_is_6() {
    let other =
        if std::env::consts::OS == "macos" { "/usr/lib/libSystem.B.dylib" } else { "libc.so.6" };
    for (library, says) in [("/nonexistent/libpcap.so", "MASSCAN_LIBPCAP"), (other, "has no pcap_")]
    {
        let output =
            Command::new(BIN).arg("--list").env("MASSCAN_LIBPCAP", library).output().unwrap();
        failed(&output, 6, "libpcap", says);
    }
}

#[test]
fn a_signal_ends_a_blocked_read_well() {
    let [a, ..] = three();
    let mut child = Command::new(BIN)
        .args(["--read", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    let mut stdin = child.stdin.take().unwrap();
    stdin.write_all(&pcap_file(false, 1, 65535, &[(1, 0, 60, &a)])).unwrap();
    stdin.flush().unwrap();
    let mut stdout = child.stdout.take().unwrap();
    let mut out = Vec::new();
    while out.last() != Some(&b'\n') {
        let mut byte = [0];
        stdout.read_exact(&mut byte).unwrap();
        out.push(byte[0]);
    }
    // The header is out; the next read waits for more input that does not come.
    std::thread::sleep(Duration::from_millis(300));
    let start = Instant::now();
    let pid = child.id().to_string();
    assert!(Command::new("kill").args(["-TERM", &pid]).status().unwrap().success());
    // Should the signal not interrupt the read, the end of input does, a while later.
    let hold = std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(5));
        drop(stdin);
    });
    stdout.read_to_end(&mut out).unwrap();
    let status = child.wait().unwrap();
    let waited = start.elapsed();
    let (_, records) = decode(&out);
    assert_eq!(records.last(), Some(&Record::End { reason: Reason::Signal, text: String::new() }));
    assert!(matches!(&records[0], Record::Packet { data, .. } if *data == a));
    assert_eq!(status.code(), Some(0));
    assert!(waited < Duration::from_secs(4), "the read went on for {waited:?}");
    hold.join().unwrap();
}

#[test]
fn a_closed_output_ends_it_with_0() {
    let frame = ether(&ipv4(17, [192, 0, 2, 1], [198, 51, 100, 2], (1, 2), &[0; 1400]));
    let packets: Vec<_> = (0..3000).map(|i| (i, 0, frame.len() as u32, &frame[..])).collect();
    let file = Temp::new("closed", &pcap_file(false, 1, 65535, &packets));
    let mut child = Command::new(BIN)
        .args(["--read", file.path()])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    drop(child.stdout.take());
    let output = child.wait_with_output().unwrap();
    assert_eq!(output.status.code(), Some(0));
    assert!(output.stderr.is_empty(), "{}", String::from_utf8_lossy(&output.stderr));
}

#[test]
fn nothing_that_sends_is_bound_or_built_in() {
    let sending = ["pcap_inject", "pcap_sendpacket", "pcap_sendqueue"];
    let binary = std::fs::read(BIN).unwrap();
    let has = |name: &str| binary.windows(name.len()).any(|w| w == name.as_bytes());
    assert!(has("pcap_next_ex"), "the search finds what is bound");
    for name in sending {
        assert!(!has(name), "{name} is in the program");
        assert!(!capture::ffi::SYMBOLS.contains(&name));
    }
    assert!(capture::ffi::SYMBOLS.iter().all(|s| !s.contains("send") && !s.contains("inject")));
    let src = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    for entry in std::fs::read_dir(src).unwrap() {
        let text = std::fs::read_to_string(entry.unwrap().path()).unwrap().to_lowercase();
        assert!(!text.contains("inject") && !text.contains("sendpacket"));
    }
}
