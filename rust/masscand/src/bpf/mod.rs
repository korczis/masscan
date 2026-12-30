//! Packet filters: a compiler for expressions as tcpdump takes them, a machine that runs the
//! program over a capture, and the filter that lets through just the answers to a scan. All of it
//! is this server's own code: nothing here opens an adapter, and no library is asked.

mod r#gen;
pub mod lang;
pub mod machine;

use crate::fault::Fault;
use lang::{Link, parse};
use machine::{Insn, bytecode, listing, read, run};
use serde_json::{Value, json};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

/// Bytes a matching packet is kept with; tcpdump's own choice.
pub const SNAP: u32 = 262_144;

impl Link {
    pub fn named(name: &str) -> Self {
        if name == "raw" { Self::Raw } else { Self::Ethernet }
    }

    pub const fn name(self) -> &'static str {
        match self {
            Self::Ethernet => "ethernet",
            Self::Raw => "raw",
        }
    }
}

/// The program of an expression. A refusal's first detail starts with the line and the column.
pub fn compile(expression: &str, link: Link) -> Result<Vec<Insn>, Fault> {
    let refused = |detail: String| Fault::invalid("the filter does not compile").with(vec![detail]);
    let cond = parse(expression, link).map_err(|p| refused(p.to_string()))?;
    r#gen::program(&cond, SNAP).map_err(|e| refused(format!("1:1: {e}")))
}

/// The program a caller means: an expression to compile, or bytecode to read.
pub fn given(input: &serde_json::Map<String, Value>, link: Link) -> Result<Vec<Insn>, Fault> {
    let text = |name: &str| input.get(name).and_then(Value::as_str);
    match (text("expression"), text("bytecode")) {
        (Some(expression), None) => compile(expression, link),
        (None, Some(code)) => {
            read(code).map_err(|e| Fault::invalid("no program a kernel would load").with(vec![e]))
        }
        _ => Err(Fault::invalid("send either expression or bytecode")),
    }
}

/// A program for every surface.
pub fn program(program: &[Insn], link: Link) -> Value {
    json!({"link": link.name(), "instructions": listing(program), "bytecode": bytecode(program)})
}

/// The words an expression is made of, for an editor and for a caller that writes one.
pub fn language() -> Value {
    let word = |(name, kind, value)| json!({"name": name, "kind": kind, "value": value});
    json!({"words": lang::words().map(word).collect::<Vec<_>>()})
}

struct Packet<'a> {
    /// Its length on the wire; the capture may hold less.
    length: u32,
    data: &'a [u8],
}

/// The packets of a pcap file, and what they start with.
fn packets(file: &[u8]) -> Result<(Link, Vec<Packet<'_>>), Fault> {
    let word = |at: usize| file.get(at..at + 4).map(|b| [b[0], b[1], b[2], b[3]]);
    let big = match word(0) {
        Some([0xa1, 0xb2, 0xc3, 0xd4] | [0xa1, 0xb2, 0x3c, 0x4d]) => true,
        Some([0xd4, 0xc3, 0xb2, 0xa1] | [0x4d, 0x3c, 0xb2, 0xa1]) => false,
        Some([0x0a, 0x0d, 0x0d, 0x0a]) => {
            return Err(Fault::invalid("a pcapng file; write it as pcap: tcpdump -r in -w out"));
        }
        _ => return Err(Fault::invalid("not a pcap file")),
    };
    let number = |at: usize| {
        word(at).map(|b| if big { u32::from_be_bytes(b) } else { u32::from_le_bytes(b) })
    };
    let link = match number(20).map(|n| n & 0xffff) {
        Some(1) => Link::Ethernet,
        Some(12 | 14 | 101) => Link::Raw,
        other => {
            let other = other.map_or("no link type".into(), |n| format!("link type {n}"));
            return Err(Fault::invalid(format!("{other}: only Ethernet and raw IP are read")));
        }
    };
    let (mut out, mut at) = (Vec::new(), 24);
    // A capture that was cut off ends with part of a packet; the others are whole.
    while let (Some(held), Some(length)) = (number(at + 8), number(at + 12)) {
        let Some(data) = file.get(at + 16..).and_then(|rest| rest.get(..held as usize)) else {
            break;
        };
        out.push(Packet { length, data });
        at += 16 + held as usize;
    }
    Ok((link, out))
}

/// Who sent a packet to whom, in a line.
fn summary(link: Link, data: &[u8]) -> String {
    let start = if link == Link::Ethernet { 14 } else { 0 };
    let half = |at: usize| data.get(at..at + 2).map(|b| u16::from_be_bytes([b[0], b[1]]));
    let kind = match link {
        Link::Ethernet => half(12).unwrap_or(0),
        Link::Raw => [0x0800, 0x86dd][usize::from(data.first().is_some_and(|b| b >> 4 == 6))],
    };
    let ip = |at: usize, long: usize| -> Option<IpAddr> {
        let bytes = data.get(start + at..start + at + long)?;
        let four = <[u8; 4]>::try_from(bytes).map(|b| IpAddr::V4(Ipv4Addr::from(b)));
        four.ok().or_else(|| <[u8; 16]>::try_from(bytes).ok().map(|b| Ipv6Addr::from(b).into()))
    };
    let (from, to, proto, next) = match kind {
        0x0800 => {
            let header = data.get(start).map_or(20, |b| usize::from(b & 0xf) * 4);
            (ip(12, 4), ip(16, 4), data.get(start + 9), start + header)
        }
        0x86dd => (ip(8, 16), ip(24, 16), data.get(start + 6), start + 40),
        0x0806 => {
            let (Some(from), Some(to)) = (ip(14, 4), ip(24, 4)) else { return "arp, cut".into() };
            return format!("arp {from} > {to}");
        }
        other => return format!("link protocol 0x{other:04x}"),
    };
    let (Some(from), Some(to), Some(proto)) = (from, to, proto) else { return "ip, cut".into() };
    let name = match proto {
        1 => "icmp",
        6 => "tcp",
        17 => "udp",
        58 => "icmp6",
        132 => "sctp",
        other => return format!("ip protocol {other} {from} > {to}"),
    };
    if let (true, Some(a), Some(b)) = (matches!(proto, 6 | 17 | 132), half(next), half(next + 2)) {
        let flags = data.get(next + 13).filter(|_| *proto == 6).map_or(String::new(), |bits| {
            let names = "FSRPAUEC".chars().enumerate().filter(|(i, _)| bits >> i & 1 == 1);
            format!(" {}", names.map(|(_, c)| c).collect::<String>())
        });
        let (a, b) = ((from, a), (to, b));
        return format!(
            "{name} {} > {}{flags}",
            std::net::SocketAddr::from(a),
            std::net::SocketAddr::from(b)
        );
    }
    format!("{name} {from} > {to}")
}

/// Runs a filter over a capture: what it lets through, and the steps it took for one packet.
pub fn over(input: &serde_json::Map<String, Value>, file: &[u8]) -> Result<Value, Fault> {
    let (link, all) = packets(file)?;
    let code = given(input, link)?;
    let number = |name: &str| input.get(name).and_then(Value::as_u64).map(|n| n as usize);
    let (limit, traced) = (number("limit").unwrap_or(0), number("trace"));
    let (mut matched, mut shown, mut steps, mut trace) = (0, Vec::new(), 0u64, Vec::new());
    for (i, packet) in all.iter().enumerate() {
        let mut took = 0u64;
        let kept = run(&code, packet.data, packet.length, |step| {
            took += 1;
            if traced == Some(i) {
                trace.push(json!({"pc": step.pc, "a": step.a, "x": step.x}));
            }
        });
        steps += took;
        matched += usize::from(kept > 0);
        if shown.len() < limit {
            shown.push(json!({
                "index": i, "matched": kept > 0, "length": packet.length, "steps": took,
                "summary": summary(link, packet.data),
            }));
        }
    }
    let mut out = program(&code, link);
    out["packets"] = json!(all.len());
    out["matched"] = json!(matched);
    out["steps"] = json!(steps);
    out["truncated"] = json!(all.len() > shown.len());
    out["results"] = json!(shown);
    out["trace"] = json!(trace);
    Ok(out)
}

/// The filter for a scan with VLAN tags. Whether the system hands the tag over in the packet or
/// beside it differs, so both kinds pass, and every answer with them.
pub fn tagged() -> (String, Vec<String>) {
    let note = "with a VLAN tag every IP packet passes: the tag moves the fields a narrower filter would read";
    ("ether proto 0x8100 or arp or ip or ip6".into(), vec![note.into()])
}

/// Beyond this many ports or blocks the filter would cost more than it saves.
const MANY: usize = 32;

/// The expression that lets through every answer to a scan of these CIDR blocks and ports (as
/// masscan echoes them) sent from the port or ports `own`, and what else it lets through. It may
/// pass too much, never too little: masscan resolves its router over ARP, and an ICMP error comes
/// from a router nobody listed.
pub fn answers(blocks: &[String], ports: &str, own: &[String]) -> (String, Vec<String>) {
    const ALWAYS: &str = "arp or icmp or icmp6";
    let mut notes = vec![
        "ARP and ICMP always pass: masscan finds its router with the one, and routers report errors with the other".to_owned(),
    ];
    // What a scan of IP protocols gets back has no port; the others have.
    let (mut ported, mut plain) = (Vec::new(), Vec::new());
    for item in ports.split(',').map(str::trim).filter(|p| !p.is_empty()) {
        let (kind, range) = item.split_once(':').unwrap_or(("T", item));
        let (low, high) = range.split_once('-').unwrap_or((range, range));
        let proto = match kind {
            "T" => "tcp",
            "U" => "udp",
            "S" => "sctp",
            // ICMP types, and from 256 on the protocols of a scan of IP protocols.
            _ => {
                let number = |n: &str| n.parse::<u16>().unwrap_or(0);
                let beyond = (number(low)..=number(high)).filter_map(|n| n.checked_sub(256));
                plain.extend(beyond.map(|n| format!("proto {n}")));
                continue;
            }
        };
        ported.push(match (low, high) {
            ("0", "65535") => proto.to_owned(),
            (low, high) if low == high => format!("{proto} src port {low}"),
            _ => format!("{proto} src portrange {low}-{high}"),
        });
    }
    let any = |list: &[String]| format!("({})", list.join(" or "));
    let mut parts = Vec::new();
    if ported.len() + plain.len() > MANY {
        notes.push(format!("more than {MANY} ranges of ports, so answers from any port pass"));
        if !plain.is_empty() {
            plain = vec!["ip".into(), "ip6".into()];
        }
        ported = ["tcp", "udp", "sctp"].map(str::to_owned).to_vec();
    }
    if !ported.is_empty() && !own.is_empty() {
        let to = |port: &String| {
            format!("dst {} {port}", if port.contains('-') { "portrange" } else { "port" })
        };
        let own = any(&own.iter().map(to).collect::<Vec<_>>());
        ported = vec![format!("{} and {own}", any(&ported))];
    } else if !ported.is_empty() {
        notes.push("name an adapter-port to let only answers to that port pass".into());
    }
    ported.append(&mut plain);
    if ported.is_empty() {
        return (ALWAYS.into(), notes);
    }
    parts.push(any(&ported));
    if blocks.len() > MANY {
        notes.push(format!(
            "more than {MANY} blocks of addresses, so answers from any address pass"
        ));
    } else {
        parts.push(any(&blocks.iter().map(|b| format!("src net {b}")).collect::<Vec<_>>()));
    }
    (format!("{ALWAYS} or ({})", parts.join(" and ")), notes)
}
