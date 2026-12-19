mod common;
use common::*;
use packet::decode::{self, BAD, CUT, FRAGMENT, NO_VLAN, Packet, UNSUPPORTED, address, link_name};

fn tagged(tags: &[(u16, u16)], kind: u16, body: &[u8]) -> Vec<u8> {
    let mut e = vec![2, 0, 0, 0, 0, 2, 2, 0, 0, 0, 0, 1];
    for (tpid, vid) in tags {
        e.extend(tpid.to_be_bytes());
        e.extend(vid.to_be_bytes());
    }
    e.extend(kind.to_be_bytes());
    e.extend(body);
    e
}

#[test]
fn ethernet_ipv4_tcp() {
    let f = segment(false, 1000, SYN | ACK, b"hello");
    let p = Packet::decode(1, &f, f.len() as u32);
    assert_eq!((p.version, p.proto, p.sport, p.dport, p.seq, p.ack), (4, 6, 40000, 80, 1000, 1));
    assert_eq!((p.flags, p.hops, p.problems, p.payload_wire), (SYN | ACK, 64, 0, 5));
    assert_eq!(&f[p.payload.clone()], b"hello");
    assert_eq!(address(4, &p.src).to_string(), "192.0.2.1");
    assert_eq!(p.vlan, [NO_VLAN; 2]);
}

#[test]
fn padding_after_the_ip_packet_is_no_payload() {
    let mut f = segment(false, 1, ACK, b"ab");
    f.extend([0; 6]);
    let p = Packet::decode(1, &f, f.len() as u32);
    assert_eq!(&f[p.payload.clone()], b"ab");
}

#[test]
fn two_vlan_tags_and_a_third_is_not_read() {
    let ip = ipv4(A, B, 17, &udp(1, 53, b"x"));
    let p = Packet::decode(1, &tagged(&[(0x88a8, 10), (0x8100, 0x2014)], 0x0800, &ip), 999);
    assert_eq!((p.vlan, p.dport), ([10, 20], 53));
    let f = tagged(&[(0x8100, 1), (0x8100, 2), (0x9100, 3)], 0x0800, &ip);
    let p = Packet::decode(1, &f, f.len() as u32);
    assert_eq!((p.problems, p.version), (UNSUPPORTED, 0));
}

#[test]
fn other_links() {
    let ip = ipv4(A, B, 17, &udp(5353, 9, b"q"));
    let mut sll = vec![0; 14];
    sll.extend([8, 0]);
    sll.extend(&ip);
    let mut sll2 = vec![8, 0];
    sll2.extend([0; 18]);
    sll2.extend(&ip);
    let mut null = 2u32.to_le_bytes().to_vec();
    null.extend(&ip);
    let mut null_be = 2u32.to_be_bytes().to_vec();
    null_be.extend(&ip);
    let mut null6 = 30u32.to_le_bytes().to_vec();
    null6.extend(ipv6(A6, B6, 17, &udp(1, 2, b"")));
    for (link, f, version) in [
        (113, &sll, 4),
        (276, &sll2, 4),
        (0, &null, 4),
        (108, &null_be, 4),
        (12, &ip, 4),
        (0, &null6, 6),
    ] {
        let p = Packet::decode(link, f, f.len() as u32);
        assert_eq!((p.version, p.problems), (version, 0), "link {link}");
    }
    let mut other = 7u32.to_le_bytes().to_vec();
    other.extend(&ip);
    let p = Packet::decode(0, &other, other.len() as u32);
    assert_eq!((p.ethertype, p.version, p.problems), (0, 0, 0));
    assert_eq!(p.payload, 4..other.len());
    assert_eq!(link_name(113), Some("sll"));
    assert_eq!(link_name(105), None);
}

#[test]
fn arp_has_its_body_as_payload() {
    let f = ether(0x0806, &[0; 28]);
    let p = Packet::decode(1, &f, 60);
    assert_eq!((p.ethertype, p.payload.clone(), p.payload_wire), (0x0806, 14..42, 46));
}

#[test]
fn ipv6_with_extension_headers() {
    let mut hop = vec![6, 0, 0, 0, 0, 0, 0, 0];
    hop.extend(tcp(1, 443, 7, SYN, b""));
    let f = ether(0x86dd, &ipv6(A6, B6, 0, &hop));
    let p = Packet::decode(1, &f, f.len() as u32);
    assert_eq!((p.version, p.proto, p.dport, p.problems), (6, 6, 443, 0));
    assert_eq!(address(6, &p.dst).to_string(), "2001:db8::2");
    let frag = ether(0x86dd, &ipv6(A6, B6, 44, &[17, 0, 0, 1, 0, 0, 0, 1]));
    assert_eq!(Packet::decode(1, &frag, frag.len() as u32).problems, FRAGMENT);
    // Nine extension headers in a row are more than a sane packet has.
    let mut many = Vec::new();
    for _ in 0..9 {
        many.extend([60, 0, 0, 0, 0, 0, 0, 0]);
    }
    let f = ether(0x86dd, &ipv6(A6, B6, 60, &many));
    assert_eq!(Packet::decode(1, &f, f.len() as u32).problems, UNSUPPORTED);
    // An extension header longer than the packet says it is.
    let f = ether(0x86dd, &ipv6(A6, B6, 60, &[6, 9, 0, 0, 0, 0, 0, 0]));
    assert_eq!(Packet::decode(1, &f, f.len() as u32).problems, BAD);
}

#[test]
fn lengths_of_zero_take_the_frames_counts() {
    let mut ip = ipv4(A, B, 17, &udp(1, 2, b"abc"));
    ip[2..4].copy_from_slice(&[0, 0]);
    let p = Packet::decode(12, &ip, ip.len() as u32);
    assert_eq!((p.payload_wire, p.problems), (3, 0));
    let mut ip6 = ipv6(A6, B6, 17, &udp(1, 2, b"abcd"));
    ip6[4..6].copy_from_slice(&[0, 0]);
    let p = Packet::decode(12, &ip6, ip6.len() as u32);
    assert_eq!((p.payload_wire, p.problems), (4, 0));
}

#[test]
fn fragments_of_ipv4_are_said() {
    let mut ip = ipv4(A, B, 17, &udp(1, 53, b"x"));
    ip[6] = 0x20;
    assert_eq!(Packet::decode(12, &ip, ip.len() as u32).problems, FRAGMENT);
    ip[6..8].copy_from_slice(&[0, 8]);
    assert_eq!(Packet::decode(12, &ip, ip.len() as u32).problems, FRAGMENT);
    // Do not fragment alone is no fragment.
    ip[6..8].copy_from_slice(&[0x40, 0]);
    assert_eq!(Packet::decode(12, &ip, ip.len() as u32).problems, 0);
}

#[test]
fn broken_headers_are_said() {
    let good = ipv4(A, B, 6, &tcp(1, 2, 3, ACK, b"xy"));
    let mut cases = Vec::new();
    let mut v = good.clone();
    v[0] = 0x44; // a header of 16 bytes
    cases.push(v);
    let mut v = good.clone();
    v[0] = 0x55; // version 5
    cases.push(v);
    let mut v = good.clone();
    v[2..4].copy_from_slice(&10u16.to_be_bytes()); // shorter than its header
    cases.push(v);
    let mut v = good.clone();
    v[32] = 0x40; // a TCP header of 16 bytes
    cases.push(v);
    let mut v = good.clone();
    v[2..4].copy_from_slice(&30u16.to_be_bytes()); // shorter than the TCP header
    cases.push(v);
    let mut v = good.clone();
    v[2..4].copy_from_slice(&200u16.to_be_bytes()); // longer than the frame, which was whole
    cases.push(v);
    let six = ipv6(A6, B6, 6, &tcp(1, 2, 3, ACK, b""));
    let mut v = six.clone();
    v[0] = 0x40;
    for (i, f) in cases.iter().chain([&v]).enumerate() {
        assert_eq!(Packet::decode(12, f, f.len() as u32).problems, BAD, "case {i}");
    }
}

#[test]
fn a_cut_packet_is_read_as_far_as_it_goes() {
    let f = segment(false, 5, ACK | PSH, &[7; 100]);
    let p = Packet::decode(1, &f[..60], f.len() as u32);
    assert_eq!((p.problems, p.payload_wire, p.sport), (CUT, 100, 40000));
    assert_eq!(p.payload, 54..60);
    // Cut inside the IP header: what is known is kept, the rest said.
    let p = Packet::decode(1, &f[..20], f.len() as u32);
    assert_eq!((p.problems, p.payload), (CUT, 0..0));
    // Not cut and still too short is broken.
    let p = Packet::decode(1, &f[..20], 20);
    assert_eq!(p.problems, BAD);
    assert_eq!(Packet::decode(1, &[], 0).problems, BAD);
}

#[test]
fn other_ip_protocols_have_no_ports() {
    let f = ether(0x0800, &ipv4(A, B, 1, &[8, 0, 0, 0, 0, 0, 0, 0]));
    let p = Packet::decode(1, &f, f.len() as u32);
    assert_eq!((p.proto, p.sport, p.payload_wire), (1, 0, 8));
    assert_eq!(decode::TCP, 6);
}
