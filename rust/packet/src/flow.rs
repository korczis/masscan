//! Connections: both directions of one conversation under one key, counted, ended and forgotten
//! within a bound. Time is the packets' own, so a recording gives the same flows however fast it
//! is read.

use crate::account::Account;
use crate::decode::{FIN, Packet, RST, SYN, TCP, UDP};
use crate::http::{Exchange, Message};
use crate::stream::{Piece, Side};
use serde_json::{Value, json};
use std::collections::{BTreeSet, HashMap};

/// What makes two packets one flow. VLANs are in it, so that two networks with the same addresses
/// do not meet; so is the source, when a server reads several.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Key {
    pub source: u32,
    pub vlan: [u16; 2],
    pub version: u8,
    pub proto: u8,
    /// The lower endpoint first.
    pub ends: [([u8; 16], u16); 2],
}

impl Key {
    /// The key of a packet, and whether it goes from the second endpoint to the first.
    pub fn of(source: u32, p: &Packet) -> (Self, bool) {
        let (from, to) = ((p.src, p.sport), (p.dst, p.dport));
        let reverse = from > to;
        let ends = if reverse { [to, from] } else { [from, to] };
        (Self { source, vlan: p.vlan, version: p.version, proto: p.proto, ends }, reverse)
    }
}

/// Why a flow ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Why {
    Fin,
    Rst,
    Idle,
    Evicted,
    EndOfCapture,
}

impl Why {
    pub const fn name(self) -> &'static str {
        match self {
            Self::Fin => "fin",
            Self::Rst => "rst",
            Self::Idle => "idle",
            Self::Evicted => "evicted",
            Self::EndOfCapture => "end-of-capture",
        }
    }
}

#[derive(Debug)]
pub struct Flow {
    pub number: u64,
    pub key: Key,
    /// Whether the first packet went from the second endpoint to the first.
    pub opened_reverse: bool,
    pub packets: [u64; 2],
    pub bytes: [u64; 2],
    pub first: (u64, u64),
    pub last: (u64, u64),
    /// Rules that one of its packets matched, as bits.
    pub rules: u64,
    /// The loss epoch it began in. A later one means packets of it may be missing unseen.
    pub epoch: u64,
    /// Which side sent a FIN, for flows that are not put in order.
    fins: [bool; 2],
    tcp: Option<Box<Tcp>>,
}

#[derive(Debug, Default)]
struct Tcp {
    sides: [Side; 2],
    http: Exchange,
    ended: [bool; 2],
}

/// What happened.
#[derive(Debug, Clone, PartialEq)]
pub enum What {
    Start(Value),
    End(Value),
    Http(Message),
}

/// Something the table says, and of which flow.
#[derive(Debug, Clone, PartialEq)]
pub struct Said {
    pub flow: u64,
    /// The rules it is for, as bits.
    pub rules: u64,
    pub key: Key,
    /// From the second endpoint to the first: for a message its direction, else the opener's.
    pub reverse: bool,
    /// The number and time of the last packet it rests on.
    pub at: (u64, u64),
    /// Packets of the flow may have been lost where nobody can say.
    pub uncertain: bool,
    pub what: What,
}

#[derive(Debug)]
pub struct Table {
    flows: HashMap<Key, Flow>,
    /// Every flow by the time of its last packet, then its number: the quietest first. Eviction
    /// and expiry read it from the front, so neither looks at a flow that stays.
    quiet: BTreeSet<(u64, u64, Key)>,
    most: usize,
    /// Nanoseconds without a packet after which a flow is over.
    pub idle: u64,
    next: u64,
    /// Bytes held for reassembly, by all flows together.
    pub room: Account,
    /// Rules that want HTTP: their flows are put in order.
    pub streams: u64,
    pub evicted: u64,
}

impl Flow {
    fn said(&self, rules: u64, reverse: bool, epoch: u64, what: What) -> Said {
        let uncertain = self.epoch != epoch;
        Said { flow: self.number, rules, key: self.key, reverse, at: self.last, uncertain, what }
    }
}

impl Table {
    /// A table of at most `most` flows, and at least one.
    pub fn new(most: usize, idle: u64, room: Account, streams: u64) -> Self {
        let quiet = BTreeSet::new();
        Self {
            flows: HashMap::new(),
            quiet,
            most: most.max(1),
            idle,
            next: 1,
            room,
            streams,
            evicted: 0,
        }
    }

    /// Flows begun so far.
    pub fn begun(&self) -> u64 {
        self.next - 1
    }

    /// Takes a packet. `rules` are the rules that matched it, `number` and `time` its own.
    #[allow(clippy::too_many_arguments)]
    pub fn push(
        &mut self,
        source: u32,
        p: &Packet,
        data: &[u8],
        (number, time): (u64, u64),
        rules: u64,
        epoch: u64,
        out: &mut Vec<Said>,
    ) -> u64 {
        if !matches!(p.proto, TCP | UDP) || p.version == 0 || p.problems != 0 {
            return 0;
        }
        let (key, reverse) = Key::of(source, p);
        if !self.flows.contains_key(&key) && self.flows.len() >= self.most {
            // A flow that is over anyway goes before one that is not.
            self.expire(time, epoch, out);
            if self.flows.len() >= self.most {
                self.evict(out, epoch);
            }
        }
        let streams = self.streams;
        let next = &mut self.next;
        let flow = self.flows.entry(key).or_insert_with(|| {
            let flow = Flow {
                number: *next,
                key,
                opened_reverse: reverse,
                packets: [0; 2],
                bytes: [0; 2],
                first: (number, time),
                last: (number, time),
                rules: 0,
                epoch,
                fins: [false; 2],
                tcp: None,
            };
            *next += 1;
            flow
        });
        let side = usize::from(reverse);
        let new = flow.packets == [0, 0];
        flow.packets[side] += 1;
        flow.bytes[side] += u64::from(p.payload_wire);
        if !new {
            self.quiet.remove(&(flow.last.1, flow.number, key));
        }
        flow.last = (number, time);
        self.quiet.insert((time, flow.number, key));
        let fresh = rules & !flow.rules;
        flow.rules |= rules;
        if new || fresh != 0 {
            let rules = if new { flow.rules } else { fresh };
            let what = What::Start(Self::started(flow));
            out.push(flow.said(rules, flow.opened_reverse, epoch, what));
        }
        let number = flow.number;
        if p.proto == TCP && (flow.tcp.is_some() || flow.rules & streams != 0) {
            let over = Self::segment(flow, side, p, data, &mut self.room, epoch, out);
            if let Some(why) = over {
                self.close(key, why, epoch, out);
            }
        } else if p.proto == TCP {
            flow.fins[side] |= p.flags & FIN != 0;
            let why = if p.flags & RST != 0 {
                Some(Why::Rst)
            } else {
                (flow.fins == [true; 2]).then_some(Why::Fin)
            };
            if let Some(why) = why {
                self.close(key, why, epoch, out);
            }
        }
        number
    }

    /// Puts a segment in order and reads HTTP out of it. `Some` when the connection is over.
    fn segment(
        flow: &mut Flow,
        side: usize,
        p: &Packet,
        data: &[u8],
        room: &mut Account,
        epoch: u64,
        out: &mut Vec<Said>,
    ) -> Option<Why> {
        if p.flags & RST != 0 {
            return Some(Why::Rst);
        }
        let template = flow.said(flow.rules, side == 1, epoch, What::Start(Value::Null));
        let mut said = |message| out.push(Said { what: What::Http(message), ..template.clone() });
        let tcp = flow.tcp.get_or_insert_with(Box::default);
        let Tcp { sides, http, ended } = &mut **tcp;
        let payload = &data[p.payload.clone()];
        let marks = (p.flags & SYN != 0, p.flags & FIN != 0);
        sides[side].push(p.seq, marks, payload, u64::from(p.payload_wire), room, &mut |piece| {
            ended[side] |= piece == Piece::End;
            http.push(side, &piece, &mut said);
        });
        (ended[0] && ended[1]).then_some(Why::Fin)
    }

    /// Ends a flow and says so.
    fn close(&mut self, key: Key, why: Why, epoch: u64, out: &mut Vec<Said>) {
        let Some(mut flow) = self.flows.remove(&key) else { return };
        self.quiet.remove(&(flow.last.1, flow.number, key));
        let templates =
            [false, true].map(|r| flow.said(flow.rules, r, epoch, What::Start(Value::Null)));
        if let Some(tcp) = flow.tcp.as_mut() {
            let Tcp { sides, http, .. } = &mut **tcp;
            for (side, stream) in sides.iter_mut().enumerate() {
                let mut said =
                    |m| out.push(Said { what: What::Http(m), ..templates[side].clone() });
                stream.close(&mut self.room, &mut |piece| http.push(side, &piece, &mut said));
                // Whatever the stream said, this direction is over.
                http.push(side, &Piece::End, &mut said);
            }
        }
        let body = json!({
            "event": "end", "why": why.name(), "packets": flow.packets, "bytes": flow.bytes,
            "first": flow.first.0, "last": flow.last.0,
        });
        out.push(flow.said(flow.rules, flow.opened_reverse, epoch, What::End(body)));
    }

    /// Makes room for one more flow: the one that was quiet longest goes.
    fn evict(&mut self, out: &mut Vec<Said>, epoch: u64) {
        let &(_, _, key) = self.quiet.first().expect("a table is full only when it holds a flow");
        self.evicted += 1;
        self.close(key, Why::Evicted, epoch, out);
    }

    /// Ends every flow that had no packet for `idle` before `now`, in the order they began.
    pub fn expire(&mut self, now: u64, epoch: u64, out: &mut Vec<Said>) {
        let mut quiet: Vec<(u64, Key)> = self
            .quiet
            .iter()
            .take_while(|(last, ..)| now.saturating_sub(*last) > self.idle)
            .map(|&(_, number, key)| (number, key))
            .collect();
        quiet.sort_unstable_by_key(|(number, _)| *number);
        for (_, key) in quiet {
            self.close(key, Why::Idle, epoch, out);
        }
    }

    /// The capture is over: every flow ends.
    pub fn finish(&mut self, epoch: u64, out: &mut Vec<Said>) {
        let mut all: Vec<(u64, Key)> = self.flows.values().map(|f| (f.number, f.key)).collect();
        all.sort_unstable_by_key(|(number, _)| *number);
        for (_, key) in all {
            self.close(key, Why::EndOfCapture, epoch, out);
        }
    }

    /// The start of a flow as a handler gets it.
    pub fn started(flow: &Flow) -> Value {
        json!({"event": "start", "packets": flow.packets, "bytes": flow.bytes,
               "first": flow.first.0, "last": flow.last.0})
    }
}
