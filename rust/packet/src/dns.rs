//! One DNS message in one UDP datagram (RFC 1035, AAAA from RFC 3596). DNS over TCP, TLS or HTTPS
//! and the contents of EDNS options are not read.

use crate::decode::Bytes;
use serde_json::{Value, json};
use std::fmt::Write;
use std::net::{Ipv4Addr, Ipv6Addr};

/// Ports where a datagram is taken for DNS. It still has to parse as one.
pub const PORTS: [u16; 2] = [53, 5353];
/// Most questions and answers that are described; the rest is counted.
const MOST: u16 = 64;
/// Most bytes of JSON the questions and answers of one message are described in. Names that point
/// back at a long name make a small datagram describe as much larger text; what does not fit is
/// counted with the rest.
pub const JSON_BYTES: usize = 16 << 10;

/// Reads a name at `at`: its text, and where the next field starts.
fn name(all: Bytes<'_>, mut at: usize) -> Option<(String, usize)> {
    let (mut out, mut after, mut jumps) = (String::new(), None, 0);
    loop {
        let size = usize::from(all.byte(at)?);
        match size >> 6 {
            0 if size == 0 => break,
            0 => {
                for byte in all.get(at + 1, size)? {
                    // What a terminal or a page could take for more than text is written out.
                    match byte {
                        b'!'..=b'~' if !b".\\\"".contains(byte) => out.push(char::from(*byte)),
                        _ => write!(out, "\\{byte:03}").ok()?,
                    }
                }
                out.push('.');
                at += 1 + size;
            }
            3 => {
                let to = usize::from(all.half(at)? & 0x3fff);
                after = after.or(Some(at + 2));
                jumps += 1;
                // Only backwards, and not for ever.
                if to >= at || jumps > 16 {
                    return None;
                }
                at = to;
            }
            _ => return None,
        }
        if out.len() > 1024 {
            return None;
        }
    }
    let end = after.unwrap_or(at + 1);
    let text = if out.is_empty() { ".".into() } else { out.trim_end_matches('.').into() };
    Some((text, end))
}

fn kind(number: u16) -> String {
    let known = match number {
        1 => "A",
        2 => "NS",
        5 => "CNAME",
        6 => "SOA",
        12 => "PTR",
        15 => "MX",
        16 => "TXT",
        28 => "AAAA",
        33 => "SRV",
        41 => "OPT",
        65 => "HTTPS",
        255 => "ANY",
        _ => return format!("TYPE{number}"),
    };
    known.into()
}

fn class(number: u16) -> String {
    // The highest bit is multicast DNS saying "ask by unicast" or "this replaces the old".
    if number & 0x7fff == 1 { "IN".into() } else { format!("CLASS{number}") }
}

fn data(all: Bytes<'_>, number: u16, at: usize, size: usize) -> Option<String> {
    let raw = all.get(at, size)?;
    Some(match (number, raw) {
        (1, [a, b, c, d]) => Ipv4Addr::new(*a, *b, *c, *d).to_string(),
        (28, raw) if size == 16 => Ipv6Addr::from(<[u8; 16]>::try_from(raw).ok()?).to_string(),
        (2 | 5 | 12, _) => name(all, at)?.0,
        (15, _) => format!("{} {}", all.half(at)?, name(all, at + 2)?.0),
        _ => format!("{size} bytes"),
    })
}

/// The message as handlers get it, or `None` if this is no DNS message.
pub fn parse(datagram: &[u8]) -> Option<Value> {
    let all = Bytes(datagram);
    let flags = all.half(2)?;
    let [asked, answered] = [4, 6].map(|at| all.half(at));
    let (asked, answered) = (asked?, answered?);
    let (mut at, mut questions, mut answers) = (12, Vec::new(), Vec::new());
    let mut spent = 0;
    // Keeps what fits in JSON_BYTES; once one does not, nothing after it is described.
    let mut fits = |item: Value, into: &mut Vec<Value>| {
        spent += item.to_string().len();
        let room = spent <= JSON_BYTES;
        if room {
            into.push(item);
        }
        room
    };
    all.get(0, at)?;
    let mut whole = true;
    for _ in 0..asked.min(MOST) {
        let (name, next) = name(all, at)?;
        let (kind, class) = (kind(all.half(next)?), class(all.half(next + 2)?));
        at = next + 4;
        whole = fits(json!({"name": name, "type": kind, "class": class}), &mut questions);
        if !whole {
            break;
        }
    }
    // Answers stand after all questions, so they are only found if every question was read.
    for _ in 0..if asked > MOST || !whole { 0 } else { answered.min(MOST) } {
        let (name, next) = name(all, at)?;
        let (number, size) = (all.half(next)?, usize::from(all.half(next + 8)?));
        let answer = json!({
            "name": name, "type": kind(number), "class": class(all.half(next + 2)?),
            "ttl": all.word(next + 4)?, "data": data(all, number, next + 10, size)?,
        });
        at = next + 10 + size;
        if !fits(answer, &mut answers) {
            break;
        }
    }
    let code = match flags & 0xf {
        0 => "NOERROR".into(),
        1 => "FORMERR".into(),
        2 => "SERVFAIL".into(),
        3 => "NXDOMAIN".into(),
        4 => "NOTIMP".into(),
        5 => "REFUSED".into(),
        n => format!("RCODE{n}"),
    };
    let more = (usize::from(asked) - questions.len()) + (usize::from(answered) - answers.len());
    Some(json!({
        "id": all.half(0)?, "answer": flags >> 15 == 1, "opcode": flags >> 11 & 0xf, "code": code,
        "truncated": flags >> 9 & 1 == 1, "questions": questions, "answers": answers, "more": more,
    }))
}
