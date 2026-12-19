//! One direction of a TCP connection, put in order. Bytes come out once and in sequence; what is
//! missing comes out as a gap of known size, never as if it had not been there.

use crate::account::Account;
use std::collections::BTreeMap;

/// What the reader of a stream is told.
#[derive(Debug, PartialEq, Eq)]
pub enum Piece<'a> {
    Data(&'a [u8]),
    /// So many bytes were sent and never seen here; 0 when it is not known how many, because the
    /// stream was joined midway.
    Gap(u64),
    /// The sender said it is done, and everything before that came out.
    End,
}

/// How far ahead of the stream a segment may lie. A window is at most 1 GiB; what lies further is
/// from an older connection or forged.
const AHEAD: u64 = 1 << 30;

#[derive(Debug, Default)]
pub struct Side {
    /// Sequence number of the next byte, once there was a packet.
    next: Option<u32>,
    /// Bytes given out so far, gaps included. Positions in `held` count the same way, so they do
    /// not wrap with the sequence number.
    at: u64,
    held: BTreeMap<u64, Vec<u8>>,
    /// Where the sender ended the stream.
    end: Option<u64>,
    over: bool,
    /// The first packet seen was not the first one sent.
    pub midstream: bool,
    /// Bytes that came more than once; the first copy counts.
    pub repeated: u64,
    /// Bytes outside of any plausible window.
    pub strange: u64,
}

impl Side {
    /// A segment. `wire` is its length as sent; what was cut off is a gap.
    pub fn push(
        &mut self,
        seq: u32,
        (syn, fin): (bool, bool),
        data: &[u8],
        wire: u64,
        room: &mut Account,
        out: &mut dyn FnMut(Piece<'_>),
    ) {
        if self.over {
            self.repeated += data.len() as u64;
            return;
        }
        let first = seq.wrapping_add(u32::from(syn));
        if self.next.is_none() && !syn {
            // Joined midway: what came before is unknown, so this starts with a gap of unknown
            // size, and a reader never takes the middle of a message for its start.
            self.midstream = true;
            out(Piece::Gap(0));
        }
        let next = *self.next.get_or_insert(first);
        // The distance as TCP has it: behind if more than half the number space ahead.
        let distance = first.wrapping_sub(next);
        let (at, data) = if distance > 1 << 31 {
            let behind = u64::from(distance.wrapping_neg());
            let old = behind.min(data.len() as u64);
            self.repeated += old;
            if behind > wire {
                return;
            }
            (self.at, &data[old as usize..])
        } else {
            (self.at + u64::from(distance), data)
        };
        if at - self.at > AHEAD {
            self.strange += data.len() as u64;
            return;
        }
        if fin {
            let behind = u64::from(next.wrapping_sub(first));
            let end = if distance > 1 << 31 { self.at + wire - behind } else { at + wire };
            self.end = self.end.or(Some(end));
        }
        if at > self.at && !data.is_empty() {
            self.hold(at, data, room, out);
        } else if at == self.at {
            self.give(data, out);
            let cut = wire.saturating_sub(data.len() as u64);
            // The rest of a packet that was cut will not come: it was seen, and not kept.
            if cut > 0 && distance <= 1 << 31 && !data.is_empty() {
                self.skip(self.at + cut, out);
            }
        }
        self.drain(room, out);
        self.finish(out);
    }

    /// Keeps a segment that came too early. Without room the stream goes on at what it has.
    fn hold(&mut self, at: u64, data: &[u8], room: &mut Account, out: &mut dyn FnMut(Piece<'_>)) {
        if let Some(old) = self.held.get(&at) {
            let longer = data.len() > old.len();
            self.repeated += old.len().min(data.len()) as u64;
            if !longer {
                return;
            }
            let rest = at + old.len() as u64;
            let from = old.len();
            return self.hold(rest, &data[from..], room, out);
        }
        while !room.admit(data.len()) {
            let Some((first, _)) = self.held.first_key_value() else {
                // Others use the room up. This segment is given out now, after a gap.
                self.skip(at, out);
                return self.give(data, out);
            };
            let first = *first;
            if first > at {
                self.skip(at, out);
                return self.give(data, out);
            }
            self.skip(first, out);
            self.drain(room, out);
            if at <= self.at {
                let old = (self.at - at).min(data.len() as u64);
                self.repeated += old;
                return self.give(&data[old as usize..], out);
            }
        }
        self.held.insert(at, data.to_vec());
    }

    fn give(&mut self, data: &[u8], out: &mut dyn FnMut(Piece<'_>)) {
        if !data.is_empty() {
            out(Piece::Data(data));
            self.advance(data.len() as u64);
        }
    }

    fn skip(&mut self, to: u64, out: &mut dyn FnMut(Piece<'_>)) {
        if to > self.at {
            out(Piece::Gap(to - self.at));
            self.advance(to - self.at);
        }
    }

    fn advance(&mut self, by: u64) {
        self.at += by;
        self.next = self.next.map(|n| n.wrapping_add(by as u32));
    }

    /// Gives out what was held and is now in order.
    fn drain(&mut self, room: &mut Account, out: &mut dyn FnMut(Piece<'_>)) {
        while let Some(entry) = self.held.first_entry().filter(|e| *e.key() <= self.at) {
            let (at, data) = entry.remove_entry();
            room.release(data.len());
            let old = (self.at - at).min(data.len() as u64);
            self.repeated += old;
            self.give(&data[old as usize..], out);
        }
    }

    fn finish(&mut self, out: &mut dyn FnMut(Piece<'_>)) {
        if !self.over && self.end.is_some_and(|end| self.at >= end) {
            self.over = true;
            out(Piece::End);
        }
    }

    /// Nothing more will come. What was held comes out, with the gaps before it.
    pub fn close(&mut self, room: &mut Account, out: &mut dyn FnMut(Piece<'_>)) {
        while let Some((first, _)) = self.held.first_key_value() {
            let first = *first;
            self.skip(first, out);
            self.drain(room, out);
        }
        if let Some(end) = self.end {
            self.skip(end, out);
        }
        self.finish(out);
    }

    pub fn held(&self) -> usize {
        self.held.values().map(Vec::len).sum()
    }
}
