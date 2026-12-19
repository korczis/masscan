//! Where packets come from: anything that fills a buffer and knows what it lost. `Recorded` reads a
//! pcap file; the server has one more, for the output of `masscan-capture`.

use crate::pool::Buffer;
use std::io::{BufReader, ErrorKind, Read};

/// Longest packet a file may claim to hold, as libpcap has it.
pub const LONGEST: u32 = 262_144;

/// Counters of a source. What it does not know is `None`, and never 0.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Loss {
    pub received: Option<u64>,
    /// Dropped by the system because nobody read in time. No packet or flow can be named.
    pub kernel: Option<u64>,
    /// Dropped by the interface or its driver.
    pub interface: Option<u64>,
}

/// How a read ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Fill {
    /// There may be more.
    More,
    /// The source ended, and why, if it was not simply over.
    End(Option<String>),
}

pub trait Source: Send {
    fn link(&self) -> u16;
    /// Copies packets into `into` until it is full, the source pauses, or it ends.
    fn fill(&mut self, into: &mut Buffer) -> Result<Fill, String>;
    fn loss(&self) -> Loss;
}

/// A recorded pcap file, of either byte order and either precision.
pub struct Recorded {
    /// Read through a buffer of its own: a packet is two small reads.
    from: BufReader<Box<dyn Read + Send>>,
    big: bool,
    nanos: bool,
    link: u16,
    snaplen: u32,
    number: u64,
    /// A packet that did not fit the last buffer.
    waiting: Option<(u64, u32)>,
    data: Vec<u8>,
}

/// Reads exactly, or says how much there was.
fn exact(from: &mut dyn Read, into: &mut [u8]) -> Result<usize, String> {
    let mut have = 0;
    while have < into.len() {
        match from.read(&mut into[have..]) {
            Ok(0) => break,
            Ok(n) => have += n,
            Err(e) if e.kind() == ErrorKind::Interrupted => {}
            Err(e) => return Err(format!("reading the capture: {e}")),
        }
    }
    Ok(have)
}

impl Recorded {
    /// Reads the file's head. `snaplen` is how much of a packet to keep.
    pub fn open(from: impl Read + Send + 'static, snaplen: u32) -> Result<Self, String> {
        let mut from = BufReader::new(Box::new(from) as Box<dyn Read + Send>);
        let mut head = [0; 24];
        let have = exact(&mut from, &mut head)?;
        let (big, nanos) = match head[..4] {
            [0xa1, 0xb2, 0xc3, 0xd4] => (true, false),
            [0xd4, 0xc3, 0xb2, 0xa1] => (false, false),
            [0xa1, 0xb2, 0x3c, 0x4d] => (true, true),
            [0x4d, 0x3c, 0xb2, 0xa1] => (false, true),
            [0x0a, 0x0d, 0x0d, 0x0a] => {
                return Err("a pcapng file; write it as pcap: tcpdump -r in -w out".into());
            }
            _ => return Err("not a pcap file".into()),
        };
        if have < head.len() {
            return Err("the file ends within its head".into());
        }
        let mut out =
            Self { from, big, nanos, link: 0, snaplen, number: 0, waiting: None, data: Vec::new() };
        let link = out.word(&head, 20) & 0xffff;
        out.link = link as u16;
        crate::decode::link_name(out.link)
            .ok_or_else(|| format!("link type {link} is not read"))?;
        Ok(out)
    }

    fn word(&self, bytes: &[u8], at: usize) -> u32 {
        let b = [bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]];
        if self.big { u32::from_be_bytes(b) } else { u32::from_le_bytes(b) }
    }

    /// The next packet into `self.data`: its time and length on the wire.
    fn next(&mut self) -> Result<Option<(u64, u32)>, String> {
        let mut head = [0; 16];
        match exact(&mut self.from, &mut head)? {
            0 => return Ok(None),
            16 => {}
            _ => return Err("the file ends within a packet".into()),
        }
        let [seconds, part, held, wire] = [0, 4, 8, 12].map(|at| self.word(&head, at));
        if held > LONGEST {
            return Err(format!(
                "a packet of {held} bytes, more than {LONGEST}: the file is broken"
            ));
        }
        self.data.resize(held as usize, 0);
        if exact(&mut self.from, &mut self.data)? < held as usize {
            return Err("the file ends within a packet".into());
        }
        self.data.truncate(self.snaplen as usize);
        let part = u64::from(part) * if self.nanos { 1 } else { 1000 };
        Ok(Some((u64::from(seconds) * 1_000_000_000 + part, wire)))
    }
}

impl Source for Recorded {
    fn link(&self) -> u16 {
        self.link
    }

    fn fill(&mut self, into: &mut Buffer) -> Result<Fill, String> {
        into.link = self.link;
        loop {
            let next = match self.waiting.take() {
                Some(kept) => Some(kept),
                // What came before the damage is whole, so it is used, and the damage is told.
                None => match self.next() {
                    Ok(next) => next,
                    Err(why) => return Ok(Fill::End(Some(why))),
                },
            };
            let Some((time, wire)) = next else { return Ok(Fill::End(None)) };
            if !into.push(self.number + 1, time, wire, &self.data) {
                if into.is_empty() {
                    return Err(format!("no buffer holds a packet of {} bytes", self.data.len()));
                }
                self.waiting = Some((time, wire));
                return Ok(Fill::More);
            }
            self.number += 1;
        }
    }

    fn loss(&self) -> Loss {
        Loss::default()
    }
}
