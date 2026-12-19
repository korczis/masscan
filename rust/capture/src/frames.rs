//! What `masscan-capture` writes, version 1. First one line of JSON, the [`Header`], which says
//! what was opened and how. Then records, little-endian, each a multiple of 8 bytes long, that
//! start with their type and 7 zero bytes:
//!
//! - 1, a packet: time in nanoseconds since 1970 (u64), bytes captured (u32), bytes on the wire
//!   (u32), the captured bytes, zeros to a multiple of 8;
//! - 2, loss: packets received, dropped by the kernel, dropped by the interface (u64 each),
//!   [`UNKNOWN`] when the backend does not count it; sent at least every second, and at the end;
//! - 3, the end: its [`Reason`] (u8), 7 zero bytes, the length of a text (u32), the text, zeros
//!   to a multiple of 8. Nothing follows it.
//!
//! [`Writer`] writes it in blocks. [`header`] and [`record`] decode it from bytes and trust none
//! of them: every length is bounded and everything malformed is an error. [`Reader`] decodes
//! from anything that reads.

use packet::proved::span;
use serde::{Deserialize, Serialize};
use std::io::{self, ErrorKind, Read, Write};

pub const SCHEMA: &str = "masscan.capture/v1";
/// Longest header line, its newline included.
pub const HEADER_MOST: usize = 65536;
/// Most bytes of one packet.
pub const SNAPLEN_MOST: u32 = 262_144;
/// Longest text of an end record.
pub const TEXT_MOST: u32 = 4096;
/// A counter the backend does not have.
pub const UNKNOWN: u64 = u64::MAX;
/// Bytes gathered before they are written.
const BLOCK: usize = 1 << 16;

/// What was asked for, and what holds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Pair<T> {
    pub requested: T,
    pub effective: T,
}

/// A link type: libpcap's number and its name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Link {
    pub number: i32,
    pub name: String,
}

/// How long the kernel may hold packets back: `ms`, or not at all when `immediate`. When
/// immediate, `ms` is how often the program wakes up without packets.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Latency {
    pub immediate: bool,
    pub ms: u32,
}

/// Which counters of the loss records the backend has.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Counters {
    pub received: bool,
    pub kernel: bool,
    pub interface: bool,
}

/// What reads the packets, and what libpcap tells of it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Backend {
    pub system: String,
    /// `bpf`, `packet socket`, `savefile` or `unknown`.
    pub kind: String,
    pub counters: Counters,
    /// Facts libpcap does not report, and so are not claimed.
    pub notes: Vec<String>,
}

/// A setting that was asked for and could not be honoured. One that decides what is read (the
/// interface, the filter, the direction) is never here: it ends the program instead.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Unsupported {
    pub setting: String,
    pub reason: String,
}

/// The first line.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Header {
    pub schema: String,
    pub interface: Option<String>,
    pub file: Option<String>,
    pub link: Link,
    pub snaplen: Pair<u32>,
    /// The kernel buffer asked for; libpcap does not say what was granted.
    pub buffer: Option<u32>,
    pub promiscuous: Pair<bool>,
    pub direction: String,
    pub latency: Latency,
    /// `micro` or `nano`: what the timestamps of the source were. Records carry nanoseconds.
    pub precision: Pair<String>,
    pub filter: String,
    /// Length of the filter's program, 0 without one.
    pub instructions: u32,
    pub libpcap: String,
    pub backend: Backend,
    pub unsupported: Vec<Unsupported>,
}

/// Counters of a loss record.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Loss {
    pub received: u64,
    pub kernel: u64,
    pub interface: u64,
}

impl Loss {
    pub const UNKNOWN: Loss = Loss { received: UNKNOWN, kernel: UNKNOWN, interface: UNKNOWN };
}

/// Why a capture ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reason {
    Signal = 1,
    Seconds = 2,
    EndOfFile = 3,
    InterfaceGone = 4,
    Error = 5,
}

impl Reason {
    const ALL: [Reason; 5] =
        [Reason::Signal, Reason::Seconds, Reason::EndOfFile, Reason::InterfaceGone, Reason::Error];
}

/// One record.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Record {
    Packet { time: u64, wire: u32, data: Vec<u8> },
    Loss(Loss),
    End { reason: Reason, text: String },
}

/// Writes the format into `out`, a block at a time.
pub struct Writer<W: Write> {
    out: W,
    block: Vec<u8>,
}

fn padding(length: usize) -> usize {
    length.next_multiple_of(8) - length
}

impl<W: Write> Writer<W> {
    pub fn new(out: W) -> Self {
        Self { out, block: Vec::with_capacity(BLOCK * 2) }
    }

    pub fn header(&mut self, header: &Header) -> io::Result<()> {
        serde_json::to_writer(&mut self.block, header)?;
        self.block.push(b'\n');
        self.spill()
    }

    /// A packet: at most [`SNAPLEN_MOST`] bytes of `data` are kept, and its wire length is never
    /// less than what was captured.
    pub fn packet(&mut self, time: u64, wire: u32, data: &[u8]) -> io::Result<()> {
        let data = &data[..data.len().min(SNAPLEN_MOST as usize)];
        let captured = data.len() as u32;
        self.start(1);
        self.block.extend(time.to_le_bytes());
        self.block.extend(captured.to_le_bytes());
        self.block.extend(wire.max(captured).to_le_bytes());
        self.block.extend(data);
        self.block.resize(self.block.len() + padding(data.len()), 0);
        self.spill()
    }

    pub fn loss(&mut self, loss: &Loss) -> io::Result<()> {
        self.start(2);
        for n in [loss.received, loss.kernel, loss.interface] {
            self.block.extend(n.to_le_bytes());
        }
        self.spill()
    }

    /// The end, with at most [`TEXT_MOST`] bytes of `text`, cut where a character starts.
    pub fn end(&mut self, reason: Reason, text: &str) -> io::Result<()> {
        let cut = (0..=text.len().min(TEXT_MOST as usize)).rfind(|at| text.is_char_boundary(*at));
        let text = &text.as_bytes()[..cut.unwrap_or(0)];
        self.start(3);
        self.block.extend([reason as u8, 0, 0, 0, 0, 0, 0, 0]);
        self.block.extend((text.len() as u32).to_le_bytes());
        self.block.extend(text);
        self.block.resize(self.block.len() + padding(4 + text.len()), 0);
        self.spill()
    }

    fn start(&mut self, kind: u8) {
        self.block.extend([kind, 0, 0, 0, 0, 0, 0, 0]);
    }

    fn spill(&mut self) -> io::Result<()> {
        if self.block.len() >= BLOCK { self.flush() } else { Ok(()) }
    }

    /// Writes what is gathered, and flushes `out`.
    pub fn flush(&mut self) -> io::Result<()> {
        self.out.write_all(&self.block)?;
        self.block.clear();
        self.out.flush()
    }
}

/// `count` bytes of `buf` from `at`, if it has them.
fn take(buf: &[u8], at: usize, count: usize) -> Option<&[u8]> {
    let within = span(buf.len() as u64, at as u64, count as u64);
    within.ok.then(|| &buf[at..within.end as usize])
}

fn le32(bytes: &[u8]) -> u32 {
    u32::from_le_bytes(bytes[..4].try_into().unwrap_or_default())
}

fn le64(bytes: &[u8]) -> u64 {
    u64::from_le_bytes(bytes[..8].try_into().unwrap_or_default())
}

fn zeros(bytes: &[u8], what: &str) -> Result<(), String> {
    match bytes.iter().all(|b| *b == 0) {
        true => Ok(()),
        false => Err(format!("{what} is not zero")),
    }
}

/// The header at the start of `buf`, and how many bytes it took; `None` while its line is not
/// complete.
pub fn header(buf: &[u8]) -> Result<Option<(Header, usize)>, String> {
    let Some(end) = buf.iter().take(HEADER_MOST).position(|b| *b == b'\n') else {
        return match buf.len() < HEADER_MOST {
            true => Ok(None),
            false => Err(format!("no header line within {HEADER_MOST} bytes")),
        };
    };
    let header: Header =
        serde_json::from_slice(&buf[..end]).map_err(|e| format!("the header is wrong: {e}"))?;
    if header.schema != SCHEMA {
        return Err(format!("the schema is {}, not {SCHEMA}", header.schema));
    }
    if !(1..=SNAPLEN_MOST).contains(&header.snaplen.effective) {
        return Err(format!(
            "a snaplen of {} is not from 1 to {SNAPLEN_MOST}",
            header.snaplen.effective
        ));
    }
    Ok(Some((header, end + 1)))
}

/// The record at the start of `buf`, and how many bytes it took; `None` while it is not
/// complete. No packet may have more than `snaplen` bytes, the header's effective one.
pub fn record(buf: &[u8], snaplen: u32) -> Result<Option<(Record, usize)>, String> {
    let Some(head) = take(buf, 0, 8) else { return Ok(None) };
    zeros(&head[1..], "a record's reserved part")?;
    match head[0] {
        1 => packet(buf, snaplen),
        2 => Ok(take(buf, 8, 24).map(|n| {
            let loss = Loss { received: le64(n), kernel: le64(&n[8..]), interface: le64(&n[16..]) };
            (Record::Loss(loss), 32)
        })),
        3 => end(buf),
        kind => Err(format!("no record has the type {kind}")),
    }
}

fn packet(buf: &[u8], snaplen: u32) -> Result<Option<(Record, usize)>, String> {
    let Some(fields) = take(buf, 8, 16) else { return Ok(None) };
    let (time, captured, wire) = (le64(fields), le32(&fields[8..]), le32(&fields[12..]));
    if captured > snaplen.min(SNAPLEN_MOST) || captured > wire {
        return Err(format!(
            "a packet of {captured} bytes, {wire} on the wire, with a snaplen of {snaplen}"
        ));
    }
    let captured = captured as usize;
    let size = captured + padding(captured);
    let Some(body) = take(buf, 24, size) else { return Ok(None) };
    zeros(&body[captured..], "a packet's padding")?;
    Ok(Some((Record::Packet { time, wire, data: body[..captured].to_vec() }, 24 + size)))
}

fn end(buf: &[u8]) -> Result<Option<(Record, usize)>, String> {
    let Some(fields) = take(buf, 8, 12) else { return Ok(None) };
    let reason = Reason::ALL.into_iter().find(|r| *r as u8 == fields[0]);
    let reason = reason.ok_or_else(|| format!("no end has the reason {}", fields[0]))?;
    zeros(&fields[1..8], "an end's reserved part")?;
    let length = le32(&fields[8..]);
    if length > TEXT_MOST {
        return Err(format!("an end's text has {length} bytes, more than {TEXT_MOST}"));
    }
    let length = length as usize;
    let size = 4 + length + padding(4 + length);
    let Some(body) = take(buf, 16, size) else { return Ok(None) };
    zeros(&body[4 + length..], "an end's padding")?;
    let text =
        std::str::from_utf8(&body[4..4 + length]).map_err(|e| format!("an end's text: {e}"))?;
    Ok(Some((Record::End { reason, text: text.into() }, 16 + size)))
}

/// Reads the format from `input`.
pub struct Reader<R: Read> {
    input: R,
    buf: Vec<u8>,
    snaplen: Option<u32>,
    ended: bool,
}

impl<R: Read> Reader<R> {
    pub fn new(input: R) -> Self {
        Self { input, buf: Vec::new(), snaplen: None, ended: false }
    }

    /// The header; it comes before every record.
    pub fn header(&mut self) -> Result<Header, String> {
        let header = self.pull(header)?;
        self.snaplen = Some(header.snaplen.effective);
        Ok(header)
    }

    /// The next record; `None` after the end record.
    pub fn record(&mut self) -> Result<Option<Record>, String> {
        let snaplen = self.snaplen.ok_or("the header is read first")?;
        if self.ended {
            return Ok(None);
        }
        let record = self.pull(|buf| record(buf, snaplen))?;
        self.ended = matches!(record, Record::End { .. });
        Ok(Some(record))
    }

    fn pull<T>(
        &mut self,
        decode: impl Fn(&[u8]) -> Result<Option<(T, usize)>, String>,
    ) -> Result<T, String> {
        loop {
            if let Some((item, used)) = decode(&self.buf)? {
                self.buf.drain(..used);
                return Ok(item);
            }
            if !fill(&mut self.input, &mut self.buf)? {
                let place =
                    if self.buf.is_empty() { "before its end record" } else { "inside a record" };
                return Err(format!("the input ends {place}"));
            }
        }
    }
}

/// Reads more of `input` into `buf`; false at its end. It is not generic, so that one copy of it
/// is all there is.
fn fill(input: &mut dyn Read, buf: &mut Vec<u8>) -> Result<bool, String> {
    let mut chunk = [0; 8192];
    loop {
        match input.read(&mut chunk) {
            Err(e) if e.kind() == ErrorKind::Interrupted => {}
            read => {
                let read = read.map_err(|e| format!("the input can not be read: {e}"))?;
                buf.extend_from_slice(&chunk[..read]);
                return Ok(read > 0);
            }
        }
    }
}
