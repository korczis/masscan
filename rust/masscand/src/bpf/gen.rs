//! From conditions to a program. Nodes are made from the end: each one names where it goes on, and
//! those places exist already, so every jump leads forward and equal endings are one ending.

use super::lang::{Arith, Cmp, Cond, Place, WORD};
use super::machine::{Insn, LONGEST, check};
use std::collections::{BTreeMap, HashMap};
use std::rc::Rc;

#[derive(Debug, Clone, Copy)]
struct Node {
    insn: Insn,
    /// Where it goes on; a jump goes to the first when it holds.
    to: [usize; 2],
}

const DROP: usize = 0;
const KEEP: usize = 1;
const MSH: u16 = 0xb1;

#[derive(Default)]
struct Maker {
    nodes: Vec<Node>,
    made: HashMap<(u16, u32, [usize; 2]), usize>,
    at: Option<(usize, usize)>,
}

type Made = Result<usize, String>;

impl Maker {
    fn node(&mut self, code: u16, k: u32, to: [usize; 2]) -> usize {
        let insn = Insn { at: self.at, ..Insn::new(code, k) };
        *self.made.entry((code, k, to)).or_insert_with(|| {
            self.nodes.push(Node { insn, to });
            self.nodes.len() - 1
        })
    }

    fn then(&mut self, code: u16, k: u32, next: usize) -> usize {
        self.node(code, k, [next, next])
    }

    /// The first node of a condition that goes to `yes` or `no`.
    fn cond(&mut self, cond: &Cond, yes: usize, no: usize) -> Made {
        match cond {
            Cond::Never => Ok(no),
            Cond::All(all) => all.iter().rev().try_fold(yes, |yes, c| self.cond(c, yes, no)),
            Cond::Any(any) => any.iter().rev().try_fold(no, |no, c| self.cond(c, yes, no)),
            Cond::Not(c) => self.cond(c, no, yes),
            Cond::From(span, c) => {
                let outer = self.at.replace(*span);
                let first = self.cond(c, yes, no);
                self.at = outer;
                first
            }
            Cond::Test { place, size, mask, cmp, k } => {
                let mut next = self.node(jump(*cmp), *k, [yes, no]);
                if *mask != u32::MAX {
                    next = self.then(0x54, *mask, next);
                }
                self.load(*place, 0, *size, next)
            }
            Cond::Compare { cmp, left, right: Arith::Number(k) } => {
                let next = self.node(jump(*cmp), *k, [yes, no]);
                self.number(left, 0, next)
            }
            Cond::Compare { cmp, left, right } => {
                let next = self.node(jump(*cmp) | 0x08, 0, [yes, no]);
                let next = self.then(0x61, 0, next);
                let next = self.number(left, 1, next)?;
                let next = self.then(0x02, 0, next);
                self.number(right, 0, next)
            }
        }
    }

    fn load(&mut self, place: Place, index: u32, size: u16, next: usize) -> Made {
        let sum = |at: u32| at.checked_add(index).ok_or("an index beyond any packet".to_owned());
        Ok(match place {
            Place::Length => self.then(0x80, 0, next),
            Place::At(at) => self.then(0x20 | size, sum(at)?, next),
            Place::Past { header, at } => {
                let next = self.then(0x40 | size, sum(at)?, next);
                self.then(MSH, header, next)
            }
        })
    }

    /// Leaves the value in the accumulator; cells from `cell` on are free.
    fn number(&mut self, value: &Arith, cell: u32, next: usize) -> Made {
        if cell >= 16 {
            return Err("the arithmetic needs more than the 16 cells a program has".into());
        }
        match value {
            Arith::Number(k) => Ok(self.then(0x00, *k, next)),
            Arith::Length => self.load(Place::Length, 0, WORD, next),
            Arith::Op(op, left, right) => {
                if let Arith::Number(k) = **right {
                    let next = self.then(0x04 | op, k, next);
                    return self.number(left, cell, next);
                }
                let next = self.then(0x0c | op, 0, next);
                let next = self.then(0x61, cell, next);
                let next = self.number(left, cell + 1, next)?;
                let next = self.then(0x02, cell, next);
                self.number(right, cell, next)
            }
            Arith::Load { base, index, size } => {
                if let Arith::Number(i) = **index {
                    return self.load(*base, i, *size, next);
                }
                let mut next = next;
                if let Place::Past { header, at } = base {
                    next = self.then(0x40 | size, *at, next);
                    // x = length of the IPv4 header + index
                    for (code, k) in [
                        (0x07, 0),
                        (0x0c, 0),
                        (0x61, cell),
                        (0x87, 0),
                        (MSH, *header),
                        (0x02, cell),
                    ] {
                        next = self.then(code, k, next);
                    }
                } else {
                    // The length of a packet takes no index, so this is a place from its start.
                    let at = if let Place::At(at) = *base { at } else { 0 };
                    next = self.then(0x40 | size, at, next);
                    next = self.then(0x07, 0, next);
                }
                self.number(index, cell, next)
            }
        }
    }
}

const fn jump(cmp: Cmp) -> u16 {
    match cmp {
        Cmp::Eq => 0x15,
        Cmp::Gt => 0x25,
        Cmp::Ge => 0x35,
        Cmp::AnyBit => 0x45,
    }
}

/// How a register got its value: the loads and operations since the packet, or not known. The
/// packet does not change, so equal ways give equal values.
type Value = Option<Vec<(u16, u32)>>;

/// The answers a value gave: to a jump's code and constant.
/// Kept by question, so that looking one up takes a step for each doubling of their number and not one
/// for each of them: a filter of a thousand ports has as many answers at each of its instructions.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct Answers {
    /// The value itself, once a comparison with it held. It decides every other question.
    is: Option<u32>,
    said: BTreeMap<(u16, u32), bool>,
}

impl Answers {
    fn add(&mut self, code: u16, k: u32, holds: bool) {
        if code == 0x15 && holds {
            self.is.get_or_insert(k);
        }
        self.said.entry((code, k)).or_insert(holds);
    }

    /// What both say.
    fn both(&self, other: &Self) -> Rc<Self> {
        let mut kept = Self::default();
        if self.is.is_none() && other.is.is_none() {
            // Both are in order, so one walk along them finds what they share.
            let mut theirs = other.said.iter().peekable();
            let same = self.said.iter().filter(|mine| {
                while theirs.next_if(|their| their.0 < mine.0).is_some() {}
                theirs.peek() == Some(mine)
            });
            kept.said = same.map(|(question, holds)| (*question, *holds)).collect();
            return Rc::new(kept);
        }
        for (code, k) in self.said.keys().chain(other.said.keys()).copied() {
            let one = self.decide(code, k);
            if let Some(holds) = one.filter(|_| one == other.decide(code, k)) {
                kept.add(code, k, holds);
            }
        }
        Rc::new(kept)
    }

    fn decide(&self, code: u16, k: u32) -> Option<bool> {
        let Some(a) = self.is else { return self.said.get(&(code, k)).copied() };
        Some(match code {
            0x15 => a == k,
            0x25 => a > k,
            0x35 => a >= k,
            _ => a & k != 0,
        })
    }
}

/// What is known of each value: the way it was loaded, and its answers.
type Told = Vec<(Vec<(u16, u32)>, Rc<Answers>)>;

/// What is known where the program stands.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct Known {
    a: Value,
    x: Value,
    /// Shared until a jump adds to it, because most instructions do not.
    told: Rc<Told>,
}

impl Known {
    fn after(mut self, insn: Insn) -> Self {
        let one = (insn.code, insn.k);
        let grown = |from: &Value| from.as_ref().map(|v| [&v[..], &[one]].concat());
        match insn.code {
            0x00 | 0x20 | 0x28 | 0x30 | 0x80 => self.a = Some(vec![one]),
            0x40 | 0x48 | 0x50 => self.a = grown(&self.x),
            0x87 => self.a = self.x.clone(),
            0x07 => self.x = self.a.clone(),
            MSH => self.x = Some(vec![one]),
            0x61 => self.x = None,
            code if code & 0x0f == 0x04 => self.a = grown(&self.a),
            code if matches!(code & 0x07, 0 | 4) => self.a = None,
            _ => {}
        }
        self
    }

    /// The same, once a jump went one way.
    fn taking(&self, insn: Insn, holds: bool) -> Self {
        let mut out = self.clone();
        if let (Some(a), false) = (&self.a, insn.code & 0x08 != 0) {
            let told = Rc::make_mut(&mut out.told);
            let at = told.iter().position(|(value, _)| value == a).unwrap_or_else(|| {
                told.push((a.clone(), Rc::default()));
                told.len() - 1
            });
            Rc::make_mut(&mut told[at].1).add(insn.code, insn.k, holds);
        }
        out
    }

    /// Whether a jump holds, if an earlier answer says so.
    fn decides(&self, insn: Insn) -> Option<bool> {
        let a = self.a.as_ref().filter(|_| insn.code & 0x08 == 0)?;
        let (_, answers) = self.told.iter().find(|(value, _)| value == a)?;
        answers.decide(insn.code, insn.k)
    }

    /// What holds whichever way led here.
    fn both(self, other: &Self) -> Self {
        if Rc::ptr_eq(&self.told, &other.told) {
            return Self {
                a: self.a.filter(|a| other.a.as_ref() == Some(a)),
                x: self.x.filter(|x| other.x.as_ref() == Some(x)),
                told: self.told,
            };
        }
        let shared = |(value, answers): &(Vec<(u16, u32)>, Rc<Answers>)| {
            let (_, others) = other.told.iter().find(|(v, _)| v == value)?;
            let kept =
                if Rc::ptr_eq(answers, others) { answers.clone() } else { answers.both(others) };
            (!kept.said.is_empty()).then(|| (value.clone(), kept))
        };
        Self {
            told: Rc::new(self.told.iter().filter_map(shared).collect()),
            a: self.a.filter(|a| other.a.as_ref() == Some(a)),
            x: self.x.filter(|x| other.x.as_ref() == Some(x)),
        }
    }
}

/// Where a question that starts here leads, if its answer is known. A condition loads what it asks
/// about, so its ways need no register and the loads may be left out with the question. They would
/// not have failed: a value with an answer was loaded before.
fn answered(nodes: &[Node], mut next: usize, state: &Known) -> Option<usize> {
    let mut state = state.clone();
    while next > KEEP {
        let Node { insn, to } = nodes[next];
        if insn.is_jump() {
            return state.decides(insn).map(|holds| to[usize::from(!holds)]);
        }
        state = state.after(insn);
        next = to[0];
    }
    None
}

/// Leads every way past what it already knows: a question whose answer an earlier one gave, and a
/// load of what the register holds. Nodes are in order, so one walk sees each way once.
///
/// A node the walk comes to is an instruction of the program. With more of them than a kernel loads
/// the answer is known and the walk ends, so a filter costs no more than the longest that is taken.
fn shorten(nodes: &mut [Node], first: usize) -> Result<(), String> {
    let mut known: Vec<Option<Known>> = vec![None; nodes.len()];
    known[first] = Some(Known::default());
    let mut instructions = 0;
    for i in (2..=first).rev() {
        let Some(here) = known[i].take() else { continue };
        instructions += 1;
        if instructions > LONGEST {
            return Err(format!("more than {LONGEST} instructions; a kernel loads {LONGEST}"));
        }
        let Node { insn, to } = nodes[i];
        let after = here.after(insn);
        for (way, mut next) in to.into_iter().enumerate() {
            let state = if insn.is_jump() { after.taking(insn, way == 0) } else { after.clone() };
            if insn.is_jump() {
                while let Some(further) = answered(nodes, next, &state) {
                    next = further;
                }
            }
            while next > KEEP {
                let Node { insn, to } = nodes[next];
                // Not known before and not known after is not the same value.
                let held = match insn.code & 0x07 {
                    0 => &state.a,
                    1 => &state.x,
                    _ => break,
                };
                if held.is_none() || state.clone().after(insn) != state {
                    break;
                }
                next = to[0];
            }
            nodes[i].to[way] = next;
            known[next] = Some(match known[next].take() {
                Some(other) => state.both(&other),
                None => state,
            });
        }
    }
    Ok(())
}

/// Puts the nodes that are reached in order. A jump reaches 255 instructions far, so a longer way
/// goes over a `ja` behind the jump.
fn lay(nodes: &[Node], first: usize) -> Vec<Insn> {
    let mut reached = vec![false; nodes.len()];
    reached[first] = true;
    for i in (0..=first).rev().filter(|i| *i > KEEP) {
        if reached[i] {
            nodes[i].to.iter().for_each(|to| reached[*to] = true);
        }
    }
    let order: Vec<usize> = (0..=first).rev().filter(|i| reached[*i]).collect();
    // How many `ja` follow each node: one per way that is too long or not simply the next.
    let mut far = vec![[false; 2]; nodes.len()];
    loop {
        let mut place = vec![0; nodes.len()];
        let mut end = 0;
        for i in &order {
            place[*i] = end;
            end += 1 + far[*i].iter().filter(|f| **f).count();
        }
        let mut grew = false;
        for i in order.iter().copied().filter(|i| *i > KEEP) {
            for way in 0..2 {
                let Node { insn, to } = nodes[i];
                let ahead = place[to[way]] - place[i] - 1;
                let long = if insn.is_jump() { ahead > 255 } else { way == 0 && ahead > 0 };
                if long && !far[i][way] {
                    far[i][way] = true;
                    grew = true;
                }
            }
        }
        if grew {
            continue;
        }
        let mut out: Vec<Insn> = Vec::with_capacity(end);
        for i in order {
            let Node { mut insn, to } = nodes[i];
            let mut over = Vec::new();
            if i > KEEP {
                let mut ways = [0; 2];
                for way in 0..2 {
                    if far[i][way] {
                        ways[way] = over.len();
                        let from = place[i] + 2 + over.len();
                        over.push(Insn {
                            at: insn.at,
                            ..Insn::new(0x05, (place[to[way]] - from) as u32)
                        });
                    } else {
                        ways[way] = place[to[way]] - place[i] - 1;
                    }
                }
                if insn.is_jump() {
                    (insn.jt, insn.jf) = (ways[0] as u8, ways[1] as u8);
                }
            }
            out.push(insn);
            out.extend(over);
        }
        return out;
    }
}

/// The program that keeps `snap` bytes of what the condition holds for.
pub fn program(cond: &Cond, snap: u32) -> Result<Vec<Insn>, String> {
    let mut maker = Maker::default();
    maker.node(0x06, 0, [DROP; 2]);
    maker.node(0x06, snap, [KEEP; 2]);
    let first = maker.cond(cond, KEEP, DROP)?;
    shorten(&mut maker.nodes, first)?;
    let program = lay(&maker.nodes, first);
    if program.len() > LONGEST {
        return Err(format!("{} instructions; a kernel loads {LONGEST}", program.len()));
    }
    check(&program)?;
    Ok(program)
}
