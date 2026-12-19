//! One capture's work on a batch: the operator's filter, decoding once, each rule's filter, flows,
//! messages, and the records each rule's handler gets. No handler runs here.

use crate::batch::{self, Record};
use crate::decode::{CUT, Packet, UDP, address};
use crate::flow::{Said, Table, What};
use crate::plan::{Kind, Plan};
use crate::pool::Buffer;
use crate::source::Loss;
use crate::{dns, proved};
use serde_json::json;

/// A filter, as the server compiled it: does it keep these bytes of this link type, which were this
/// long on the wire.
pub type Matcher = Box<dyn Fn(u16, &[u8], u32) -> bool + Send + Sync>;

/// Most rules on one capture: a flow keeps which rules it is for as the bits of one word.
pub const RULES: usize = 64;

pub struct Rule {
    pub name: String,
    pub input: Kind,
    /// `None` keeps everything the operator's filter keeps.
    pub filter: Option<Matcher>,
    /// Bytes of payload a packet record carries; 0 unless the handler was granted `payload`.
    pub payload: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Settings {
    pub source: u32,
    pub most_flows: usize,
    /// Nanoseconds.
    pub idle: u64,
    /// Bytes all flows may hold out of order, together.
    pub reassembly: u64,
}

/// What each stage did, for the operator. Every packet that is not passed on is counted once.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Serialize)]
pub struct Counters {
    pub frames: u64,
    /// The operator's filter did not keep it.
    pub outside: u64,
    pub cut: u64,
    pub broken: u64,
    pub fragments: u64,
    pub unsupported: u64,
    /// Kept by at least one rule.
    pub matched: u64,
    pub records: u64,
    /// Flows begun.
    pub flows: u64,
    pub evicted: u64,
    pub dns_unparsed: u64,
    pub http_messages: u64,
    /// The capture's loss epoch: it grows each time the source said it lost packets.
    pub epoch: u64,
}

pub struct Pipeline {
    pub plan: Plan,
    outer: Option<Matcher>,
    rules: Vec<Rule>,
    flows: Option<Table>,
    settings: Settings,
    lost: (Option<u64>, Option<u64>),
    now: u64,
    pub counters: Counters,
}

impl Pipeline {
    pub fn new(
        outer: Option<Matcher>,
        rules: Vec<Rule>,
        settings: Settings,
    ) -> Result<Self, String> {
        if rules.len() > RULES {
            return Err(format!("{} rules, at most {RULES} on one capture", rules.len()));
        }
        let named: Vec<(String, Kind)> = rules.iter().map(|r| (r.name.clone(), r.input)).collect();
        let plan = Plan::of(&named)?;
        let streams = Self::mask(&rules, |k| k == Kind::Http);
        let room = crate::account::Account::new(u64::MAX, settings.reassembly);
        let flows = plan
            .has("flows")
            .then(|| Table::new(settings.most_flows, settings.idle, room, streams));
        let lost = (None, None);
        Ok(Self {
            plan,
            outer,
            rules,
            flows,
            settings,
            lost,
            now: 0,
            counters: Counters::default(),
        })
    }

    fn mask(rules: &[Rule], want: impl Fn(Kind) -> bool) -> u64 {
        rules.iter().enumerate().filter(|(_, r)| want(r.input)).fold(0, |m, (i, _)| m | 1 << i)
    }

    pub fn rules(&self) -> impl Iterator<Item = &Rule> {
        self.rules.iter()
    }

    /// Packets the source says it lost, and nobody can say which, open a new epoch.
    fn loss(&mut self, loss: Loss) {
        let now = (loss.kernel, loss.interface);
        let more = |new: Option<u64>, old: Option<u64>| new.unwrap_or(0) > old.unwrap_or(0);
        if more(now.0, self.lost.0) || more(now.1, self.lost.1) {
            self.counters.epoch += 1;
        }
        self.lost = now;
    }

    /// The records of one batch, for each rule in its order.
    pub fn batch(&mut self, buffer: &Buffer, loss: Loss) -> Vec<Vec<Record>> {
        self.loss(loss);
        let mut out: Vec<Vec<Record>> = self.rules.iter().map(|_| Vec::new()).collect();
        let mut said = Vec::new();
        let flowing = Self::mask(&self.rules, |k| matches!(k, Kind::Flow | Kind::Http));
        for (frame, data) in buffer.packets() {
            self.counters.frames += 1;
            self.now = self.now.max(frame.time);
            let outer = self.outer.as_ref().is_none_or(|m| m(buffer.link, data, frame.wire));
            if !outer {
                self.counters.outside += 1;
                continue;
            }
            let p = Packet::decode(buffer.link, data, frame.wire);
            self.count(&p);
            let mut kept = 0u64;
            for (i, rule) in self.rules.iter().enumerate() {
                let own = rule.filter.as_ref().is_none_or(|m| m(buffer.link, data, frame.wire));
                if proved::deliver(u64::from(outer), u64::from(own)).ok {
                    kept |= 1 << i;
                }
            }
            self.counters.matched += u64::from(kept != 0);
            let at = (frame.number, frame.time);
            let epoch = self.counters.epoch;
            let source = self.settings.source;
            let flow = match self.flows.as_mut() {
                Some(table) => table.push(source, &p, data, at, kept & flowing, epoch, &mut said),
                None => 0,
            };
            let mut head = Self::head(&p, frame, flow);
            for (i, rule) in self.rules.iter().enumerate() {
                if kept & 1 << i == 0 {
                    continue;
                }
                match rule.input {
                    Kind::Packet => {
                        let payload = &data[p.payload.clone()];
                        let body = payload[..payload.len().min(rule.payload)].to_vec();
                        out[i].push(Record { kind: batch::PACKET, body, ..head.clone() });
                    }
                    Kind::Dns => {
                        if let Some(record) = Self::dns(&p, data, &mut head, &mut self.counters) {
                            out[i].push(record);
                        }
                    }
                    _ => {}
                }
            }
        }
        if let Some(table) = self.flows.as_mut() {
            table.expire(self.now, self.counters.epoch, &mut said);
        }
        self.said(said, &mut out);
        self.counters.records += out.iter().map(|r| r.len() as u64).sum::<u64>();
        out
    }

    /// The source ended: every flow ends, and its last messages come out.
    pub fn finish(&mut self) -> Vec<Vec<Record>> {
        let mut out: Vec<Vec<Record>> = self.rules.iter().map(|_| Vec::new()).collect();
        let mut said = Vec::new();
        if let Some(table) = self.flows.as_mut() {
            table.finish(self.counters.epoch, &mut said);
        }
        self.said(said, &mut out);
        self.counters.records += out.iter().map(|r| r.len() as u64).sum::<u64>();
        out
    }

    fn count(&mut self, p: &Packet) {
        use crate::decode::{BAD, FRAGMENT, UNSUPPORTED};
        let c = &mut self.counters;
        for (bit, counter) in [
            (CUT, &mut c.cut),
            (BAD, &mut c.broken),
            (FRAGMENT, &mut c.fragments),
            (UNSUPPORTED, &mut c.unsupported),
        ] {
            *counter += u64::from(p.problems & bit != 0);
        }
    }

    fn head(p: &Packet, frame: &crate::pool::Frame, flow: u64) -> Record {
        Record {
            flags: if p.problems & CUT != 0 { batch::CUT } else { 0 },
            number: frame.number,
            time: frame.time,
            captured: frame.captured,
            wire: frame.wire,
            link: p.link,
            ethertype: p.ethertype,
            vlan: p.vlan,
            version: p.version,
            proto: p.proto,
            hops: p.hops,
            tcp: p.flags,
            sport: p.sport,
            dport: p.dport,
            src: p.src,
            dst: p.dst,
            flow,
            payload_wire: p.payload_wire,
            seq: p.seq,
            ack: p.ack,
            problems: p.problems,
            ..Record::default()
        }
    }

    /// A DNS message in a datagram to or from a DNS port. What is there and can not be read is said.
    fn dns(p: &Packet, data: &[u8], head: &mut Record, c: &mut Counters) -> Option<Record> {
        let port = dns::PORTS.iter().any(|d| *d == p.sport || *d == p.dport);
        // A broken datagram is said to a DNS rule only when it may be DNS: its ports say so, or it
        // has none to read (a later fragment, a header cut short). Any other is not its business.
        let unknown = p.sport == 0 && p.dport == 0;
        if p.proto != UDP || !port && !(p.problems != 0 && unknown) {
            return None;
        }
        let parsed = (p.problems == 0).then(|| dns::parse(&data[p.payload.clone()])).flatten();
        let (body, flags) = match parsed {
            Some(message) => (message, head.flags),
            None => {
                c.dns_unparsed += 1;
                let why =
                    if p.problems == 0 { "not a DNS message" } else { "the datagram is not whole" };
                (json!({"error": why}), head.flags | batch::INCOMPLETE)
            }
        };
        Some(Record { flags, ..head.clone() }.with(batch::DNS, &body))
    }

    /// Records of flows and messages for the rules they are for.
    fn said(&mut self, said: Vec<Said>, out: &mut [Vec<Record>]) {
        self.counters.flows = self.flows.as_ref().map_or(0, Table::begun);
        self.counters.evicted = self.flows.as_ref().map_or(0, |t| t.evicted);
        for s in said {
            let ([from, to], version) = (s.key.ends, s.key.version);
            let (from, to) = if s.reverse { (to, from) } else { (from, to) };
            let mut record = Record {
                number: s.at.0,
                time: s.at.1,
                flow: s.flow,
                version,
                proto: s.key.proto,
                vlan: s.key.vlan,
                src: from.0,
                sport: from.1,
                dst: to.0,
                dport: to.1,
                flags: if s.reverse { batch::REVERSE } else { 0 }
                    | if s.uncertain { batch::UNCERTAIN } else { 0 },
                ..Record::default()
            };
            let (kind, body, input) = match s.what {
                What::Start(body) | What::End(body) => (batch::FLOW, body, Kind::Flow),
                What::Http(message) => {
                    self.counters.http_messages += 1;
                    record.flags |= if message.complete { 0 } else { batch::INCOMPLETE };
                    (batch::HTTP, message.body, Kind::Http)
                }
            };
            let record = record.with(kind, &body);
            for (i, rule) in self.rules.iter().enumerate() {
                if rule.input == input && s.rules & 1 << i != 0 {
                    out[i].push(record.clone());
                }
            }
        }
    }
}

/// An address of a record as text, for those who show it.
pub fn shown(record: &Record) -> (String, String) {
    (
        address(record.version, &record.src).to_string(),
        address(record.version, &record.dst).to_string(),
    )
}
