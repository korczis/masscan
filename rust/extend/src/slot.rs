//! Which generation of one rule does which work. Pure, without I/O: the caller holds a `Slot` behind
//! its own lock. Every decision (activate, which generation work gets, whether an instance may do it,
//! whether a generation may go, whether one more may drain) is taken by a core of `packet::proved`;
//! this file only keeps the counts those cores are given.

use crate::limits::{DRAINING, PINNED_FLOWS};
use packet::proved;
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

/// The generation a piece of work was admitted under, and the flow it belongs to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Stamp {
    /// 0 when nothing was active: such work is never run.
    pub generation: u64,
    pub flow: Option<u64>,
}

/// Why an activation was refused. It changed nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refused {
    /// The caller did not see the active generation, or it was not ready.
    Conflict { active: u64 },
    /// As many generations drain as may.
    Busy,
}

struct Generation<T> {
    value: Arc<T>,
    work: u64,
    flows: u64,
}

pub struct Slot<T> {
    active: u64,
    latest: u64,
    generations: BTreeMap<u64, Generation<T>>,
    pins: HashMap<u64, u64>,
}

impl<T> Default for Slot<T> {
    fn default() -> Self {
        Self { active: 0, latest: 0, generations: BTreeMap::new(), pins: HashMap::new() }
    }
}

impl<T> Slot<T> {
    pub fn new() -> Self {
        Self::default()
    }

    /// The active generation, 0 before the first activation.
    pub fn active(&self) -> u64 {
        self.active
    }

    /// The last generation number given out.
    pub fn latest(&self) -> u64 {
        self.latest
    }

    /// Generations still held: the active one and those that drain.
    pub fn held(&self) -> Vec<u64> {
        self.generations.keys().copied().collect()
    }

    /// Admitted work and pinned flows of a held generation.
    pub fn counts(&self, generation: u64) -> Option<(u64, u64)> {
        self.generations.get(&generation).map(|g| (g.work, g.flows))
    }

    pub fn pinned(&self, flow: u64) -> Option<u64> {
        self.pins.get(&flow).copied()
    }

    /// The value of a generation that is still held.
    pub fn get(&self, generation: u64) -> Option<Arc<T>> {
        self.generations.get(&generation).map(|g| g.value.clone())
    }

    /// Admits one piece of work. A flow met for the first time is pinned to the generation it got,
    /// while the pin map has room; a flow that finds none runs unpinned.
    pub fn admit(&mut self, flow: Option<u64>) -> Stamp {
        let pinned = flow.and_then(|f| self.pins.get(&f)).copied().unwrap_or(0);
        let generation = proved::stamp(pinned, self.active).generation;
        if let Some(held) = self.generations.get_mut(&generation) {
            held.work += 1;
            if let (0, Some(flow), true) = (pinned, flow, self.pins.len() < PINNED_FLOWS) {
                self.pins.insert(flow, generation);
                held.flows += 1;
            }
        }
        Stamp { generation, flow }
    }

    /// Whether an instance of `instance` may do work with this stamp.
    pub fn runs(&self, stamp: Stamp, instance: u64) -> bool {
        proved::runs(stamp.generation, instance).ok
    }

    /// The work is done. Answers the generations that went because nothing names them any more.
    pub fn done(&mut self, stamp: Stamp) -> Vec<u64> {
        if let Some(held) = self.generations.get_mut(&stamp.generation) {
            held.work = held.work.saturating_sub(1);
        }
        self.sweep()
    }

    /// The flow ended; its generation is no longer named by it.
    pub fn unpin(&mut self, flow: u64) -> Vec<u64> {
        if let Some(held) = self.pins.remove(&flow).and_then(|g| self.generations.get_mut(&g)) {
            held.flows -= 1;
        }
        self.sweep()
    }

    fn sweep(&mut self) -> Vec<u64> {
        let active = self.active;
        let gone: Vec<u64> = (self.generations.iter())
            .filter(|(n, g)| proved::retire(**n, active, g.work, g.flows).ok)
            .map(|(n, _)| *n)
            .collect();
        for n in &gone {
            self.generations.remove(n);
        }
        gone
    }

    /// Makes `value` the active generation if the caller saw `expected` as active and `ready` says
    /// it passed its trial. Answers the new generation and those that went.
    pub fn activate(
        &mut self,
        expected: u64,
        ready: bool,
        value: T,
    ) -> Result<(u64, Vec<u64>), Refused> {
        let mut gone = self.sweep();
        // The generation that is active now drains after this, beside those that drain already.
        let draining = self.generations.len() as u64;
        if !proved::admit(draining.saturating_sub(1), 0, DRAINING, 0, 0).ok {
            return Err(Refused::Busy);
        }
        let step = proved::activate(self.active, self.latest, expected, u64::from(ready));
        if !step.ok {
            return Err(Refused::Conflict { active: self.active });
        }
        (self.active, self.latest) = (step.active, step.latest);
        self.generations
            .insert(step.active, Generation { value: Arc::new(value), work: 0, flows: 0 });
        gone.extend(self.sweep());
        Ok((step.active, gone))
    }
}
