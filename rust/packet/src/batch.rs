//! The records a handler gets, written as ABI 1 of `docs/surfaces/handlers.md` says.

use serde_json::Value;

pub const MAGIC: &[u8; 4] = b"MPB1";
pub const HEAD: usize = 24;
pub const RECORD: usize = 112;

pub const PACKET: u16 = 1;
pub const FLOW: u16 = 2;
pub const DNS: u16 = 3;
pub const HTTP: u16 = 4;

pub const CUT: u16 = 1;
pub const REVERSE: u16 = 2;
pub const INCOMPLETE: u16 = 4;
pub const UNCERTAIN: u16 = 8;

/// One record: the facts of the packet it came from, and its body.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Record {
    pub kind: u16,
    pub flags: u16,
    pub number: u64,
    pub time: u64,
    pub captured: u32,
    pub wire: u32,
    pub link: u16,
    pub ethertype: u16,
    pub vlan: [u16; 2],
    pub version: u8,
    pub proto: u8,
    pub hops: u8,
    pub tcp: u8,
    pub sport: u16,
    pub dport: u16,
    pub src: [u8; 16],
    pub dst: [u8; 16],
    pub flow: u64,
    pub payload_wire: u32,
    pub seq: u32,
    pub ack: u32,
    pub problems: u32,
    /// Payload bytes of a packet, or JSON of a flow or a message.
    pub body: Vec<u8>,
}

impl Record {
    /// A record whose body is JSON.
    pub fn with(mut self, kind: u16, body: &Value) -> Self {
        self.kind = kind;
        self.body = body.to_string().into_bytes();
        self
    }

    /// Bytes it takes in a batch.
    pub fn size(&self) -> usize {
        RECORD + self.body.len().next_multiple_of(8)
    }

    fn write(&self, out: &mut Vec<u8>) {
        let size = self.size() as u32;
        out.extend_from_slice(&size.to_le_bytes());
        for half in [self.kind, self.flags] {
            out.extend_from_slice(&half.to_le_bytes());
        }
        for long in [self.number, self.time] {
            out.extend_from_slice(&long.to_le_bytes());
        }
        for word in [self.captured, self.wire] {
            out.extend_from_slice(&word.to_le_bytes());
        }
        for half in [self.link, self.ethertype, self.vlan[0], self.vlan[1]] {
            out.extend_from_slice(&half.to_le_bytes());
        }
        out.extend_from_slice(&[self.version, self.proto, self.hops, self.tcp]);
        for half in [self.sport, self.dport] {
            out.extend_from_slice(&half.to_le_bytes());
        }
        out.extend_from_slice(&self.src);
        out.extend_from_slice(&self.dst);
        out.extend_from_slice(&self.flow.to_le_bytes());
        for word in [self.payload_wire, self.seq, self.ack, self.problems] {
            out.extend_from_slice(&word.to_le_bytes());
        }
        out.extend_from_slice(&(self.body.len() as u32).to_le_bytes());
        out.extend_from_slice(&[0; 4]);
        out.extend_from_slice(&self.body);
        out.resize(out.len() + self.body.len().next_multiple_of(8) - self.body.len(), 0);
    }
}

/// Writes records into batches of at most `most_records` records and `most_bytes` bytes. A record
/// that does not fit an empty batch is left out and counted in the answer's second part.
pub fn encode(
    records: &[Record],
    generation: u64,
    epoch: u64,
    most_records: usize,
    most_bytes: usize,
) -> (Vec<Vec<u8>>, usize) {
    let (mut out, mut too_big, mut count) = (Vec::new(), 0, 0);
    let mut batch: Vec<u8> = Vec::new();
    let close = |batch: &mut Vec<u8>, count: &mut usize, out: &mut Vec<Vec<u8>>| {
        if *count > 0 {
            batch[4..8].copy_from_slice(&(*count as u32).to_le_bytes());
            out.push(std::mem::take(batch));
            *count = 0;
        }
    };
    for record in records {
        if HEAD + record.size() > most_bytes {
            too_big += 1;
            continue;
        }
        if count == most_records || batch.len() + record.size() > most_bytes {
            close(&mut batch, &mut count, &mut out);
        }
        if count == 0 {
            batch.clear();
            batch.extend_from_slice(MAGIC);
            batch.extend_from_slice(&[0; 4]);
            batch.extend_from_slice(&generation.to_le_bytes());
            batch.extend_from_slice(&epoch.to_le_bytes());
        }
        record.write(&mut batch);
        count += 1;
    }
    close(&mut batch, &mut count, &mut out);
    (out, too_big)
}
