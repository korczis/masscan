//! Filter expressions that need no name service. libpcap looks a host, network, port or protocol
//! name up through the system's resolver while it compiles, and that can send a query. So an
//! expression is taken only when each of its words is a keyword of pcap-filter(7) or a number,
//! an address or a range written in digits; this runs before `pcap_compile` sees it.

use std::net::Ipv6Addr;

/// Longest expression taken, in bytes.
pub const MOST: usize = 16384;

/// The keywords of libpcap's scanner that name no host. `gateway` is left out, as it looks its
/// host up; so are `geneve`, `ifindex` and `vxlan`, which an older libpcap would take for a name.
const KEYWORDS: &str = "
    dst src host net mask port portrange proto protochain type subtype direction dir address1
    addr1 address2 addr2 address3 addr3 address4 addr4 ra ta less greater byte broadcast
    multicast and or not len inbound outbound vlan mpls pppoed pppoes lane llc metac bcc sc
    ilmic oamf4ec oamf4sc oam oamf4 connectmsg metaconnect vpi vci fisu lssu msu hfisu hlssu
    hmsu sio opc dpc sls hsio hopc hdpc hsls on ifname rnr rulenum reason rset ruleset srnr
    subrulenum action link ether ppp slip fddi tr wlan arp rarp ip sctp tcp udp icmp igmp igrp
    pim vrrp carp radio ip6 icmp6 ah esp atalk aarp decnet lat sca moprc mopdl iso esis es-is
    isis is-is l1 l2 iih lsp snp csnp psnp clnp stp ipx netbeui icmptype icmpcode icmp6type
    icmp6code tcpflags icmp-echoreply icmp-unreach icmp-sourcequench icmp-redirect icmp-echo
    icmp-routeradvert icmp-routersolicit icmp-timxceed icmp-paramprob icmp-tstamp
    icmp-tstampreply icmp-ireq icmp-ireqreply icmp-maskreq icmp-maskreply
    icmp6-destinationunreach icmp6-packettoobig icmp6-timeexceeded icmp6-parameterproblem
    icmp6-echo icmp6-echoreply icmp6-multicastlistenerquery icmp6-multicastlistenerreportv1
    icmp6-multicastlistenerdone icmp6-routersolicit icmp6-routeradvert icmp6-neighborsolicit
    icmp6-neighboradvert icmp6-redirect icmp6-routerrenum icmp6-nodeinformationquery
    icmp6-nodeinformationresponse icmp6-ineighbordiscoverysolicit icmp6-ineighbordiscoveryadvert
    icmp6-multicastlistenerreportv2 icmp6-homeagentdiscoveryrequest
    icmp6-homeagentdiscoveryreply icmp6-mobileprefixsolicit icmp6-mobileprefixadvert
    icmp6-certpathsolicit icmp6-certpathadvert icmp6-multicastrouteradvert
    icmp6-multicastroutersolicit icmp6-multicastrouterterm tcp-fin tcp-syn tcp-rst tcp-push
    tcp-ack tcp-urg tcp-ece tcp-cwr
";

/// What may stand between words: operators, brackets, the escape of a protocol, and blanks.
const BETWEEN: &str = "()[]!=<>+*/%&|^\\ \t\r\n";

/// Ok when `expr` names nothing that libpcap would look up; else what is wrong with it.
pub fn check(expr: &str) -> Result<(), String> {
    if expr.len() > MOST {
        return Err(format!("a filter has at most {MOST} bytes, not {}", expr.len()));
    }
    if let Some(c) = expr.chars().find(|c| !(word_char(*c) || BETWEEN.contains(*c))) {
        return Err(format!("{c:?} is not part of a filter"));
    }
    let mut before = "";
    // A piece ends at `]`; what follows its last `[` is the inside of brackets.
    for piece in expr.split(']') {
        let (outside, inside) = piece.rsplit_once('[').unwrap_or((piece, ""));
        for (text, bracketed) in [(outside, false), (inside, true)] {
            for word in text.split(|c| !word_char(c)).filter(|w| !w.is_empty()) {
                if !plain(word, before, bracketed) {
                    return Err(format!(
                        "{word} is a name, and no name is looked up: write addresses, ports \
                         and protocols as numbers"
                    ));
                }
                before = word;
            }
        }
    }
    Ok(())
}

fn word_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || "_.:-".contains(c)
}

/// Whether libpcap reads `word` without a lookup. `N:N` is an offset and a size only between
/// brackets, and `N-N` a range only after `portrange`; elsewhere libpcap takes them for names.
fn plain(word: &str, before: &str, bracketed: bool) -> bool {
    let pair = |sep| word.split_once(sep).is_some_and(|(a, b)| number(a) && number(b));
    KEYWORDS.split_ascii_whitespace().any(|k| k == word)
        || word.bytes().all(|b| b == b'-')
        || number(word)
        || dotted(word)
        || word.parse::<Ipv6Addr>().is_ok()
        || mac(word)
        || (bracketed && pair(':'))
        || (before == "portrange" && pair('-'))
}

fn hex(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|b| b.is_ascii_hexdigit())
}

fn decimal(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit())
}

/// A number as libpcap reads one: decimal, octal, or hexadecimal after `0x`.
fn number(text: &str) -> bool {
    text.strip_prefix("0x").or(text.strip_prefix("0X")).map_or(decimal(text), hex)
}

/// An IPv4 address or network in two to four decimal parts.
fn dotted(text: &str) -> bool {
    let parts: Vec<&str> = text.split('.').collect();
    (2..=4).contains(&parts.len()) && parts.iter().all(|p| decimal(p))
}

/// A MAC address in one of the forms libpcap takes.
fn mac(text: &str) -> bool {
    let six = |sep: char| {
        let parts: Vec<&str> = text.split(sep).collect();
        parts.len() == 6 && parts.iter().all(|p| p.len() <= 2 && hex(p))
    };
    let parts: Vec<&str> = text.split('.').collect();
    six(':') || six('-') || (parts.len() == 3 && parts.iter().all(|p| p.len() == 4 && hex(p)))
}
