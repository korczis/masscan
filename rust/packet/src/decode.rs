//! The headers of a packet: link, network and transport. Nothing is read without asking
//! `proved::span`, and what can not be understood is said instead of guessed.

use crate::proved;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};
use std::ops::Range;

/// What was wrong with a packet, as bits.
pub const CUT: u32 = 1;
pub const BAD: u32 = 2;
pub const FRAGMENT: u32 = 4;
pub const UNSUPPORTED: u32 = 8;

pub const NO_VLAN: u16 = 0xffff;
pub const TCP: u8 = 6;
pub const UDP: u8 = 17;
pub const FIN: u8 = 1;
pub const SYN: u8 = 2;
pub const RST: u8 = 4;
pub const ACK: u8 = 16;

/// The link types there is a decoder for, by the number in a pcap file.
pub const LINKS: [(u16, &str); 8] = [
    (0, "null"),
    (1, "ethernet"),
    (12, "raw"),
    (14, "raw"),
    (101, "raw"),
    (108, "null"),
    (113, "sll"),
    (276, "sll2"),
];

pub fn link_name(link: u16) -> Option<&'static str> {
    LINKS.iter().find(|(number, _)| *number == link).map(|(_, name)| *name)
}

/// Bytes that are only read where they are.
#[derive(Clone, Copy)]
pub struct Bytes<'a>(pub &'a [u8]);

impl<'a> Bytes<'a> {
    pub fn get(self, at: usize, count: usize) -> Option<&'a [u8]> {
        let span = proved::span(self.0.len() as u64, at as u64, count as u64);
        if span.ok { self.0.get(at..span.end as usize) } else { None }
    }

    pub fn byte(self, at: usize) -> Option<u8> {
        self.get(at, 1).map(|b| b[0])
    }

    pub fn half(self, at: usize) -> Option<u16> {
        self.get(at, 2).map(|b| u16::from_be_bytes([b[0], b[1]]))
    }

    pub fn word(self, at: usize) -> Option<u32> {
        self.get(at, 4).map(|b| u32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn address(self, at: usize, size: usize) -> Option<[u8; 16]> {
        let mut out = [0; 16];
        out[..size].copy_from_slice(self.get(at, size)?);
        Some(out)
    }
}

/// An address as the batches carry it: IPv4 in the first four bytes.
pub fn address(version: u8, bytes: &[u8; 16]) -> IpAddr {
    let [a, b, c, d, ..] = *bytes;
    if version == 4 { Ipv4Addr::new(a, b, c, d).into() } else { Ipv6Addr::from(*bytes).into() }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Packet {
    pub link: u16,
    pub ethertype: u16,
    pub vlan: [u16; 2],
    /// 4, 6, or 0 without IP.
    pub version: u8,
    pub proto: u8,
    pub hops: u8,
    pub flags: u8,
    pub sport: u16,
    pub dport: u16,
    pub src: [u8; 16],
    pub dst: [u8; 16],
    pub seq: u32,
    pub ack: u32,
    /// Where the payload lies in the packet, as far as it was captured.
    pub payload: Range<usize>,
    /// How long the headers say it was.
    pub payload_wire: u32,
    pub problems: u32,
}

impl Default for Packet {
    fn default() -> Self {
        Self {
            link: 0,
            ethertype: 0,
            vlan: [NO_VLAN; 2],
            version: 0,
            proto: 0,
            hops: 0,
            flags: 0,
            sport: 0,
            dport: 0,
            src: [0; 16],
            dst: [0; 16],
            seq: 0,
            ack: 0,
            payload: 0..0,
            payload_wire: 0,
            problems: 0,
        }
    }
}

impl Packet {
    /// Reads the headers of `data`, which was `wire` bytes long before it was cut.
    pub fn decode(link: u16, data: &[u8], wire: u32) -> Self {
        let mut out = Self { link, ..Self::default() };
        if data.len() < wire as usize {
            out.problems |= CUT;
        }
        // A header that is not there was cut off, or the packet is broken. Both are said.
        if out.link_header(Bytes(data), wire as usize).is_none() {
            out.problems |= if out.problems & CUT == 0 { BAD } else { 0 };
            out.payload = 0..0;
        }
        out
    }

    fn fault(&mut self, problem: u32) -> Option<()> {
        self.problems |= problem;
        Some(())
    }

    fn link_header(&mut self, data: Bytes<'_>, wire: usize) -> Option<()> {
        let mut at = match self.link {
            1 => {
                self.ethertype = data.half(12)?;
                14
            }
            113 => {
                self.ethertype = data.half(14)?;
                16
            }
            276 => {
                self.ethertype = data.half(0)?;
                20
            }
            0 | 108 => {
                // The family in the byte order of the machine that wrote it.
                let family = data.word(0)?;
                let family = if family > 0xffff { family.swap_bytes() } else { family };
                self.ethertype = match family {
                    2 => 0x0800,
                    10 | 24 | 28 | 30 => 0x86dd,
                    _ => 0,
                };
                4
            }
            _ => {
                self.ethertype = if data.byte(0)? >> 4 == 6 { 0x86dd } else { 0x0800 };
                0
            }
        };
        let mut tags = 0;
        while matches!(self.ethertype, 0x8100 | 0x88a8 | 0x9100) {
            let Some(vlan) = self.vlan.get_mut(tags) else { return self.fault(UNSUPPORTED) };
            *vlan = data.half(at)? & 0x0fff;
            self.ethertype = data.half(at + 2)?;
            (tags, at) = (tags + 1, at + 4);
        }
        match self.ethertype {
            0x0800 => self.ipv4(data, at, wire),
            0x86dd => self.ipv6(data, at, wire),
            _ => {
                self.payload = at.min(data.0.len())..data.0.len();
                self.payload_wire = wire.saturating_sub(at) as u32;
                Some(())
            }
        }
    }

    fn ipv4(&mut self, data: Bytes<'_>, at: usize, wire: usize) -> Option<()> {
        let first = data.byte(at)?;
        let header = usize::from(first & 0xf) * 4;
        if first >> 4 != 4 || header < 20 {
            return self.fault(BAD);
        }
        let total = match usize::from(data.half(at + 2)?) {
            // A packet the adapter was to cut up has no length yet; then the frame's counts.
            0 => wire.saturating_sub(at),
            total => total,
        };
        let part = data.half(at + 6)?;
        (self.version, self.hops, self.proto) = (4, data.byte(at + 8)?, data.byte(at + 9)?);
        (self.src, self.dst) = (data.address(at + 12, 4)?, data.address(at + 16, 4)?);
        let Some(size) = total.checked_sub(header) else { return self.fault(BAD) };
        // More to come, or not the first part: the transport header is elsewhere or not whole.
        if part & 0x3fff != 0 {
            return self.fault(FRAGMENT);
        }
        self.transport(data, at + header, size)
    }

    fn ipv6(&mut self, data: Bytes<'_>, at: usize, wire: usize) -> Option<()> {
        if data.byte(at)? >> 4 != 6 {
            return self.fault(BAD);
        }
        let mut size = match usize::from(data.half(at + 4)?) {
            0 => wire.saturating_sub(at + 40),
            size => size,
        };
        let mut proto = data.byte(at + 6)?;
        (self.version, self.hops) = (6, data.byte(at + 7)?);
        (self.src, self.dst) = (data.address(at + 8, 16)?, data.address(at + 24, 16)?);
        let mut at = at + 40;
        // Extension headers, as many as a sane packet has.
        for _ in 0..8 {
            self.proto = proto;
            let long = match proto {
                44 => return self.fault(FRAGMENT),
                0 | 43 | 60 => usize::from(data.byte(at + 1)?) * 8 + 8,
                _ => return self.transport(data, at, size),
            };
            proto = data.byte(at)?;
            at += long;
            let Some(rest) = size.checked_sub(long) else { return self.fault(BAD) };
            size = rest;
        }
        self.fault(UNSUPPORTED)
    }

    /// The transport header at `at`, with `size` bytes from there to the end of the IP packet.
    fn transport(&mut self, data: Bytes<'_>, at: usize, size: usize) -> Option<()> {
        let header = match self.proto {
            TCP => {
                (self.sport, self.dport) = (data.half(at)?, data.half(at + 2)?);
                (self.seq, self.ack) = (data.word(at + 4)?, data.word(at + 8)?);
                self.flags = data.byte(at + 13)?;
                match usize::from(data.byte(at + 12)? >> 4) * 4 {
                    header @ 20.. => header,
                    _ => return self.fault(BAD),
                }
            }
            UDP => {
                (self.sport, self.dport) = (data.half(at)?, data.half(at + 2)?);
                8
            }
            _ => 0,
        };
        let Some(size) = size.checked_sub(header) else { return self.fault(BAD) };
        self.payload_wire = size as u32;
        let from = (at + header).min(data.0.len());
        // What follows the IP packet in the frame is padding.
        self.payload = from..from.saturating_add(size).min(data.0.len());
        if self.payload.len() < size {
            // The frame was whole and still has fewer bytes than its headers say.
            return self.fault(if self.problems & CUT == 0 { BAD } else { CUT });
        }
        Some(())
    }
}
