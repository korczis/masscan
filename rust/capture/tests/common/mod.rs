//! What the tests share: recorded files made here, packets with addresses for documentation
//! only, a fake libpcap that answers what a test tells it to, and a reader of the output.
#![allow(dead_code)]

use capture::frames::{Header, Reader, Record};
use capture::pcap::{ACTIVATED, Device, Handle, IF_LOOPBACK, IF_UP, Next, Packet, Pcap, Setting};
use capture::run::{Env, main};
use std::cell::Cell;
use std::ffi::{CStr, OsString};
use std::path::PathBuf;
use std::time::Duration;

/// A packet of a recorded file: seconds, micro- or nanoseconds, length on the wire, bytes.
pub type Recorded<'a> = (u32, u32, u32, &'a [u8]);

/// A file in libpcap's format; `nano` gives it nanosecond timestamps.
pub fn pcap_file(nano: bool, link: u32, snaplen: u32, packets: &[Recorded]) -> Vec<u8> {
    let magic: u32 = if nano { 0xa1b2_3c4d } else { 0xa1b2_c3d4 };
    let mut out = magic.to_le_bytes().to_vec();
    out.extend(2u16.to_le_bytes());
    out.extend(4u16.to_le_bytes());
    out.extend([0; 8]);
    out.extend(snaplen.to_le_bytes());
    out.extend(link.to_le_bytes());
    for (seconds, fraction, wire, data) in packets {
        for n in [*seconds, *fraction, data.len() as u32, *wire] {
            out.extend(n.to_le_bytes());
        }
        out.extend(*data);
    }
    out
}

/// An IPv4 packet with a TCP (6) or UDP (17) header and `payload`.
pub fn ipv4(proto: u8, src: [u8; 4], dst: [u8; 4], ports: (u16, u16), payload: &[u8]) -> Vec<u8> {
    let mut l4 = ports.0.to_be_bytes().to_vec();
    l4.extend(ports.1.to_be_bytes());
    if proto == 6 {
        l4.extend([0, 0, 0, 1, 0, 0, 0, 0, 0x50, 0x02, 0xff, 0xff, 0, 0, 0, 0]);
    } else {
        l4.extend((8 + payload.len() as u16).to_be_bytes());
        l4.extend([0, 0]);
    }
    l4.extend(payload);
    let mut ip = vec![0x45, 0];
    ip.extend((20 + l4.len() as u16).to_be_bytes());
    ip.extend([0, 1, 0, 0, 64, proto, 0, 0]);
    ip.extend(src);
    ip.extend(dst);
    ip.extend(l4);
    ip
}

/// `ip` in an Ethernet frame between two locally administered addresses.
pub fn ether(ip: &[u8]) -> Vec<u8> {
    let mut frame = vec![2, 0, 0, 0, 0, 2, 2, 0, 0, 0, 0, 1, 0x08, 0x00];
    frame.extend(ip);
    frame
}

/// A file that is removed when the test ends.
pub struct Temp(pub PathBuf);

impl Temp {
    pub fn new(name: &str, bytes: &[u8]) -> Temp {
        let path = PathBuf::from(env!("CARGO_TARGET_TMPDIR"))
            .join(format!("capture-{name}-{}", std::process::id()));
        std::fs::write(&path, bytes).unwrap();
        Temp(path)
    }

    pub fn path(&self) -> &str {
        self.0.to_str().unwrap()
    }
}

impl Drop for Temp {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// The header and every record of an output that ends well.
pub fn decode(out: &[u8]) -> (Header, Vec<Record>) {
    let mut reader = Reader::new(out);
    let header = reader.header().unwrap();
    let mut records = Vec::new();
    while let Some(record) = reader.record().unwrap() {
        records.push(record);
    }
    (header, records)
}

/// The code and the message of the error line on standard error.
pub fn error(err: &str) -> (String, String) {
    let line: serde_json::Value = serde_json::from_str(err.trim()).unwrap();
    let text = |key: &str| line["error"][key].as_str().unwrap().to_string();
    (text("code"), text("message"))
}

/// What one read of the fake gives.
#[derive(Debug, Clone)]
pub enum Read {
    Packet(i64, i64, u32, Vec<u8>),
    Code(i32),
}

/// A libpcap that answers as told.
#[derive(Debug, Clone)]
pub struct Fake {
    pub version: &'static str,
    pub list: i32,
    pub names: Vec<&'static str>,
    pub open: Result<(), &'static str>,
    /// The setting that answers PCAP_ERROR_ACTIVATED.
    pub refuse: Option<&'static str>,
    pub activate: i32,
    pub direction: i32,
    pub compile: (i32, u32),
    pub install: i32,
    pub link: i32,
    pub link_name: Option<&'static str>,
    pub snapshot: i32,
    pub precision: i32,
    pub reads: Vec<Read>,
    /// Answers of `pcap_stats` in turn; the last one repeats.
    pub stats: Vec<(i32, [u32; 3])>,
    pub error: &'static str,
}

impl Default for Fake {
    fn default() -> Self {
        Fake {
            version: "libpcap version 1.10.4 (with TPACKET_V3)",
            list: 0,
            names: vec!["fake0", "fake1"],
            open: Ok(()),
            refuse: None,
            activate: 0,
            direction: 0,
            compile: (0, 4),
            install: 0,
            link: 1,
            link_name: Some("EN10MB"),
            snapshot: 262_144,
            precision: 0,
            reads: Vec::new(),
            stats: vec![(0, [0, 0, 0])],
            error: "what the fake says",
        }
    }
}

impl Fake {
    fn handle(&self) -> Result<Box<dyn Handle + '_>, String> {
        self.open.map_err(String::from)?;
        Ok(Box::new(FakeHandle { fake: self, at: 0, polls: 0 }))
    }
}

impl Pcap for Fake {
    fn version(&self) -> String {
        self.version.into()
    }

    fn devices(&self) -> (i32, String, Vec<Device>) {
        let device = |(i, name): (usize, &&str)| Device {
            name: name.to_string(),
            description: (i == 0).then(|| "the first".to_string()),
            flags: if i == 0 { IF_UP | IF_LOOPBACK } else { 0 },
        };
        (self.list, self.error.into(), self.names.iter().enumerate().map(device).collect())
    }

    fn create(&self, _: &CStr) -> Result<Box<dyn Handle + '_>, String> {
        self.handle()
    }

    fn offline(&self, _: &CStr, _: i32) -> Result<Box<dyn Handle + '_>, String> {
        self.handle()
    }

    fn link_name(&self, _: i32) -> Option<String> {
        self.link_name.map(String::from)
    }
}

struct FakeHandle<'a> {
    fake: &'a Fake,
    at: usize,
    polls: usize,
}

impl Handle for FakeHandle<'_> {
    fn set(&mut self, setting: Setting) -> i32 {
        let name = match setting {
            Setting::Snaplen(_) => "snaplen",
            Setting::Promiscuous(_) => "promiscuous",
            Setting::Timeout(_) => "latency",
            Setting::Buffer(_) => "buffer",
            Setting::Immediate(_) => "immediate",
            Setting::Precision(_) => "precision",
        };
        if self.fake.refuse == Some(name) { ACTIVATED } else { 0 }
    }

    fn activate(&mut self) -> i32 {
        self.fake.activate
    }

    fn error(&self) -> String {
        self.fake.error.into()
    }

    fn link(&self) -> i32 {
        self.fake.link
    }

    fn snapshot(&self) -> i32 {
        self.fake.snapshot
    }

    fn precision(&self) -> i32 {
        self.fake.precision
    }

    fn direction(&mut self, _: i32) -> i32 {
        self.fake.direction
    }

    fn compile(&mut self, _: &CStr) -> (i32, u32) {
        self.fake.compile
    }

    fn install(&mut self) -> i32 {
        self.fake.install
    }

    fn next(&mut self) -> Next<'_> {
        self.at += 1;
        match self.fake.reads.get(self.at - 1) {
            Some(Read::Packet(seconds, fraction, wire, data)) => {
                Next::Packet(Packet { seconds: *seconds, fraction: *fraction, wire: *wire, data })
            }
            Some(Read::Code(code)) => Next::Code(*code),
            None => Next::Code(0),
        }
    }

    fn stats(&mut self) -> (i32, [u32; 3]) {
        self.polls += 1;
        self.fake.stats[(self.polls - 1).min(self.fake.stats.len() - 1)]
    }
}

/// What a run gave.
pub struct Outcome {
    pub code: i32,
    pub out: Vec<u8>,
    pub err: String,
}

/// Runs the program on `fake` (no libpcap at all when `None`) as on `os`. A signal comes after
/// `stop_after` looks, and each look at the clock finds it `tick` later.
pub fn run(
    fake: Option<Fake>,
    args: &[&str],
    os: &str,
    stop_after: Option<usize>,
    tick: Duration,
) -> Outcome {
    let args: Vec<OsString> = args.iter().map(OsString::from).collect();
    let load = move || {
        let fake = fake.clone().ok_or_else(|| "no libpcap here".to_string())?;
        Ok(Box::new(fake) as Box<dyn Pcap>)
    };
    let looks = Cell::new(0);
    let stopped = || {
        looks.set(looks.get() + 1);
        stop_after.is_some_and(|n| looks.get() > n)
    };
    let clock = Cell::new(Duration::ZERO);
    let elapsed = || {
        clock.set(clock.get() + tick);
        clock.get()
    };
    let env = Env { os, stopped: &stopped, elapsed: &elapsed };
    let (mut out, mut err) = (Vec::new(), Vec::new());
    let code = main(&args, &load, &mut out, &mut err, &env);
    Outcome { code, out, err: String::from_utf8(err).unwrap() }
}
