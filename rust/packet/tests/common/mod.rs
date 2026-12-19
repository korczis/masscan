//! Packets made by hand, with addresses for documentation only, and the pcap files around them.
#![allow(dead_code)]

pub const A: [u8; 4] = [192, 0, 2, 1];
pub const B: [u8; 4] = [198, 51, 100, 2];
pub const A6: [u8; 16] = [0x20, 1, 0xd, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
pub const B6: [u8; 16] = [0x20, 1, 0xd, 0xb8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2];

pub const SYN: u8 = 2;
pub const FIN: u8 = 1;
pub const RST: u8 = 4;
pub const ACK: u8 = 16;
pub const PSH: u8 = 8;

pub fn tcp(sport: u16, dport: u16, seq: u32, flags: u8, data: &[u8]) -> Vec<u8> {
    let mut t = Vec::new();
    t.extend(sport.to_be_bytes());
    t.extend(dport.to_be_bytes());
    t.extend(seq.to_be_bytes());
    t.extend(1u32.to_be_bytes());
    t.extend([0x50, flags, 0xff, 0xff, 0, 0, 0, 0]);
    t.extend(data);
    t
}

pub fn udp(sport: u16, dport: u16, data: &[u8]) -> Vec<u8> {
    let mut u = Vec::new();
    u.extend(sport.to_be_bytes());
    u.extend(dport.to_be_bytes());
    u.extend((8 + data.len() as u16).to_be_bytes());
    u.extend([0, 0]);
    u.extend(data);
    u
}

pub fn ipv4(src: [u8; 4], dst: [u8; 4], proto: u8, body: &[u8]) -> Vec<u8> {
    let mut ip = vec![0x45, 0];
    ip.extend((20 + body.len() as u16).to_be_bytes());
    ip.extend([0, 1, 0, 0, 64, proto, 0, 0]);
    ip.extend(src);
    ip.extend(dst);
    ip.extend(body);
    ip
}

pub fn ipv6(src: [u8; 16], dst: [u8; 16], proto: u8, body: &[u8]) -> Vec<u8> {
    let mut ip = vec![0x60, 0, 0, 0];
    ip.extend((body.len() as u16).to_be_bytes());
    ip.extend([proto, 64]);
    ip.extend(src);
    ip.extend(dst);
    ip.extend(body);
    ip
}

pub fn ether(kind: u16, body: &[u8]) -> Vec<u8> {
    let mut e = vec![2, 0, 0, 0, 0, 2, 2, 0, 0, 0, 0, 1];
    e.extend(kind.to_be_bytes());
    e.extend(body);
    e
}

/// An Ethernet frame with IPv4 and TCP from A to B, or from B to A.
pub fn segment(back: bool, seq: u32, flags: u8, data: &[u8]) -> Vec<u8> {
    let (s, d, sp, dp) = if back { (B, A, 80, 40000) } else { (A, B, 40000, 80) };
    ether(0x0800, &ipv4(s, d, 6, &tcp(sp, dp, seq, flags, data)))
}

/// A pcap file of these packets, little-endian, microseconds, Ethernet unless said.
pub fn pcap(link: u32, packets: &[Vec<u8>]) -> Vec<u8> {
    pcap_timed(
        link,
        &packets.iter().enumerate().map(|(i, p)| (i as u32, p.clone())).collect::<Vec<_>>(),
    )
}

pub fn pcap_timed(link: u32, packets: &[(u32, Vec<u8>)]) -> Vec<u8> {
    let mut f = vec![0xd4, 0xc3, 0xb2, 0xa1, 2, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 0, 0];
    f.extend(link.to_le_bytes());
    for (seconds, p) in packets {
        f.extend(seconds.to_le_bytes());
        f.extend(0u32.to_le_bytes());
        f.extend((p.len() as u32).to_le_bytes());
        f.extend((p.len() as u32).to_le_bytes());
        f.extend(p);
    }
    f
}
