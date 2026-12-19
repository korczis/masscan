mod common;
use common::*;
use packet::batch::{self, Record};
use packet::pipeline::{Matcher, Pipeline, RULES, Rule, Settings, shown};
use packet::plan::Kind;
use packet::pool::Pool;
use packet::source::{Fill, Loss, Recorded, Source};
use serde_json::Value;

const SETTINGS: Settings =
    Settings { source: 1, most_flows: 100, idle: 60_000_000_000, reassembly: 1 << 20 };

fn port(p: u16) -> Option<Matcher> {
    Some(Box::new(move |link, data: &[u8], _| {
        let q = packet::decode::Packet::decode(link, data, data.len() as u32);
        q.sport == p || q.dport == p
    }))
}

fn rule(name: &str, input: Kind, filter: Option<Matcher>) -> Rule {
    Rule { name: name.into(), input, filter, payload: 0 }
}

/// Every record each rule got, reading the capture in buffers of four packets.
fn run(p: &mut Pipeline, file: Vec<u8>, losses: &[Loss]) -> Vec<Vec<Record>> {
    let mut source = Recorded::open(std::io::Cursor::new(file), 65535).unwrap();
    let pool = Pool::new(2, 1 << 16, 4);
    let mut all: Vec<Vec<Record>> = p.rules().map(|_| Vec::new()).collect();
    let mut turn = 0;
    loop {
        let mut filling = pool.take().unwrap();
        let end = source.fill(filling.buffer()).unwrap();
        let lease = filling.share();
        let loss = losses.get(turn).copied().unwrap_or(source.loss());
        turn += 1;
        for (i, records) in p.batch(&lease, loss).into_iter().enumerate() {
            all[i].extend(records);
        }
        if end != Fill::More {
            break;
        }
    }
    for (i, records) in p.finish().into_iter().enumerate() {
        all[i].extend(records);
    }
    all
}

fn body(r: &Record) -> Value {
    serde_json::from_slice(&r.body).unwrap()
}

const ASKED: &[u8] = b"GET /x HTTP/1.1\r\nHost: example.com\r\n\r\n";
const SAID: &[u8] = b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nok";

fn conversation() -> Vec<Vec<u8>> {
    let (asked, said) = (ASKED.len() as u32, SAID.len() as u32);
    vec![
        segment(false, 100, SYN, b""),
        segment(true, 500, SYN | ACK, b""),
        segment(false, 101, ACK | PSH, ASKED),
        segment(true, 501, ACK | PSH, SAID),
        segment(false, 101 + asked, FIN | ACK, b""),
        segment(true, 501 + said, FIN | ACK, b""),
    ]
}

#[test]
fn one_capture_feeds_each_rule_what_it_asked_for() {
    let mut dns = ipv4(
        A,
        B,
        17,
        &udp(40001, 53, &{
            let mut m = vec![0, 9, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0];
            m.extend([
                7, b'e', b'x', b'a', b'm', b'p', b'l', b'e', 3, b'c', b'o', b'm', 0, 0, 1, 0, 1,
            ]);
            m
        }),
    );
    dns = ether(0x0800, &dns);
    let mut packets = conversation();
    packets.insert(2, dns);
    let mut p = Pipeline::new(
        None,
        vec![
            rule("meta", Kind::Packet, port(80)),
            rule("dns", Kind::Dns, port(53)),
            rule("flows", Kind::Flow, None),
            rule("http", Kind::Http, port(80)),
            Rule { payload: 3, ..rule("bytes", Kind::Packet, port(80)) },
        ],
        SETTINGS,
    )
    .unwrap();
    assert!(p.plan.has("http") && p.plan.has("dns") && p.plan.has("streams"));
    let got = run(&mut p, pcap(1, &packets), &[]);
    assert_eq!(got[0].len(), 6);
    assert!(got[0].iter().all(|r| r.kind == batch::PACKET && r.body.is_empty()));
    assert_eq!(got[0][2].sport, 40000);
    assert_eq!(got[4][2].body, b"GET");
    assert_eq!(got[1].len(), 1);
    assert_eq!(body(&got[1][0])["questions"][0]["name"], "example.com");
    let flows: Vec<_> = got[2].iter().map(|r| body(r)["event"].clone()).collect();
    assert_eq!(flows, ["start", "start", "end", "end"]);
    let ends: Vec<_> =
        got[2].iter().filter(|r| body(r)["event"] == "end").map(|r| (r.dport, body(r))).collect();
    assert_eq!((ends[0].0, ends[0].1["why"].clone()), (80, "fin".into()));
    assert_eq!(ends[0].1["packets"], serde_json::json!([3, 3]));
    assert_eq!((ends[1].0, ends[1].1["why"].clone()), (53, "end-of-capture".into()));
    let http: Vec<_> = got[3].iter().map(body).collect();
    assert_eq!(http.len(), 2);
    assert_eq!((http[0]["target"].clone(), http[1]["status"].clone()), ("/x".into(), 200.into()));
    assert_eq!(got[3][1].flags & batch::REVERSE, batch::REVERSE);
    assert_eq!(shown(&got[3][0]), ("192.0.2.1".into(), "198.51.100.2".into()));
    let c = p.counters;
    assert_eq!((c.frames, c.matched, c.http_messages, c.flows), (7, 7, 2, 2));
    assert_eq!(c.records, got.iter().map(|r| r.len() as u64).sum::<u64>());
}

#[test]
fn the_operators_filter_comes_first() {
    let mut p = Pipeline::new(port(53), vec![rule("meta", Kind::Packet, None)], SETTINGS).unwrap();
    let got = run(&mut p, pcap(1, &conversation()), &[]);
    assert!(got[0].is_empty());
    assert_eq!((p.counters.outside, p.counters.matched), (6, 0));
    assert!(!p.plan.has("flows"), "a packet counter does not pay for flows");
}

#[test]
fn a_reset_ends_the_flow_and_problems_are_counted() {
    let mut cut = segment(false, 1, ACK, &[0; 50]);
    cut.truncate(40);
    let mut frag = ipv4(A, B, 17, &udp(1, 53, b"x"));
    frag[6] = 0x20;
    let mut broken = ipv4(A, B, 6, &tcp(1, 2, 3, ACK, b""));
    broken[0] = 0x44;
    let packets = vec![
        segment(false, 1, SYN, b""),
        segment(true, 9, RST, b""),
        cut,
        ether(0x0800, &frag),
        ether(0x0800, &broken),
        ether(0x86dd, &[0; 4]),
    ];
    let mut p = Pipeline::new(
        None,
        vec![rule("flows", Kind::Flow, None), rule("dns", Kind::Dns, None)],
        SETTINGS,
    )
    .unwrap();
    let got = run(&mut p, pcap(1, &packets), &[]);
    assert_eq!(body(&got[0][1])["why"], "rst");
    let c = p.counters;
    // The short frame was recorded whole, so it is broken, not cut.
    assert_eq!((c.broken, c.fragments, c.cut), (3, 1, 0));
    assert_eq!(got[1].len(), 1, "the fragment is not a whole DNS message, and is said to be");
    assert_eq!(got[1][0].flags & batch::INCOMPLETE, batch::INCOMPLETE);
    assert_eq!(c.dns_unparsed, 1);
}

#[test]
fn a_reset_ends_a_flow_without_streams_too() {
    let mut p = Pipeline::new(None, vec![rule("flows", Kind::Flow, None)], SETTINGS).unwrap();
    let got = run(
        &mut p,
        pcap(1, &[segment(false, 1, ACK, b"x"), segment(true, 9, RST | ACK, b"")]),
        &[],
    );
    let events: Vec<_> = got[0].iter().map(|r| body(r)["why"].clone()).collect();
    assert_eq!(events, [Value::Null, "rst".into()]);
    let mut p = Pipeline::new(None, vec![rule("flows", Kind::Flow, None)], SETTINGS).unwrap();
    let got = run(&mut p, pcap(1, &conversation()), &[]);
    assert_eq!(body(&got[0][1])["why"], "fin", "both sides said FIN");
}

#[test]
fn quiet_flows_end_in_the_captures_own_time_and_the_oldest_gives_way() {
    let mut p = Pipeline::new(
        None,
        vec![rule("flows", Kind::Flow, None)],
        Settings { most_flows: 2, idle: 5_000_000_000, ..SETTINGS },
    )
    .unwrap();
    let file = pcap_timed(
        1,
        &[
            (0, ether(0x0800, &ipv4(A, B, 17, &udp(1, 1, b"")))),
            (1, ether(0x0800, &ipv4(A, B, 17, &udp(2, 2, b"")))),
            (2, ether(0x0800, &ipv4(A, B, 17, &udp(3, 3, b"")))),
            (3, ether(0x0800, &ipv4(A, B, 17, &udp(4, 4, b"")))),
            (20, ether(0x0800, &ipv4(A, B, 17, &udp(5, 5, b"")))),
        ],
    );
    let got = run(&mut p, file, &[]);
    let ends: Vec<_> = got[0]
        .iter()
        .filter(|r| body(r)["event"] == "end")
        .map(|r| (r.sport, body(r)["why"].as_str().unwrap().to_owned()))
        .collect();
    assert_eq!(
        ends,
        [
            (1, "evicted".into()),
            (2, "evicted".into()),
            (3, "idle".into()),
            (4, "idle".into()),
            (5, "end-of-capture".into())
        ]
    );
    assert_eq!(p.counters.evicted, 2);
}

#[test]
fn lost_packets_open_a_new_epoch_and_flows_from_before_are_uncertain() {
    let mut p = Pipeline::new(None, vec![rule("flows", Kind::Flow, None)], SETTINGS).unwrap();
    let packets: Vec<_> = (0..8).map(|i| segment(false, i, ACK, b"")).collect();
    let lost = Loss { received: Some(4), kernel: Some(3), interface: None };
    let got = run(&mut p, pcap(1, &packets), &[Loss::default(), lost, lost]);
    assert_eq!(p.counters.epoch, 1, "the same count again is no new loss");
    let end = got[0].last().unwrap();
    assert_eq!(end.flags & batch::UNCERTAIN, batch::UNCERTAIN);
    assert_eq!(got[0][0].flags & batch::UNCERTAIN, 0);
}

#[test]
fn a_rule_that_starts_matching_later_hears_of_the_flow_then() {
    let mut p = Pipeline::new(
        None,
        vec![
            rule("flows", Kind::Flow, None),
            rule("late", Kind::Flow, Some(Box::new(|_, d: &[u8], _| d.len() > 60))),
        ],
        SETTINGS,
    )
    .unwrap();
    let got =
        run(&mut p, pcap(1, &[segment(false, 1, ACK, b""), segment(false, 2, ACK, &[1; 20])]), &[]);
    assert_eq!(got[1].len(), 2);
    assert_eq!(body(&got[1][0])["packets"], serde_json::json!([2, 0]));
}

#[test]
fn http_through_a_lost_segment_is_incomplete() {
    let mut packets = conversation();
    let head = b"HTTP/1.1 200 OK\r\nContent-Length: 9\r\n\r\nab";
    let after = 501 + head.len() as u32;
    packets[3] = segment(true, 501, ACK, head);
    packets[5] = segment(true, after + 5, FIN | ACK, b"");
    packets.insert(4, segment(true, after + 2, ACK, b"ghi"));
    let mut p = Pipeline::new(None, vec![rule("http", Kind::Http, None)], SETTINGS).unwrap();
    let got = run(&mut p, pcap(1, &packets), &[]);
    let answer = got[0].iter().find(|r| r.flags & batch::REVERSE != 0).unwrap();
    assert_eq!(answer.flags & batch::INCOMPLETE, batch::INCOMPLETE);
    assert_eq!(
        (body(answer)["missing"].clone(), body(answer)["body-length"].clone()),
        (2.into(), 5.into()),
        "the length counts what was seen"
    );
}

#[test]
fn too_many_rules_are_refused() {
    let rules: Vec<Rule> = (0..=RULES).map(|i| rule(&i.to_string(), Kind::Packet, None)).collect();
    assert!(Pipeline::new(None, rules, SETTINGS).err().unwrap().contains("at most 64"));
}

#[test]
fn a_reset_ends_a_stream_too_and_packets_need_no_flow_table() {
    let mut p = Pipeline::new(None, vec![rule("http", Kind::Http, None)], SETTINGS).unwrap();
    let got = run(
        &mut p,
        pcap(1, &[segment(false, 1, ACK, b"GET / HTTP/1.1\r\n"), segment(true, 9, RST, b"")]),
        &[],
    );
    assert_eq!(got[0].len(), 0, "a head cut off by a reset is no message");
    assert_eq!(p.counters.flows, 1);
    let mut p = Pipeline::new(None, vec![rule("meta", Kind::Packet, None)], SETTINGS).unwrap();
    let got = run(&mut p, pcap(1, &[segment(false, 1, ACK, b"")]), &[]);
    assert_eq!((got[0].len(), got[0][0].flow), (1, 0));
}

#[test]
fn a_table_holds_at_least_one_flow() {
    let mut p = Pipeline::new(
        None,
        vec![rule("flows", Kind::Flow, None)],
        Settings { most_flows: 0, ..SETTINGS },
    )
    .unwrap();
    let got = run(
        &mut p,
        pcap(
            1,
            &[
                segment(false, 1, ACK, b""),
                segment(true, 1, ACK, b""),
                ether(0x0800, &ipv4(A, B, 17, &udp(1, 1, b""))),
            ],
        ),
        &[],
    );
    let whys: Vec<_> = got[0].iter().map(|r| body(r)["why"].clone()).collect();
    assert_eq!(whys, [Value::Null, "evicted".into(), Value::Null, "end-of-capture".into()]);
}

#[test]
fn flows_open_at_the_end_close_in_the_order_they_began() {
    let mut p = Pipeline::new(None, vec![rule("flows", Kind::Flow, None)], SETTINGS).unwrap();
    let packets: Vec<_> = [7u16, 3, 5]
        .iter()
        .map(|port| ether(0x0800, &ipv4(A, B, 17, &udp(*port, 9, b""))))
        .collect();
    let got = run(&mut p, pcap(1, &packets), &[]);
    let ends: Vec<_> =
        got[0].iter().filter(|r| body(r)["event"] == "end").map(|r| r.sport).collect();
    assert_eq!(ends, [7, 3, 5]);
}

/// What a table of `most` flows and `idle` seconds must say, computed the plain way: every flow
/// looked at for each decision. The table keeps an index instead; both must end the same flows,
/// in the same order, for the same reason.
fn ends_by_scanning(packets: &[(u16, u32)], most: usize, idle: u32) -> Vec<(u16, String)> {
    // A flow open in the model: its port, number and the time of its last packet.
    let mut open: Vec<(u16, u64, u32)> = Vec::new();
    let mut ends: Vec<(u16, String)> = Vec::new();
    let mut next = 1;
    let expire = |open: &mut Vec<(u16, u64, u32)>, ends: &mut Vec<(u16, String)>, now: u32| {
        let mut quiet: Vec<_> =
            open.iter().filter(|f| now.saturating_sub(f.2) > idle).copied().collect();
        quiet.sort_by_key(|f| f.1);
        for f in quiet {
            open.retain(|g| g.0 != f.0);
            ends.push((f.0, "idle".into()));
        }
    };
    for (at, &(port, time)) in packets.iter().enumerate() {
        if !open.iter().any(|f| f.0 == port) && open.len() >= most {
            expire(&mut open, &mut ends, time);
            if open.len() >= most {
                let oldest = *open.iter().min_by_key(|f| (f.2, f.1)).unwrap();
                open.retain(|g| g.0 != oldest.0);
                ends.push((oldest.0, "evicted".into()));
            }
        }
        match open.iter_mut().find(|f| f.0 == port) {
            Some(f) => f.2 = time,
            None => {
                open.push((port, next, time));
                next += 1;
            }
        }
        // `run` reads 4 frames a batch, and the end of each batch ends the flows that went quiet.
        if at % 4 == 3 || at + 1 == packets.len() {
            expire(&mut open, &mut ends, time);
        }
    }
    open.sort_by_key(|f| f.1);
    ends.extend(open.iter().map(|f| (f.0, "end-of-capture".to_owned())));
    ends
}

proptest::proptest! {
    #![proptest_config(proptest::prelude::ProptestConfig::with_cases(200))]
    #[test]
    fn the_quiet_index_ends_the_flows_a_scan_would(
        steps in proptest::collection::vec((1u16..7, 0u32..4), 1..40),
        most in 1usize..5,
    ) {
        let mut time = 0;
        let packets: Vec<(u16, u32)> = steps.iter().map(|&(port, dt)| { time += dt; (port, time) }).collect();
        let frames: Vec<_> = packets
            .iter()
            .map(|&(port, at)| (at, ether(0x0800, &ipv4(A, B, 17, &udp(port, port, b"")))))
            .collect();
        let mut p = Pipeline::new(None, vec![rule("flows", Kind::Flow, None)], Settings { most_flows: most, idle: 5_000_000_000, ..SETTINGS }).unwrap();
        let got = run(&mut p, pcap_timed(1, &frames), &[]);
        let ends: Vec<_> = got[0]
            .iter()
            .filter(|r| body(r)["event"] == "end")
            .map(|r| (r.sport, body(r)["why"].as_str().unwrap().to_owned()))
            .collect();
        proptest::prop_assert_eq!(ends, ends_by_scanning(&packets, most, 5));
    }
}

#[test]
fn a_broken_datagram_of_another_port_is_no_dns_message() {
    // Its ports are read, and are not DNS's: a DNS rule hears nothing of it.
    let mut short = ether(0x0800, &ipv4(A, B, 17, &udp(9, 9, b"not dns at all")));
    short.truncate(short.len() - 4);
    // A fragment after the first has no ports to read, so it may still be DNS, and is said.
    let mut later = ipv4(A, B, 17, &udp(1, 53, b"x"));
    later[6] = 0x00;
    later[7] = 0x10;
    let mut p = Pipeline::new(None, vec![rule("dns", Kind::Dns, None)], SETTINGS).unwrap();
    let got = run(&mut p, pcap(1, &[short, ether(0x0800, &later)]), &[]);
    let errors: Vec<_> = got[0].iter().map(|r| body(r)["error"].clone()).collect();
    assert_eq!(errors, ["the datagram is not whole"], "only the fragment is said");
    assert_eq!(p.counters.dns_unparsed, 1);
}
