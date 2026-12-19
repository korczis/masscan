//! What handlers said, numbered and kept within a budget. Readers hold a cursor and are never
//! waited for; what the budget pushed out is told to them as a gap of exact size.

use crate::account::Account;
use crate::proved;
use std::collections::VecDeque;
use std::sync::Arc;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Event {
    pub sequence: u64,
    pub text: Arc<str>,
}

#[derive(Debug)]
pub struct Journal {
    /// Sequence number of the next event.
    next: u64,
    held: VecDeque<Event>,
    room: Account,
    /// Longest event that is kept; a longer one is refused.
    pub most_event: usize,
    /// Events that were refused for their size.
    pub refused: u64,
}

/// What a read gives.
#[derive(Debug, PartialEq, Eq)]
pub struct Read {
    pub events: Vec<Event>,
    /// The cursor to read on from.
    pub cursor: u64,
    /// Events before these that the journal no longer holds.
    pub gap: u64,
    /// Events after these, already there.
    pub more: bool,
}

impl Journal {
    pub fn new(most_events: u64, most_bytes: u64, most_event: usize) -> Self {
        let room = Account::new(most_events, most_bytes);
        Self { next: 1, held: VecDeque::new(), room, most_event, refused: 0 }
    }

    /// Keeps an event, giving up the oldest ones as long as it does not fit. `None` if it is too long.
    pub fn push(&mut self, text: &str) -> Option<u64> {
        // One that the journal could never hold would empty it and still not fit.
        let never = text.len() as u64 > self.room.most_bytes || self.room.most_items == 0;
        if text.len() > self.most_event || never {
            self.refused += 1;
            return None;
        }
        while !self.room.admit(text.len()) {
            let old = self.held.pop_front()?;
            self.room.release(old.text.len());
        }
        let sequence = self.next;
        self.held.push_back(Event { sequence, text: text.into() });
        self.next += 1;
        Some(sequence)
    }

    /// The oldest event held, or the next one when none is.
    pub fn first(&self) -> u64 {
        self.held.front().map_or(self.next, |e| e.sequence)
    }

    pub fn next(&self) -> u64 {
        self.next
    }

    pub fn account(&self) -> Account {
        self.room
    }

    /// Events from `cursor` on, at most `most_events` and, after the first, `most_bytes`. `None`
    /// for a cursor past every event given out: it belongs to another journal. Sequence numbers
    /// start at 1, so a cursor of 0 reads from the start and names no event that was let go.
    pub fn read(&self, cursor: u64, most_events: usize, most_bytes: usize) -> Option<Read> {
        let (first, next, cursor) = (self.first(), self.next, cursor.max(1));
        let at = proved::resume(first, next, cursor);
        if !at.known {
            return None;
        }
        let (mut events, mut bytes) = (Vec::new(), 0);
        let skip = (at.start - first) as usize;
        for event in self.held.iter().skip(skip) {
            let full = events.len() == most_events
                || (!events.is_empty() && bytes + event.text.len() > most_bytes);
            if full {
                break;
            }
            bytes += event.text.len();
            events.push(event.clone());
        }
        let cursor = events.last().map_or(at.start, |e| e.sequence + 1);
        Some(Read { events, cursor, gap: at.gap, more: cursor < next })
    }
}
