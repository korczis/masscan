//! Filters that need no name service pass, and every word libpcap would look up is refused
//! before libpcap sees it.

use capture::filter::{MOST, check};

#[test]
fn numbers_and_keywords_pass() {
    let plain = [
        "",
        "tcp port 80",
        "host 192.0.2.1 and not port 22",
        "src net 198.51.100.0/24 or dst net 203.0.113",
        "net 192.0.2.0 mask 255.255.255.0",
        "ip6 host 2001:db8::1 or ip6 net 2001:db8::/32",
        "ip6 host ::ffff:192.0.2.1",
        "ether host 02:00:00:00:00:01 or ether src 02-00-00-00-00-02 or ether dst 0200.0000.0003",
        "tcp[13:1] & 2 != 0 and ip[2:2] > 40",
        "tcp[tcpflags] & (tcp-syn|tcp-ack) == tcp-syn",
        "icmp6[icmp6type] == icmp6-echo or icmp[icmptype] == icmp-echoreply",
        "tcp portrange 1-1024",
        "len - 4 > 60 and greater 64",
        "ip proto \\tcp or ip6 protochain 6",
        "vlan 100 and udp dst port 0x35",
        "(arp or rarp) and ether broadcast",
    ];
    for expr in plain {
        assert_eq!(check(expr), Ok(()), "{expr}");
    }
}

#[test]
fn names_are_refused() {
    let names = [
        ("host www.example.com", "www.example.com"),
        ("tcp port http", "http"),
        ("net example", "example"),
        ("gateway 192.0.2.1", "gateway"),
        ("ip proto ospf", "ospf"),
        ("geneve and udp", "geneve"),
        ("host 1:2", "1:2"),
        ("host 1-2", "1-2"),
        ("tcp[13:1x] != 0", "13:1x"),
        ("host 192.0.2.1.5", "192.0.2.1.5"),
        ("host 192.0.2.1a", "192.0.2.1a"),
        ("host 0x1.0x2", "0x1.0x2"),
        ("ether host 02:00:00", "02:00:00"),
        ("ether host 02ab.0000", "02ab.0000"),
        ("len-4 > 60", "len-4"),
        ("TCP port 80", "TCP"),
    ];
    for (expr, word) in names {
        let refused = check(expr).unwrap_err();
        assert!(refused.starts_with(&format!("{word} is a name")), "{expr}: {refused}");
    }
}

#[test]
fn other_characters_and_long_filters_are_refused() {
    assert_eq!(check("host '192.0.2.1'"), Err("'\\'' is not part of a filter".into()));
    assert_eq!(check("port 80;"), Err("';' is not part of a filter".into()));
    let long = "tcp ".repeat(MOST / 4 + 1);
    assert_eq!(check(&long), Err(format!("a filter has at most 16384 bytes, not {}", MOST + 4)));
}
