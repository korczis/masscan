//! Batches of packets that are used again. A packet is copied into a batch once; everybody after
//! that reads the batch through a lease, and it is filled anew only when the last lease is gone.

use crate::proved;
use std::ops::Deref;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

/// Where one packet lies in its batch, and what the source said of it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Frame {
    /// From 1, in the order of the capture.
    pub number: u64,
    /// Nanoseconds since 1970.
    pub time: u64,
    pub captured: u32,
    /// As the source reports it. Behind an adapter that merges packets it is no frame of the wire.
    pub wire: u32,
    at: usize,
}

#[derive(Debug, Default)]
pub struct Buffer {
    bytes: Vec<u8>,
    frames: Vec<Frame>,
    most_frames: usize,
    pub link: u16,
}

impl Buffer {
    fn new(bytes: usize, frames: usize) -> Self {
        let room = Vec::with_capacity(frames);
        Self { bytes: Vec::with_capacity(bytes), frames: room, most_frames: frames, link: 0 }
    }

    /// Whether a packet of this many bytes still has room.
    pub fn fits(&self, size: usize) -> bool {
        let room = proved::span(self.bytes.capacity() as u64, self.bytes.len() as u64, size as u64);
        room.ok && self.frames.len() < self.most_frames
    }

    /// Copies a packet in. Ask `fits` first: a packet without room is refused.
    pub fn push(&mut self, number: u64, time: u64, wire: u32, data: &[u8]) -> bool {
        let fits = self.fits(data.len());
        if fits {
            let (at, captured) = (self.bytes.len(), data.len() as u32);
            self.bytes.extend_from_slice(data);
            self.frames.push(Frame { number, time, captured, wire, at });
        }
        fits
    }

    pub fn len(&self) -> usize {
        self.frames.len()
    }

    pub fn is_empty(&self) -> bool {
        self.frames.is_empty()
    }

    pub fn bytes(&self) -> usize {
        self.bytes.len()
    }

    pub fn packets(&self) -> impl Iterator<Item = (&Frame, &[u8])> {
        self.frames.iter().map(|f| (f, &self.bytes[f.at..f.at + f.captured as usize]))
    }

    fn clear(&mut self) {
        self.bytes.clear();
        self.frames.clear();
    }
}

struct Slot {
    holders: u64,
    /// Here while nobody holds it.
    buffer: Option<Arc<Buffer>>,
}

/// A fixed number of buffers. It never grows: without a free one the caller decides what to drop.
#[derive(Clone)]
pub struct Pool(Arc<Mutex<Vec<Slot>>>);

impl Pool {
    pub fn new(buffers: usize, bytes: usize, frames: usize) -> Self {
        let slot = |_| Slot { holders: 0, buffer: Some(Arc::new(Buffer::new(bytes, frames))) };
        Self(Arc::new(Mutex::new((0..buffers).map(slot).collect())))
    }

    fn slots(&self) -> MutexGuard<'_, Vec<Slot>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// An empty buffer to fill, or `None` while all are in use.
    pub fn take(&self) -> Option<Filling> {
        let mut slots = self.slots();
        for (index, slot) in slots.iter_mut().enumerate() {
            let now = proved::lease_take(slot.holders);
            if let (true, Some(mut buffer)) = (now.ok, slot.buffer.take()) {
                slot.holders = now.holders;
                // Nobody else has it, as the compiler makes us show here once more.
                Arc::get_mut(&mut buffer).into_iter().for_each(Buffer::clear);
                return Some(Filling(Lease { pool: self.clone(), index, buffer: Some(buffer) }));
            }
        }
        None
    }

    /// How many buffers somebody holds.
    pub fn used(&self) -> usize {
        self.slots().iter().filter(|s| s.holders > 0).count()
    }
}

/// A buffer with one holder, who may write it.
pub struct Filling(Lease);

impl Filling {
    pub fn buffer(&mut self) -> &mut Buffer {
        let buffer = self.0.buffer.as_mut().and_then(Arc::get_mut);
        buffer.expect("a buffer being filled has one holder")
    }

    /// From here on it is only read.
    pub fn share(self) -> Lease {
        self.0
    }
}

/// The right to read a buffer for as long as this value lives.
pub struct Lease {
    pool: Pool,
    index: usize,
    buffer: Option<Arc<Buffer>>,
}

impl Deref for Lease {
    type Target = Buffer;

    fn deref(&self) -> &Buffer {
        self.buffer.as_ref().expect("a lease has its buffer until it is dropped")
    }
}

impl Clone for Lease {
    fn clone(&self) -> Self {
        let mut slots = self.pool.slots();
        let now = proved::lease_share(slots[self.index].holders);
        assert!(now.ok, "more leases than numbers");
        slots[self.index].holders = now.holders;
        Self { pool: self.pool.clone(), index: self.index, buffer: self.buffer.clone() }
    }
}

impl Drop for Lease {
    fn drop(&mut self) {
        let mut slots = self.pool.slots();
        let slot = &mut slots[self.index];
        let now = proved::lease_drop(slot.holders);
        slot.holders = now.holders;
        // Everyone gives up its share under this lock, so the last one is alone with the buffer.
        let buffer = self.buffer.take();
        slot.buffer = if now.free { buffer } else { None };
    }
}
