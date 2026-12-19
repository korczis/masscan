//! The account of a bounded store: how many things and bytes it holds, and whether more fit.

use crate::proved;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Account {
    pub items: u64,
    pub bytes: u64,
    pub most_items: u64,
    pub most_bytes: u64,
}

impl Account {
    pub const fn new(most_items: u64, most_bytes: u64) -> Self {
        Self { items: 0, bytes: 0, most_items, most_bytes }
    }

    /// Writes one thing of `size` bytes down, if it fits. Who gets `false` must not keep it.
    #[must_use]
    pub fn admit(&mut self, size: usize) -> bool {
        let size = size as u64;
        let now = proved::admit(self.items, self.bytes, self.most_items, self.most_bytes, size);
        (self.items, self.bytes) = (now.items, now.bytes);
        now.ok
    }

    /// Strikes one thing of `size` bytes that was admitted before.
    pub fn release(&mut self, size: usize) {
        let now = proved::release(self.items, self.bytes, size as u64);
        (self.items, self.bytes) = (now.items, now.bytes);
    }
}

/// Sets aside what each component may hold at most. `None` when the budget does not cover them all.
pub fn set_aside(most: u64, parts: &[(u64, u64)]) -> Option<u64> {
    parts.iter().try_fold(0, |used, (count, each)| {
        let now = proved::budget(used, most, *count, *each);
        now.ok.then_some(now.used)
    })
}
