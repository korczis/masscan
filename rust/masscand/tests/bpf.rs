//! Packet filters. The verdicts are measured against libpcap's own programs (filters.json) over
//! packets made here, the derived filter against every answer a scan can get.

mod common;

use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use common::{Dir, Server, engine, policy, real, root};
use masscand::bpf::lang::{Link, words};
use masscand::bpf::machine::{Insn, LONGEST, Step, bytecode, check, read, run};
use masscand::bpf::{answers, compile, over};
use serde_json::{Map, Value, json};
use std::collections::BTreeSet;

/// Numbers that look random and are the same in every run.
struct Dice(u64);

impl Dice {
    fn under(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 20) as usize % n
    }

    fn pick<T: Copy>(&mut self, any: &[T]) -> T {
        any[self.under(any.len())]
    }
}

/// A packet that has something to do with the filters: their addresses, ports and protocols, with
/// header options, fragments and IPv6 fragment headers among them, and some cut off.
fn packet(dice: &mut Dice, link: Link) -> Vec<u8> {
    let mut p = Vec::new();
    let kind = dice.pick(&[4, 4, 4, 4, 6, 6, 6, 1, 2, 3]);
    if link == Link::Ethernet {
        p.extend([dice.pick(&[2, 2, 2, 3]), 0, 0, 0, 0, dice.pick(&[1, 2, 3])]);
        p.extend([dice.pick(&[2, 2, 3]), 0, 0, 0, 0, dice.pick(&[1, 2])]);
        p.extend(match kind {
            4 => [0x08, 0x00],
            6 => [0x86, 0xdd],
            1 => [0x08, 0x06],
            2 => [0x80, 0x35],
            _ => [0x81, 0x00],
        });
    }
    match kind {
        4 => {
            let words = dice.pick(&[5u8, 5, 5, 6, 8]);
            p.extend([0x40 | words, 0, 0, dice.under(200) as u8, 0, dice.under(5) as u8]);
            p.extend(dice.pick(&[0u16, 0, 0, 0x4000, 0x2000, 0x0010, 0x2005]).to_be_bytes());
            p.extend([dice.pick(&[64, 63, 5, 6, 255])]);
            p.extend([dice.pick(&[6, 6, 6, 17, 17, 1, 132, 2, 50, 51, 103, 47, 58]), 0, 0]);
            for _ in 0..2 {
                let hosts =
                    [[10, 0, 0, 1], [10, 0, 0, 2], [10, 0, 0, 9], [10, 1, 2, 3], [192, 168, 1, 1]];
                p.extend(dice.pick(&hosts));
            }
            p.extend((0..(words - 5) * 4).map(|_| dice.under(2) as u8));
        }
        6 => {
            let next = dice.pick(&[6, 6, 17, 58, 44, 132, 50, 0]);
            p.extend([0x60, 0, 0, 0, 0, 40, next, 64]);
            for _ in 0..2 {
                let mut ip = [0; 16];
                (ip[0], ip[1], ip[8]) =
                    (dice.pick(&[0xfe, 0xfe, 0x20]), 0x80, dice.pick(&[0, 0, 1]));
                ip[15] = dice.pick(&[1, 2]);
                p.extend(ip);
            }
            if next == 44 {
                p.extend([dice.pick(&[6, 17, 58, 1]), 0, 0, 0, 0, 0, 0, 1]);
            }
        }
        _ => {
            p.extend([0, 1, 8, 0, 6, 4, 0, dice.pick(&[1, 2]), 2, 0, 0, 0, 0, 1]);
            p.extend(dice.pick(&[[10, 0, 0, 1], [192, 168, 0, 1]]));
            p.extend([0; 6]);
            p.extend(dice.pick(&[[10, 0, 0, 1], [10, 0, 0, 2]]));
        }
    }
    if matches!(kind, 4 | 6) {
        let start = p.len();
        for _ in 0..2 {
            let ports = [80u16, 443, 53, 61000, 8050, 1, 65535, 0, 8080];
            p.extend(dice.pick(&ports).to_be_bytes());
        }
        p.extend((0..8).map(|_| dice.under(256) as u8));
        p.extend([dice.pick(&[0x50, 0x60]), dice.pick(&[2, 0x12, 4, 0x14, 0x10, 0x18])]);
        p.extend((0..dice.under(60)).map(|_| [0x47, 0, 3][dice.under(3)]));
        if dice.under(3) == 0 {
            p[start] = dice.pick(&[0, 3, 8, 11, 128, 129]);
        }
    }
    if dice.under(6) == 0 {
        p.truncate(dice.under(p.len() + 1));
    }
    p
}

fn passes(program: &[Insn], packet: &[u8]) -> bool {
    run(program, packet, packet.len() as u32, |_| ()) > 0
}

#[test]
fn a_filter_decides_as_libpcap_s_own_program_does() {
    let text = std::fs::read_to_string(root().join("tests/fixtures/filters.json")).unwrap();
    let known: Value = serde_json::from_str(&text).unwrap();
    let (mut ours, mut theirs, mut checked) = (0, 0, 0);
    let mut never = Vec::new();
    for (name, link) in [("ethernet", Link::Ethernet), ("raw", Link::Raw)] {
        let mut dice = Dice(0x9E37_79B9_7F4A_7C15);
        let corpus: Vec<_> = (0..4000).map(|_| packet(&mut dice, link)).collect();
        for (expression, code) in known[name].as_object().unwrap() {
            let Some(code) = code.as_str() else {
                assert!(compile(expression, link).is_err(), "libpcap refuses {name} {expression}");
                continue;
            };
            let code = read(code).unwrap();
            let own = compile(expression, link).unwrap_or_else(|e| panic!("{expression}: {e:?}"));
            for packet in &corpus {
                let (got, want) = (passes(&own, packet), passes(&code, packet));
                assert_eq!(got, want, "{name} {expression}: {packet:02x?}");
            }
            if !corpus.iter().any(|p| passes(&own, p)) {
                never.push(format!("{name} {expression}"));
            }
            ours += own.len();
            theirs += code.len();
            checked += 1;
        }
    }
    assert!(never.is_empty(), "no packet here passes {never:#?}");
    assert!(checked > 190, "{checked} filters were compared");
    assert!(ours * 10 < theirs * 11, "{ours} instructions where libpcap needs {theirs}");
}

#[test]
fn what_a_filter_may_not_say_is_refused_where_it_stands() {
    let deep = "(".repeat(70) + "tcp" + ")".repeat(70).as_str();
    let sums = format!("{}1{} = 1", "(".repeat(70), ")".repeat(70));
    let cells = format!("{}ip[0]{} = 1", "(".repeat(17), " - ip[0])".repeat(17));
    let long = (0..1500).map(|i| format!("host 10.0.{}.{}", i / 250, i % 250)).collect::<Vec<_>>();
    let long = long.join(" or ");
    for (expression, link, says) in [
        ("", Link::Ethernet, "1:1: a filter has at least one word"),
        ("tcp and", Link::Ethernet, "1:8: "),
        ("tcp\n  and vlan 3", Link::Ethernet, "2:7: vlan is not supported"),
        ("tcp tcp", Link::Ethernet, "1:5: this does not continue the filter"),
        ("ip 10.0.0.1", Link::Ethernet, "1:4: this does not continue the filter"),
        ("TCP", Link::Ethernet, "1:1: a filter starts with what it is about"),
        ("ip proto tcp", Link::Ethernet, "1:10: a name is written \\tcp here"),
        ("src proto 6", Link::Ethernet, "proto has no direction"),
        ("port (80 or udp)", Link::Ethernet, "1:13: a port belongs here"),
        ("port (80 or len = 5)", Link::Ethernet, "1:13: a port belongs here"),
        ("port (80 or less 5)", Link::Ethernet, "1:13: a port belongs here"),
        ("port 080", Link::Ethernet, "1:6: a port belongs here"),
        ("tcp 80", Link::Ethernet, "1:5: this does not continue the filter"),
        ("tcp ; ip", Link::Ethernet, "1:5: ; means nothing here"),
        ("(tcp", Link::Ethernet, "1:5: ) is missing"),
        ("80", Link::Ethernet, "1:1: a filter starts with what it is about"),
        ("ether", Link::Ethernet, "ether wants host"),
        ("less", Link::Ethernet, "1:5: a number belongs here"),
        ("port http", Link::Ethernet, "1:6: a port belongs here"),
        ("port 65536", Link::Ethernet, "1:6: a port belongs here"),
        ("portrange 9-1", Link::Ethernet, "1:11: a range of ports"),
        ("icmp port 80", Link::Ethernet, "icmp has no ports"),
        (
            "host example.com",
            Link::Ethernet,
            "1:6: example.com is no address; names are not looked up",
        ),
        ("host (", Link::Ethernet, "1:7: "),
        ("host 10", Link::Ethernet, "1:6: an address belongs here"),
        ("net 10.0.0.0/33", Link::Ethernet, "1:5: a prefix has at most 32 bits"),
        ("net 10.0.0.1/24", Link::Ethernet, "1:5: the address has bits beyond its prefix"),
        ("net 10.0.0.0 mask 255.0.255.0", Link::Ethernet, "1:19: a mask"),
        ("ip6 host 10.0.0.1", Link::Ethernet, "1:10: the address is not of that protocol"),
        ("tcp host 10.0.0.1", Link::Ethernet, "tcp has no addresses; write tcp and host"),
        ("ether host 10.0.0.1", Link::Ethernet, "00:11:22:33:44:55"),
        ("ether host 02:00:00:00:00:01", Link::Raw, "only an Ethernet link"),
        ("ether proto 80", Link::Ethernet, "1:13: 80 is no protocol number here"),
        ("proto 256", Link::Ethernet, "1:7: 256 is no protocol number here"),
        ("udp proto 6", Link::Ethernet, "udp has no field for a protocol"),
        ("ether[0] = 1", Link::Raw, "ether is no header"),
        ("tcp[13", Link::Ethernet, "1:7: ] is missing"),
        ("tcp[13]", Link::Ethernet, "1:8: a number is compared"),
        ("tcp[0:3] = 1", Link::Ethernet, "1:7: a header is read by 1, 2 or 4 bytes"),
        ("len / 0 = 1", Link::Ethernet, "1:7: division by zero"),
        ("len = tcp", Link::Ethernet, "1:10: [ is missing"),
        ("len = (", Link::Ethernet, "a number, len or a header"),
        ("ip[4294967295] = 1", Link::Ethernet, "an index beyond any packet"),
        (&deep, Link::Ethernet, "nested deeper than 64"),
        (&sums, Link::Ethernet, "nested deeper than 64"),
        (&cells, Link::Ethernet, "16 cells"),
        (&long, Link::Ethernet, "a kernel loads 4096"),
    ] {
        let fault = compile(expression, link).expect_err(expression);
        let shown = &expression[..expression.len().min(40)];
        assert!(
            fault.details[0].contains(says),
            "{shown}: {:?} does not say {says}",
            fault.details
        );
    }
}

#[test]
fn what_libpcap_takes_and_the_fixture_does_not_show() {
    let p = [&[2, 0, 0, 0, 0, 2, 2, 0, 0, 0, 0, 1, 8, 6][..], &[0; 28]].concat();
    for (expression, link, passes_) in [
        ("ether proto 0x0806 and len = 42", Link::Ethernet, true),
        ("len = 0x2A and len = -(-42)", Link::Ethernet, true),
        ("ether proto 0x0800", Link::Raw, false),
        ("ether proto 0x88cc", Link::Raw, false),
        ("net 0.0.0.0/0", Link::Ethernet, true),
        ("len = 052 and not ip proto \\tcp", Link::Ethernet, true),
        ("not port (80 or (443 or 22)) and arp", Link::Ethernet, true),
        ("ether[0:1] = 2 and ether[len - 41] = 0", Link::Ethernet, true),
        ("ip[6:2] = 0 and src port 80", Link::Ethernet, false),
        ("vrrp or len ^ 1 = 43", Link::Ethernet, true),
        ("len >> 1 = 21 and len << 1 = 84 and len * 2 = 84", Link::Ethernet, true),
        ("(len - 2) / (len - 40) = 20 and len % (len - 2) = 2", Link::Ethernet, true),
        ("len & (len - 1) = 40 and (len | len) = 42", Link::Ethernet, true),
    ] {
        let program = compile(expression, link).unwrap_or_else(|e| panic!("{expression}: {e:?}"));
        assert_eq!(passes(&program, &p), passes_, "{expression}");
    }
    // Each word the language names is taken where it belongs, and each left-out one is refused.
    for (name, kind, value) in words() {
        let (expression, taken) = match kind {
            "protocol" => (name.to_owned(), true),
            "number" => (format!("len = {name}"), value.is_some()),
            "left-out" => (name.to_owned(), false),
            _ => continue,
        };
        assert_eq!(compile(&expression, Link::Ethernet).is_ok(), taken, "{expression}");
    }
}

#[test]
fn a_jump_too_long_for_one_instruction_goes_over_another() {
    let hosts: Vec<String> = (0..600).map(|i| format!("10.0.{}.{}", i / 200, i % 200)).collect();
    let program =
        compile(&format!("tcp and (src host {})", hosts.join(" or ")), Link::Raw).unwrap();
    assert!(program.iter().any(|i| i.code == 0x05), "no ja in {} instructions", program.len());
    let mut p = vec![0x45, 0, 0, 40, 0, 0, 0, 0, 64, 6, 0, 0, 10, 0, 0, 0, 10, 9, 9, 9];
    for (third, fourth, kept) in
        [(0, 0, true), (1, 77, true), (2, 199, true), (2, 200, false), (3, 0, false)]
    {
        (p[14], p[15]) = (third, fourth);
        assert_eq!(passes(&program, &p), kept, "10.0.{third}.{fourth}");
    }
    p[9] = 17;
    assert!(!passes(&program, &p));
}

/// Each question used to be compared with every answer before it, at every instruction: 1,500 ports
/// took more than a minute, and one request could hold a processor for as long as it liked.
#[test]
fn a_long_filter_compiles_at_once() {
    let ports = |n: u32| (0..n).map(|i| format!("dst port {}", 1 + 2 * i)).collect::<Vec<_>>();
    let begun = std::time::Instant::now();
    let program = compile(&format!("tcp and ({})", ports(1000).join(" or ")), Link::Raw).unwrap();
    // Far above what it takes, and far below what it took.
    assert!(begun.elapsed().as_secs() < 20, "{:?}", begun.elapsed());
    let mut p = vec![0x45, 0, 0, 40, 0, 0, 0, 0, 64, 6, 0, 0, 10, 0, 0, 0, 10, 9, 9, 9, 0, 0, 0, 0];
    for (from, to, kept) in [(2, 1999, true), (2, 1, true), (1, 2, false), (4, 2001, false)] {
        p[20..22].copy_from_slice(&u16::to_be_bytes(from));
        p[22..24].copy_from_slice(&u16::to_be_bytes(to));
        assert_eq!(passes(&program, &p), kept, "{from} to {to}");
    }
    // The widest way to write it asks both ends of three protocols; it is refused for its length.
    let wide = (0..1500).map(|i| format!("port {}", 1 + 2 * i)).collect::<Vec<_>>().join(" or ");
    assert!(compile(&wide, Link::Ethernet).is_err());
    // One that would fit without the jumps that carry it past 255 instructions is refused as well.
    let jumps = compile(&format!("tcp and ({})", ports(1100).join(" or ")), Link::Raw);
    let jumps = format!("{:?}", jumps.unwrap_err());
    assert!(jumps.contains(" instructions; a kernel loads 4096"), "{jumps}");
    assert!(!jumps.contains("more than"), "{jumps}");
    // One that is longer than a program may be is refused, and that is quick as well.
    let long = compile(&ports(6000).join(" or "), Link::Raw).unwrap_err();
    assert!(format!("{long:?}").contains("instructions"), "{long:?}");
    assert!(begun.elapsed().as_secs() < 60, "{:?}", begun.elapsed());
}

#[test]
fn the_machine_does_what_each_instruction_says() {
    let of = |code: u16, jt: u8, jf: u8, k: u32| Insn { code, jt, jf, ..Insn::new(code, k) };
    let end = [of(0x16, 0, 0, 0)];
    // a = 7, x = 3, then one instruction, then `ret a`
    for (code, k, want) in [
        (0x00, 9, 9),
        (0x20, 0, 0x0102_0304),
        (0x28, 1, 0x0203),
        (0x30, 3, 4),
        (0x40, 0, 0x0405_0607),
        (0x48, 1, 0x0506),
        (0x50, 4, 8),
        (0x60, 0, 7),
        (0x80, 0, 99),
        (0x02, 1, 7),
        (0x03, 1, 7),
        (0x04, 2, 9),
        (0x0c, 0, 10),
        (0x14, 8, u32::MAX),
        (0x1c, 0, 4),
        (0x24, 2, 14),
        (0x2c, 0, 21),
        (0x34, 2, 3),
        (0x3c, 0, 2),
        (0x44, 8, 15),
        (0x4c, 0, 7),
        (0x54, 5, 5),
        (0x5c, 0, 3),
        (0x64, 1, 14),
        (0x6c, 0, 56),
        (0x74, 1, 3),
        (0x7c, 0, 0),
        (0x84, 0, 7u32.wrapping_neg()),
        (0x94, 4, 3),
        (0x9c, 0, 1),
        (0xa4, 2, 5),
        (0xac, 0, 4),
        (0x07, 0, 7),
        (0x87, 0, 3),
        (0x01, 1, 7),
        (0x61, 0, 7),
        (0x81, 0, 7),
        (0xb1, 3, 7),
        (0x20, 6, 0),
        (0x40, u32::MAX, 0),
        (0x05, 0, 7),
    ] {
        let program = [
            &[of(0x00, 0, 0, 7), of(0x02, 0, 0, 0), of(0x01, 0, 0, 3), of(code, 0, 0, k)],
            &end[..],
        ]
        .concat();
        check(&program).unwrap();
        let mut steps: Vec<Step> = Vec::new();
        assert_eq!(
            run(&program, &[1, 2, 3, 4, 5, 6, 7, 8], 99, |s| steps.push(s)),
            want,
            "code {code:#x}"
        );
        assert_eq!(steps[2], Step { pc: 2, a: 7, x: 3 });
        assert!(program[3].name(3).is_some());
    }
    // Jumps: to 1 when they hold, to 0 when not.
    for (code, k, holds) in [
        (0x15, 7, true),
        (0x15, 3, false),
        (0x1d, 0, false),
        (0x25, 6, true),
        (0x2d, 0, true),
        (0x35, 8, false),
        (0x3d, 0, true),
        (0x45, 1, true),
        (0x4d, 0, true),
    ] {
        let program = [
            of(0x00, 0, 0, 7),
            of(0x01, 0, 0, 3),
            of(code, 0, 1, k),
            of(0x06, 0, 0, 1),
            of(0x06, 0, 0, 0),
        ];
        check(&program).unwrap();
        assert_eq!(run(&program, &[], 0, |_| ()), u32::from(holds), "code {code:#x} {k}");
        assert_eq!(program[2].next(2), [3, 4]);
    }
    // Dividing by an x of zero ends a program; what a kernel would not load is refused before.
    for code in [0x3c, 0x9c] {
        assert_eq!(run(&[of(code, 0, 0, 0), of(0x06, 0, 0, 1)], &[], 0, |_| ()), 0);
    }
    for (program, says) in [
        (vec![], "1 to 4096 instructions"),
        (vec![of(0x06, 0, 0, 0); LONGEST + 1], "not 4097"),
        (vec![of(0xffff, 0, 0, 0)], "no such code 65535"),
        (vec![of(0x60, 0, 0, 16), end[0]], "16 cells"),
        (vec![of(0x34, 0, 0, 0), end[0]], "div by zero"),
        (vec![of(0x64, 0, 0, 32), end[0]], "more than 31 bits"),
        (vec![of(0x15, 0, 1, 0), end[0]], "jeq leaves the program"),
        (vec![of(0x05, 0, 0, u32::MAX), end[0]], "ja leaves the program"),
        (vec![of(0x00, 0, 0, 0)], "ld leaves the program"),
    ] {
        assert!(check(&program).unwrap_err().contains(says), "{says}");
    }
    let program = compile("tcp port 80", Link::Ethernet).unwrap();
    let code = bytecode(&program);
    let plain = |p: &[Insn]| p.iter().map(|i| (i.code, i.jt, i.jf, i.k)).collect::<Vec<_>>();
    assert_eq!(plain(&read(&code).unwrap()), plain(&program));
    assert_eq!(read(&code.replace(',', "\n")), read(&code), "both forms are read");
    for (text, says) in [
        ("", "starts with the number"),
        ("2,6 0 0 1", "2 instructions announced, 1 given"),
        ("1,6 0 0", "not four numbers"),
        ("1,6 256 0 0", "not four numbers"),
    ] {
        assert!(read(text).unwrap_err().contains(says), "{text}");
    }
}

/// A capture of these packets, as tcpdump writes it.
fn capture(link: u32, big: bool, packets: &[Vec<u8>]) -> Vec<u8> {
    let n = |n: u32| if big { n.to_be_bytes() } else { n.to_le_bytes() };
    let mut out = [n(0xa1b2_c3d4), n(0x0002_0004), n(0), n(0), n(65535), n(link)].concat();
    for p in packets {
        out.extend([n(0), n(0), n(p.len() as u32), n(p.len() as u32 + 1)].concat());
        out.extend(p);
    }
    out
}

fn input(all: Value) -> Map<String, Value> {
    all.as_object().cloned().unwrap()
}

#[test]
fn a_capture_is_read_as_it_was_written() {
    let tcp = |next: &[u8]| {
        [&[0x45, 0, 0, 40, 0, 0, 0, 0, 64, 6, 0, 0, 10, 0, 0, 1, 10, 0, 0, 9][..], next].concat()
    };
    let with = |proto: u8, next: &[u8]| {
        let mut p = tcp(next);
        p[9] = proto;
        p
    };
    let synack = [0, 80, 0xee, 0x48, 0, 0, 0, 0, 0, 0, 0, 0, 0x50, 0x12];
    let mut six =
        [&[0x60, 0, 0, 0, 0, 8, 17, 64][..], &[0; 15], &[1], &[0; 15], &[2], &[0, 53, 0, 54]]
            .concat();
    let packets = vec![
        tcp(&synack),
        tcp(&[]),
        with(1, &[]),
        with(132, &[0, 1, 0, 2]),
        with(47, &[]),
        six.clone(),
        vec![0x45, 0],
    ];
    let all = over(
        &input(json!({"expression": "tcp", "limit": 100, "trace": 1})),
        &capture(101, true, &packets),
    )
    .unwrap();
    let said: Vec<&str> =
        all["results"].as_array().unwrap().iter().map(|r| r["summary"].as_str().unwrap()).collect();
    assert_eq!(
        said,
        [
            "tcp 10.0.0.1:80 > 10.0.0.9:61000 SA",
            "tcp 10.0.0.1 > 10.0.0.9",
            "icmp 10.0.0.1 > 10.0.0.9",
            "sctp 10.0.0.1:1 > 10.0.0.9:2",
            "ip protocol 47 10.0.0.1 > 10.0.0.9",
            "udp [::1]:53 > [::2]:54",
            "ip, cut",
        ]
    );
    assert_eq!(
        (&all["packets"], &all["matched"], &all["link"]),
        (&json!(7), &json!(2), &json!("raw"))
    );
    assert_eq!(all["results"][0]["length"], packets[0].len() + 1, "the length on the wire");
    assert_eq!(
        all["trace"].as_array().unwrap().len(),
        all["results"][1]["steps"].as_u64().unwrap() as usize
    );

    six[6] = 58;
    let framed = |kind: [u8; 2], rest: &[u8]| [&[0; 12][..], &kind, rest].concat();
    let arp = [&[0; 14][..], &[10, 0, 0, 1], &[0; 6], &[10, 0, 0, 2]].concat();
    let frames = [
        framed([8, 6], &arp),
        framed([8, 6], &[]),
        framed([0x88, 0xcc], &[]),
        framed([0x86, 0xdd], &six),
    ];
    let mut file = capture(1, false, &frames);
    let seen = over(&input(json!({"expression": "arp", "limit": 3})), &file).unwrap();
    let said: Vec<&str> = seen["results"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["summary"].as_str().unwrap())
        .collect();
    assert_eq!(said, ["arp 10.0.0.1 > 10.0.0.2", "arp, cut", "link protocol 0x88cc"]);
    assert_eq!(
        (&seen["truncated"], &seen["packets"], &seen["matched"]),
        (&json!(true), &json!(4), &json!(2))
    );
    let seen = over(&input(json!({"expression": "ip6", "limit": 4})), &file).unwrap();
    let last = seen["results"].as_array().unwrap().last().unwrap();
    assert_eq!(last["summary"], "icmp6 ::1 > ::2", "{seen}");
    file.truncate(file.len() - 1);
    assert_eq!(
        over(&input(json!({"expression": "arp"})), &file).unwrap()["packets"],
        3,
        "the last one is cut off"
    );

    for (file, says) in [
        (vec![], "not a pcap file"),
        (vec![0x0a, 0x0d, 0x0d, 0x0a], "pcapng"),
        (capture(105, true, &[]), "link type 105"),
        (capture(1, true, &[])[..20].to_vec(), "no link type"),
    ] {
        assert!(
            over(&input(json!({"expression": "arp"})), &file).unwrap_err().message.contains(says)
        );
    }
}

/// Every answer to the scan, from each of its targets and ports, and packets that are none.
#[test]
fn a_derived_filter_loses_no_answer() {
    let blocks = ["10.0.0.0/30".to_owned(), "fe80::/126".into()];
    let own = ["61000".to_owned()];
    let (expression, notes) = answers(&blocks, "80,8000-8003,U:53,S:99,I:0,I:303", &own);
    assert_eq!(notes.len(), 1, "{notes:?}");
    let program =
        compile(&expression, Link::Ethernet).unwrap_or_else(|e| panic!("{expression}: {e:?}"));
    let frame = |proto: u8, from: &[u8], port: u16, to: u16, options: u8| {
        let mut p = vec![0; 12];
        if from.len() == 4 {
            p.extend([8, 0, 0x45 + options, 0, 0, 40, 0, 0, 0x40, 0, 64, proto, 0, 0]);
            p.extend([from, &[10, 9, 9, 9]].concat());
            p.extend(vec![1; usize::from(options) * 4]);
        } else {
            p.extend([0x86, 0xdd, 0x60, 0, 0, 0, 0, 20, proto, 64]);
            p.extend([from, &[9; 16]].concat());
        }
        p.extend([port.to_be_bytes(), to.to_be_bytes()].concat());
        p.extend([0; 16]);
        p
    };
    let mut link_local = [0; 16];
    (link_local[0], link_local[1]) = (0xfe, 0x80);
    for last in 0..4 {
        link_local[15] = last;
        for from in [&[10, 0, 0, last][..], &link_local] {
            for options in 0..3 {
                for (proto, port) in [(6, 80), (6, 8000), (6, 8003), (17, 53), (132, 99)] {
                    assert!(
                        passes(&program, &frame(proto, from, port, 61000, options)),
                        "{proto} {port}"
                    );
                    assert!(
                        !passes(&program, &frame(proto, from, port, 61001, options)),
                        "to another port"
                    );
                    assert!(
                        !passes(&program, &frame(proto, from, 4000, 61000, options)),
                        "from another port"
                    );
                }
                assert!(passes(&program, &frame(47, from, 0, 0, options)), "a protocol of its own");
            }
        }
    }
    assert!(!passes(&program, &frame(6, &[10, 0, 0, 4], 80, 61000, 0)), "from another host");
    assert!(passes(&program, &frame(1, &[10, 7, 7, 7], 0, 0, 0)), "an error from a router");
    assert!(passes(&program, &frame(58, &[7; 16], 0, 0, 0)), "a neighbour is found with ICMPv6");

    // What is too much to list passes as a whole, and the notes say so.
    let none: [String; 0] = [];
    let many: Vec<String> = (0..40).map(|i| format!("10.{i}.0.0/16")).collect();
    let ports = (1..50).map(|p| (p * 2).to_string()).collect::<Vec<_>>().join(",");
    for (blocks, ports, own, passes_, stops, noted) in [
        (&many[..], "80", &none[..], (6, 80), (6, 81), 3),
        (&blocks[..1], &ports, &own[..], (6, 81), (47, 0), 2),
        (&blocks[..1], &format!("{ports},I:303"), &own[..], (47, 0), (6, 0), 2),
        (&blocks[..1], "0-65535", &["61000-61015".to_owned()][..], (6, 7), (17, 7), 1),
    ] {
        let (expression, notes) = answers(blocks, ports, own);
        let program = compile(&expression, Link::Ethernet).unwrap();
        assert!(
            passes(&program, &frame(passes_.0, &[10, 0, 0, 1], passes_.1, 61000, 0)),
            "{expression}"
        );
        if stops.1 != 0 || stops.0 == 47 {
            assert!(
                !passes(&program, &frame(stops.0, &[10, 0, 0, 1], stops.1, 61000, 0)),
                "{expression}"
            );
        }
        assert_eq!(notes.len(), noted, "{notes:?}");
    }
    assert_eq!(answers(&blocks, "I:0", &none).0, "arp or icmp or icmp6");
}

#[tokio::test(flavor = "multi_thread")]
async fn filters_over_the_api() {
    let s = Server::offline().await;
    let compiled = s.call("bpf.compile", json!({"expression": "tcp src port 80"})).await.json();
    let code = &compiled["bytecode"];
    let (first, last) =
        (&compiled["instructions"][0], compiled["instructions"].as_array().unwrap().last());
    assert_eq!(
        (&first["op"], &first["arg"], &first["next"]),
        (&json!("ldh"), &json!("[12]"), &json!([1]))
    );
    assert_eq!((&first["from"], &first["to"]), (&json!(0), &json!(15)), "where it came from");
    assert_eq!(last.unwrap()["op"], "ret");
    // Each instruction names the words it came from; only the verdict at the end belongs to them all.
    let filter = "tcp and (src port 80 or src portrange 8000-8003)";
    let long = s.call("bpf.compile", json!({"expression": filter})).await.json();
    let (mut words, mut verdicts) = (BTreeSet::new(), 0);
    for instruction in long["instructions"].as_array().unwrap() {
        match (instruction["from"].as_u64(), instruction["to"].as_u64()) {
            (Some(from), Some(to)) => {
                words.insert(&filter[from as usize..to as usize]);
            }
            _ => {
                assert_eq!(instruction["op"], "ret", "{instruction}");
                verdicts += 1;
            }
        }
    }
    assert_eq!(words, BTreeSet::from(["tcp", "src port 80", "src portrange 8000-8003"]));
    assert_eq!(verdicts, 2);
    let again = s.call("bpf.compile", json!({"bytecode": code})).await.json();
    assert_eq!(&again["bytecode"], code);
    let refused = s.call("bpf.compile", json!({"expression": "tcp prot 80"})).await;
    assert_eq!((refused.status, refused.code()), (400, "invalid_input".into()));
    assert!(refused.json()["error"]["details"][0].as_str().unwrap().starts_with("1:5: "));
    for input in [
        json!({}),
        json!({"expression": "tcp", "bytecode": code}),
        json!({"bytecode": "1,0 0 0 0"}),
    ] {
        assert_eq!(s.call("bpf.compile", input).await.code(), "invalid_input");
    }

    let words = s.call("bpf.language", json!({})).await.json();
    let syn = words["words"].as_array().unwrap().iter().find(|w| w["name"] == "tcp-syn");
    assert_eq!(syn, Some(&json!({"name": "tcp-syn", "kind": "number", "value": 2})));

    let raw = capture(
        101,
        false,
        &[vec![0x45, 0, 0, 20, 0, 0, 0, 0, 64, 6, 0, 0, 10, 0, 0, 1, 10, 0, 0, 2]],
    );
    let ran =
        s.call("bpf.run", json!({"expression": "tcp", "data": BASE64.encode(raw)})).await.json();
    assert_eq!(
        (&ran["matched"], &ran["link"]),
        (&json!(1), &json!("raw")),
        "the file says the link"
    );
    assert_eq!(
        s.call("bpf.run", json!({"expression": "tcp", "data": "AAAA"})).await.code(),
        "invalid_input"
    );

    let scan = json!({"range": ["10.0.0.0/30"], "ports": "80", "adapter-port": ["61000-61015"]});
    let derived = s.call("bpf.derive", scan).await.json();
    let want = "arp or icmp or icmp6 or (((tcp src port 80) and (dst portrange 61000-61015)) and (src net 10.0.0.0/30))";
    assert_eq!(derived["expression"], want);
    let tagged = json!({"range": ["10.0.0.0/30"], "ports": "80", "vlan": [10]});
    let derived = s.call("bpf.derive", tagged).await.json();
    assert_eq!(derived["expression"], "ether proto 0x8100 or arp or ip or ip6");
    assert!(derived["notes"][0].as_str().unwrap().contains("VLAN"), "{derived}");
}

#[tokio::test(flavor = "multi_thread")]
async fn a_derived_filter_is_one_masscan_takes() {
    let dir = Dir::new();
    let e = engine(&dir, real(), policy(&[])).await;
    let mut scan = json!({"range": ["10.0.0.0/30"], "ports": "80", "offline": true, "wait": 0});
    let filter = e.call("bpf.derive", scan.clone(), "test", None).await.unwrap();
    scan["bpf"] = filter["expression"].clone();
    let done = e.call("scan.run", scan, "test", None).await.unwrap();
    assert_eq!(done["job"]["state"], "succeeded", "{done}");
}
