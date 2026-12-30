//! The language of pcap-filter(7), as far as a scan's answers need it, down to conditions over
//! loads. What is left out is refused by name, never read as something else.

use std::net::{Ipv4Addr, Ipv6Addr};

/// Where the expression is wrong, from line 1 and column 1.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Problem {
    pub line: usize,
    pub column: usize,
    pub message: String,
}

impl std::fmt::Display for Problem {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}:{}: {}", self.line, self.column, self.message)
    }
}

/// What the packets start with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Link {
    Ethernet,
    Raw,
}

impl Link {
    /// Bytes before the IP header.
    const fn l3(self) -> u32 {
        match self {
            Self::Ethernet => 14,
            Self::Raw => 0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Place {
    /// From the start of the packet.
    At(u32),
    /// From the end of the IPv4 header, whose length is read at `header`.
    Past {
        header: u32,
        at: u32,
    },
    Length,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Cmp {
    Eq,
    Gt,
    Ge,
    AnyBit,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Arith {
    Number(u32),
    Length,
    /// Bytes of a header: `base` as a place, and an index into it.
    Load {
        base: Place,
        index: Box<Arith>,
        size: u16,
    },
    /// An operator by its instruction code.
    Op(u16, Box<Arith>, Box<Arith>),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Cond {
    Never,
    All(Vec<Cond>),
    Any(Vec<Cond>),
    Not(Box<Cond>),
    /// Bytes of the packet, masked, against a constant.
    Test {
        place: Place,
        size: u16,
        mask: u32,
        cmp: Cmp,
        k: u32,
    },
    Compare {
        cmp: Cmp,
        left: Arith,
        right: Arith,
    },
    /// A condition and the characters that asked for it.
    From((usize, usize), Box<Cond>),
}

pub const WORD: u16 = 0x00;
pub const HALF: u16 = 0x08;
pub const BYTE: u16 = 0x10;

const fn test(at: u32, size: u16, k: u32) -> Cond {
    Cond::Test { place: Place::At(at), size, mask: u32::MAX, cmp: Cmp::Eq, k }
}

fn not(c: Cond) -> Cond {
    Cond::Not(Box::new(c))
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Token {
    Word(String),
    Number(u32),
    Sign(&'static str),
}

const SIGNS: [&str; 23] = [
    "&&", "||", "<<", ">>", ">=", "<=", "==", "!=", "(", ")", "[", "]", "!", "=", "<", ">", "+",
    "-", "*", "/", "%", "&", "|",
];

type Span = (usize, usize);

fn problem(source: &[char], at: usize, message: impl Into<String>) -> Problem {
    let before = &source[..at.min(source.len())];
    let line = before.iter().filter(|c| **c == '\n').count() + 1;
    let column = before.iter().rev().take_while(|c| **c != '\n').count() + 1;
    Problem { line, column, message: message.into() }
}

/// As in C: `0x10` is 16, and so is `020`.
fn number(word: &str) -> Option<u32> {
    let hex = word.strip_prefix("0x").or_else(|| word.strip_prefix("0X"));
    let (digits, base) =
        hex.map_or((word, if word.starts_with('0') { 8 } else { 10 }), |h| (h, 16));
    u32::from_str_radix(digits, base).ok()
}

fn tokens(source: &[char]) -> Result<Vec<(Token, Span)>, Problem> {
    let (mut out, mut i, mut index) = (Vec::new(), 0, 0u32);
    while i < source.len() {
        let c = source[i];
        if c.is_whitespace() {
            i += 1;
            continue;
        }
        // Between brackets a colon comes before the size, elsewhere it belongs to an address.
        let part =
            |c: char| c.is_ascii_alphanumeric() || "_.".contains(c) || c == ':' && index == 0;
        let start = i;
        if part(c) || c == '\\' {
            i += 1;
            while i < source.len() {
                let follows = source.get(i + 1).copied().unwrap_or(' ');
                let digits = source[start..i].iter().all(char::is_ascii_digit);
                // `1-1024` is a range and `tcp-syn` a name; inside brackets digits are subtracted.
                let joined = match digits {
                    true => index == 0 && follows.is_ascii_digit(),
                    false => follows.is_ascii_alphabetic(),
                };
                if !part(source[i]) && !(source[i] == '-' && joined) {
                    break;
                }
                i += 1;
            }
            let word: String = source[start..i].iter().collect();
            let token = number(&word).map_or(Token::Word(word), Token::Number);
            out.push((token, (start, i)));
            continue;
        }
        let rest: String = source[i..source.len().min(i + 2)].iter().collect();
        let sign = SIGNS.iter().find(|s| rest.starts_with(**s)).copied();
        let sign = sign.or((c == ':').then_some(":")).or((c == '^').then_some("^"));
        let Some(sign) = sign else {
            return Err(problem(source, i, format!("{c} means nothing here")));
        };
        match sign {
            "[" => index += 1,
            "]" => index = index.saturating_sub(1),
            _ => {}
        }
        i += sign.len();
        out.push((Token::Sign(sign), (start, i)));
    }
    Ok(out)
}

const PROTOCOLS: [(&str, u32); 10] = [
    ("icmp", 1),
    ("igmp", 2),
    ("tcp", 6),
    ("udp", 17),
    ("esp", 50),
    ("ah", 51),
    ("icmp6", 58),
    ("pim", 103),
    ("sctp", 132),
    ("vrrp", 112),
];
const LINKS: [(&str, u32); 4] =
    [("ip", 0x0800), ("arp", 0x0806), ("rarp", 0x8035), ("ip6", 0x86dd)];

/// Words that stand for a number inside an expression.
const NUMBERS: [(&str, u32); 27] = [
    ("tcpflags", 13),
    ("tcp-fin", 0x01),
    ("tcp-syn", 0x02),
    ("tcp-rst", 0x04),
    ("tcp-push", 0x08),
    ("tcp-ack", 0x10),
    ("tcp-urg", 0x20),
    ("tcp-ece", 0x40),
    ("tcp-cwr", 0x80),
    ("icmptype", 0),
    ("icmpcode", 1),
    ("icmp-echoreply", 0),
    ("icmp-unreach", 3),
    ("icmp-sourcequench", 4),
    ("icmp-redirect", 5),
    ("icmp-echo", 8),
    ("icmp-timxceed", 11),
    ("icmp-paramprob", 12),
    ("icmp6type", 0),
    ("icmp6code", 1),
    ("icmp6-destinationunreach", 1),
    ("icmp6-packettoobig", 2),
    ("icmp6-timeexceeded", 3),
    ("icmp6-echo", 128),
    ("icmp6-echoreply", 129),
    ("icmp6-neighborsolicit", 135),
    ("icmp6-neighboradvert", 136),
];

/// Words of pcap-filter(7) this compiler does not have.
const LEFT_OUT: [&str; 16] = [
    "gateway",
    "broadcast",
    "multicast",
    "vlan",
    "mpls",
    "pppoed",
    "pppoes",
    "geneve",
    "vxlan",
    "inbound",
    "outbound",
    "ifname",
    "llc",
    "wlan",
    "link",
    "protochain",
];

const KEYWORDS: [&str; 15] = [
    "and",
    "or",
    "not",
    "src",
    "dst",
    "host",
    "net",
    "mask",
    "port",
    "portrange",
    "proto",
    "ether",
    "less",
    "greater",
    "len",
];

/// The words of the language: name, kind, and the number one stands for.
pub fn words() -> impl Iterator<Item = (&'static str, &'static str, Option<u32>)> {
    let plain = |kind: &'static str| move |name: &&'static str| (*name, kind, None);
    let named = |kind: &'static str| move |(name, n): &(&'static str, u32)| (*name, kind, Some(*n));
    let protocols = PROTOCOLS.iter().chain(&LINKS).map(named("protocol"));
    let numbers = NUMBERS.iter().map(named("number"));
    KEYWORDS
        .iter()
        .map(plain("keyword"))
        .chain(protocols)
        .chain(numbers)
        .chain(LEFT_OUT.iter().map(plain("left-out")))
}

fn look(table: &[(&'static str, u32)], word: &str) -> Option<u32> {
    table.iter().find(|(name, _)| *name == word).map(|(_, n)| *n)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Way {
    Src,
    Dst,
    Either,
    Both,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Host,
    Net,
    Port,
    Range,
    Proto,
}

/// What stands before a value, and what a value without words of its own takes over.
#[derive(Debug, Clone, Default)]
struct Words {
    proto: Option<String>,
    way: Option<Way>,
    kind: Option<Kind>,
}

struct Parser<'a> {
    source: &'a [char],
    tokens: Vec<(Token, Span)>,
    at: usize,
    link: Link,
    last: Option<Words>,
    /// Inside the parentheses of `port (80 or 443)`, where only values stand.
    listed: bool,
    deep: usize,
}

type Parsed<T> = Result<T, Problem>;

/// Parentheses and `not` may nest this deep; the reader calls itself once for each.
const DEEPEST: usize = 64;

pub fn parse(source: &str, link: Link) -> Parsed<Cond> {
    let source: Vec<char> = source.chars().collect();
    let tokens = tokens(&source)?;
    let mut p = Parser { source: &source, tokens, at: 0, link, last: None, listed: false, deep: 0 };
    if p.tokens.is_empty() {
        return Err(p.wrong("a filter has at least one word"));
    }
    let cond = p.any()?;
    if p.at < p.tokens.len() {
        return Err(p.wrong("this does not continue the filter; join parts with and, or"));
    }
    Ok(cond)
}

impl Parser<'_> {
    fn wrong(&self, message: impl Into<String>) -> Problem {
        let at = self.tokens.get(self.at).map_or(self.source.len(), |(_, (from, _))| *from);
        problem(self.source, at, message)
    }

    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.at).map(|(t, _)| t)
    }

    fn word(&self) -> Option<&str> {
        match self.peek() {
            Some(Token::Word(w)) => Some(w),
            _ => None,
        }
    }

    /// Steps over one of these words or signs.
    fn take(&mut self, any: &[&str]) -> bool {
        let found = match self.peek() {
            Some(Token::Word(w)) => any.contains(&w.as_str()),
            Some(Token::Sign(s)) => any.contains(s),
            _ => false,
        };
        self.at += usize::from(found);
        found
    }

    fn need(&mut self, sign: &str) -> Parsed<()> {
        if self.take(&[sign]) { Ok(()) } else { Err(self.wrong(format!("{sign} is missing"))) }
    }

    /// `and` and `or` bind alike and from the left, as in libpcap.
    fn any(&mut self) -> Parsed<Cond> {
        let mut left = self.one()?;
        loop {
            let and = self.take(&["and", "&&"]);
            if !and && !self.take(&["or", "||"]) {
                return Ok(left);
            }
            let right = self.one()?;
            left = match (and, left) {
                (true, Cond::All(mut all)) => {
                    all.push(right);
                    Cond::All(all)
                }
                (false, Cond::Any(mut any)) => {
                    any.push(right);
                    Cond::Any(any)
                }
                (true, left) => Cond::All(vec![left, right]),
                (false, left) => Cond::Any(vec![left, right]),
            };
        }
    }

    fn one(&mut self) -> Parsed<Cond> {
        self.deep += 1;
        if self.deep > DEEPEST {
            return Err(self.wrong(format!("nested deeper than {DEEPEST}")));
        }
        let from = self.at;
        let cond = if self.take(&["not", "!"]) {
            not(self.one()?)
        } else if let Some(found) = self.comparison()? {
            self.marked(from, found)
        } else if self.take(&["("]) {
            let inner = self.any()?;
            self.need(")")?;
            inner
        } else {
            let found = self.primitive()?;
            if matches!(self.tokens[self.at - 1].0, Token::Sign(")")) {
                found
            } else {
                self.marked(from, found)
            }
        };
        self.deep -= 1;
        Ok(cond)
    }

    fn marked(&self, from: usize, cond: Cond) -> Cond {
        let span = (self.tokens[from].1.0, self.tokens[self.at - 1].1.1);
        Cond::From(span, Box::new(cond))
    }

    /// A comparison of two numbers, if that is what stands here. A parenthesis may open either a
    /// number or a condition, so what does not turn into a comparison is read again.
    fn comparison(&mut self) -> Parsed<Option<Cond>> {
        if self.listed {
            return Ok(None);
        }
        let (start, deep) = (self.at, self.deep);
        let indexed = matches!(self.tokens.get(start + 1), Some((Token::Sign("["), _)));
        let sure = indexed || self.word() == Some("len");
        if !sure && !matches!(self.peek(), Some(Token::Number(_) | Token::Sign("(" | "-"))) {
            return Ok(None);
        }
        let mut guards = Vec::new();
        let left = match self.number(0, &mut guards) {
            Ok(left) => left,
            Err(problem) if sure => return Err(problem),
            Err(_) => {
                (self.at, self.deep) = (start, deep);
                return Ok(None);
            }
        };
        let signs = [
            ("=", Cmp::Eq, false),
            ("==", Cmp::Eq, false),
            ("!=", Cmp::Eq, true),
            (">", Cmp::Gt, false),
            (">=", Cmp::Ge, false),
            ("<", Cmp::Ge, true),
            ("<=", Cmp::Gt, true),
        ];
        let Some((_, cmp, negated)) = signs.into_iter().find(|s| self.take(&[s.0])) else {
            if sure {
                return Err(self.wrong("a number is compared: =, !=, <, <=, > or >="));
            }
            self.at = start;
            return Ok(None);
        };
        let right = self.number(0, &mut guards)?;
        let compared = Cond::Compare { cmp, left, right };
        guards.push(if negated { not(compared) } else { compared });
        Ok(Some(Cond::All(guards)))
    }

    /// An arithmetic expression; `guards` gathers what must hold for its loads to mean anything.
    fn number(&mut self, level: usize, guards: &mut Vec<Cond>) -> Parsed<Arith> {
        const LEVELS: [&[(&str, u16)]; 6] = [
            &[("|", 0x40)],
            &[("^", 0xa0)],
            &[("&", 0x50)],
            &[("<<", 0x60), (">>", 0x70)],
            &[("+", 0x00), ("-", 0x10)],
            &[("*", 0x20), ("/", 0x30), ("%", 0x90)],
        ];
        let Some(signs) = LEVELS.get(level) else { return self.operand(guards) };
        let mut left = self.number(level + 1, guards)?;
        while let Some((_, op)) = signs.iter().find(|(sign, _)| self.take(&[sign])) {
            let right = self.number(level + 1, guards)?;
            if matches!((op, &right), (0x30 | 0x90, Arith::Number(0))) {
                self.at -= 1;
                return Err(self.wrong("division by zero"));
            }
            left = Arith::Op(*op, Box::new(left), Box::new(right));
        }
        Ok(left)
    }

    fn operand(&mut self, guards: &mut Vec<Cond>) -> Parsed<Arith> {
        self.deep += 1;
        if self.deep > DEEPEST {
            return Err(self.wrong(format!("nested deeper than {DEEPEST}")));
        }
        let out = if self.take(&["-"]) {
            let value = self.operand(guards)?;
            Arith::Op(0x10, Box::new(Arith::Number(0)), Box::new(value))
        } else if self.take(&["("]) {
            let value = self.number(0, guards)?;
            self.need(")")?;
            value
        } else if let Some(Token::Number(n)) = self.peek() {
            let n = *n;
            self.at += 1;
            Arith::Number(n)
        } else if self.take(&["len"]) {
            Arith::Length
        } else {
            self.header(guards)?
        };
        self.deep -= 1;
        Ok(out)
    }

    /// `tcp[13]`, `ip[12:4]`, or a word that stands for a number.
    fn header(&mut self, guards: &mut Vec<Cond>) -> Parsed<Arith> {
        let Some(name) = self.word().map(str::to_owned) else {
            return Err(self.wrong("a number, len or a header such as tcp[13] belongs here"));
        };
        if let Some(n) = look(&NUMBERS, &name) {
            self.at += 1;
            return Ok(Arith::Number(n));
        }
        let l3 = self.link.l3();
        let past = Place::Past { header: l3, at: l3 };
        let (base, guard) = match (name.as_str(), look(&PROTOCOLS, &name)) {
            ("ether", _) if self.link == Link::Ethernet => (Place::At(0), None),
            ("ip" | "ip6" | "arp" | "rarp", _) => (Place::At(l3), Some(self.carries(&name))),
            ("icmp6", Some(n)) => (Place::At(l3 + 40), Some(self.inside6(n))),
            (_, Some(n)) => (past, Some(Cond::All(vec![self.inside4(n), self.whole()]))),
            _ => return Err(self.wrong(format!("{name} is no header with bytes to read here"))),
        };
        self.at += 1;
        self.need("[")?;
        let index = Box::new(self.number(0, guards)?);
        let size = if self.take(&[":"]) {
            let size = match self.peek() {
                Some(Token::Number(1)) => BYTE,
                Some(Token::Number(2)) => HALF,
                Some(Token::Number(4)) => WORD,
                _ => return Err(self.wrong("a header is read by 1, 2 or 4 bytes")),
            };
            self.at += 1;
            size
        } else {
            BYTE
        };
        self.need("]")?;
        guards.extend(guard.filter(|g| !guards.contains(g)));
        Ok(Arith::Load { base, index, size })
    }

    /// The packet is of this link protocol.
    fn carries(&self, name: &str) -> Cond {
        let first = |k| Cond::Test { place: Place::At(0), size: BYTE, mask: 0xf0, cmp: Cmp::Eq, k };
        match (self.link, name) {
            (Link::Ethernet, _) => test(12, HALF, look(&LINKS, name).unwrap_or_default()),
            (Link::Raw, "ip") => first(0x40),
            (Link::Raw, "ip6") => first(0x60),
            (Link::Raw, _) => Cond::Never,
        }
    }

    fn inside4(&self, proto: u32) -> Cond {
        Cond::All(vec![self.carries("ip"), test(self.link.l3() + 9, BYTE, proto)])
    }

    /// In IPv6 also behind a fragment header, the one extension libpcap looks behind.
    fn inside6(&self, proto: u32) -> Cond {
        let l3 = self.link.l3();
        let behind = Cond::All(vec![test(l3 + 6, BYTE, 44), test(l3 + 40, BYTE, proto)]);
        Cond::All(vec![self.carries("ip6"), Cond::Any(vec![test(l3 + 6, BYTE, proto), behind])])
    }

    /// Only a first fragment has the header of what it carries.
    fn whole(&self) -> Cond {
        let place = Place::At(self.link.l3() + 6);
        not(Cond::Test { place, size: HALF, mask: u32::MAX, cmp: Cmp::AnyBit, k: 0x1fff })
    }

    fn inside(&self, name: &str) -> Cond {
        let proto = look(&PROTOCOLS, name).unwrap_or_default();
        match name {
            "icmp" | "igmp" => self.inside4(proto),
            "icmp6" => self.inside6(proto),
            _ => Cond::Any(vec![self.inside6(proto), self.inside4(proto)]),
        }
    }

    /// Words, then a value, or a list of values in parentheses.
    fn primitive(&mut self) -> Parsed<Cond> {
        if let Some(word) = self.word().filter(|w| LEFT_OUT.contains(w)) {
            return Err(self.wrong(format!("{word} is not supported by this compiler")));
        }
        for (word, cmp, negated) in [("less", Cmp::Gt, true), ("greater", Cmp::Ge, false)] {
            if !self.listed && self.take(&[word]) {
                let k = self.value()?;
                let long = Cond::Test { place: Place::Length, size: WORD, mask: u32::MAX, cmp, k };
                return Ok(if negated { not(long) } else { long });
            }
        }
        let words = if self.listed { None } else { self.words() };
        let Some(words) = words.or_else(|| self.last.clone()) else {
            return Err(
                self.wrong("a filter starts with what it is about, such as host, net, port or tcp")
            );
        };
        if let (Some(name), None, None) = (&words.proto, words.way, words.kind) {
            if name == "ether" {
                return Err(self.wrong("ether wants host, src, dst or proto"));
            }
            let link = look(&LINKS, name).is_some();
            return Ok(if link { self.carries(name) } else { self.inside(name) });
        }
        self.last = Some(words.clone());
        if self.take(&["("]) {
            self.listed = true;
            let inner = self.any()?;
            self.listed = false;
            self.need(")")?;
            return Ok(inner);
        }
        self.valued(&words)
    }

    fn words(&mut self) -> Option<Words> {
        let (start, mut words) = (self.at, Words::default());
        let proto = self.word().map(str::to_owned);
        let known =
            |w: &str| w == "ether" || [&PROTOCOLS[..], &LINKS].iter().any(|t| look(t, w).is_some());
        if let Some(name) = proto.filter(|w| known(w)) {
            self.at += 1;
            words.proto = Some(name);
        }
        for (word, other, way) in [("src", "dst", Way::Src), ("dst", "src", Way::Dst)] {
            if words.way.is_none() && self.take(&[word]) {
                words.way = Some(way);
                let joined =
                    matches!(self.tokens.get(self.at + 1), Some((Token::Word(w), _)) if w == other);
                let joint = [("or", Way::Either), ("and", Way::Both)];
                if let Some((_, way)) = joint.iter().find(|(w, _)| joined && self.take(&[w])) {
                    self.at += 1;
                    words.way = Some(*way);
                }
            }
        }
        let kinds = [
            ("host", Kind::Host),
            ("net", Kind::Net),
            ("port", Kind::Port),
            ("portrange", Kind::Range),
            ("proto", Kind::Proto),
        ];
        words.kind = kinds.into_iter().find(|(w, _)| self.take(&[w])).map(|(_, k)| k);
        (self.at > start).then_some(words)
    }

    fn value(&mut self) -> Parsed<u32> {
        match self.peek() {
            Some(Token::Number(n)) => {
                let n = *n;
                self.at += 1;
                Ok(n)
            }
            _ => Err(self.wrong("a number belongs here")),
        }
    }

    fn valued(&mut self, words: &Words) -> Parsed<Cond> {
        let way = words.way.unwrap_or(Way::Either);
        let proto = words.proto.as_deref();
        match words.kind.unwrap_or(Kind::Host) {
            Kind::Port | Kind::Range => self.ports(words.kind == Some(Kind::Range), way, proto),
            Kind::Proto if words.way.is_some() => Err(self.wrong("proto has no direction")),
            Kind::Proto => self.protocol(proto),
            kind if proto == Some("ether") => self.station(kind, way),
            kind => self.addresses(kind, way, proto),
        }
    }

    /// The condition for the source, the destination, or both.
    fn toward(way: Way, at: impl Fn(bool) -> Cond) -> Cond {
        match way {
            Way::Src => at(true),
            Way::Dst => at(false),
            Way::Either => Cond::Any(vec![at(true), at(false)]),
            Way::Both => Cond::All(vec![at(true), at(false)]),
        }
    }

    fn ports(&mut self, range: bool, way: Way, proto: Option<&str>) -> Parsed<Cond> {
        let all = [132, 6, 17];
        let protos: Vec<u32> = match proto {
            None => all.to_vec(),
            Some(name) => look(&PROTOCOLS, name).filter(|n| all.contains(n)).into_iter().collect(),
        };
        if protos.is_empty() {
            return Err(self.wrong(format!("{} has no ports", proto.unwrap_or_default())));
        }
        let wrong = if range {
            "a range of ports such as 1-1024 belongs here"
        } else {
            "a port belongs here, as a number"
        };
        let text = match self.peek() {
            Some(Token::Number(n)) => format!("{n}-{n}"),
            Some(Token::Word(w)) if range => w.clone(),
            _ => return Err(self.wrong(wrong)),
        };
        let ends = text
            .split_once('-')
            .and_then(|(a, b)| Some((a.parse::<u16>().ok()?, b.parse::<u16>().ok()?)));
        let Some((low, high)) = ends.filter(|(a, b)| a <= b) else { return Err(self.wrong(wrong)) };
        self.at += 1;
        let (low, high, l3) = (u32::from(low), u32::from(high), self.link.l3());
        let within = |place: Place| {
            let test = |cmp, k| Cond::Test { place, size: HALF, mask: u32::MAX, cmp, k };
            if low == high {
                test(Cmp::Eq, low)
            } else {
                Cond::All(vec![test(Cmp::Ge, low), not(test(Cmp::Gt, high))])
            }
        };
        let side = |from: bool| if from { 0 } else { 2 };
        let any = |at: u32| Cond::Any(protos.iter().map(|p| test(at, BYTE, *p)).collect());
        let six = Self::toward(way, |from| within(Place::At(l3 + 40 + side(from))));
        let four =
            Self::toward(way, |from| within(Place::Past { header: l3, at: l3 + side(from) }));
        Ok(Cond::Any(vec![
            Cond::All(vec![self.carries("ip6"), any(l3 + 6), six]),
            Cond::All(vec![self.carries("ip"), any(l3 + 9), self.whole(), four]),
        ]))
    }

    /// `ip proto 47`, `ip proto \tcp`, `ether proto 0x0806`.
    fn protocol(&mut self, of: Option<&str>) -> Parsed<Cond> {
        let names = if of == Some("ether") { &LINKS[..] } else { &PROTOCOLS };
        let word = self.word().unwrap_or_default();
        if look(names, word).is_some() {
            return Err(self.wrong(format!("a name is written \\{word} here")));
        }
        let named = word.strip_prefix('\\').and_then(|w| look(names, w));
        let n = match named {
            Some(n) => {
                self.at += 1;
                n
            }
            None => self.value()?,
        };
        let most = if of == Some("ether") { 0x600..=0xffff } else { 0..=0xff };
        if !most.contains(&n) {
            self.at -= 1;
            return Err(self.wrong(format!("{n} is no protocol number here")));
        }
        Ok(match of {
            Some("ether") if self.link == Link::Ethernet => test(12, HALF, n),
            Some("ether") => {
                LINKS.iter().find(|(_, k)| *k == n).map_or(Cond::Never, |(w, _)| self.carries(w))
            }
            Some("ip") => self.inside4(n),
            Some("ip6") => self.inside6(n),
            None => Cond::Any(vec![self.inside6(n), self.inside4(n)]),
            Some(other) => return Err(self.wrong(format!("{other} has no field for a protocol"))),
        })
    }

    /// `ether host 00:11:22:33:44:55`.
    fn station(&mut self, kind: Kind, way: Way) -> Parsed<Cond> {
        if self.link == Link::Raw || kind != Kind::Host {
            return Err(self.wrong("only an Ethernet link has addresses for ether, and only hosts"));
        }
        let bytes = self.word().map(|w| {
            w.split(':').map(|b| u8::from_str_radix(b, 16).ok()).collect::<Option<Vec<_>>>()
        });
        let Some(Some(mac)) = bytes.filter(|b| b.as_ref().is_some_and(|b| b.len() == 6)) else {
            return Err(self.wrong("an address such as 00:11:22:33:44:55 belongs here"));
        };
        self.at += 1;
        let word = u32::from_be_bytes([mac[2], mac[3], mac[4], mac[5]]);
        let half = u32::from(u16::from_be_bytes([mac[0], mac[1]]));
        Ok(Self::toward(way, |from| {
            let at = if from { 6 } else { 0 };
            Cond::All(vec![test(at + 2, WORD, word), test(at, HALF, half)])
        }))
    }

    fn addresses(&mut self, kind: Kind, way: Way, proto: Option<&str>) -> Parsed<Cond> {
        if let Some(name) = proto.filter(|p| look(&LINKS, p).is_none()) {
            return Err(self.wrong(format!("{name} has no addresses; write {name} and host ...")));
        }
        let start = self.at;
        let text = match self.peek() {
            Some(Token::Word(w)) => w.clone(),
            Some(Token::Number(n)) if kind == Kind::Net && *n < 256 => n.to_string(),
            _ => return Err(self.wrong("an address belongs here")),
        };
        self.at += 1;
        let six = text.parse::<Ipv6Addr>().ok();
        let parts = text.split('.').count();
        // `net 10.1` is 10.1.0.0/16, as in libpcap.
        let padded = format!("{text}{}", ".0".repeat(4usize.saturating_sub(parts)));
        let four = if kind == Kind::Net { padded } else { text.clone() }.parse::<Ipv4Addr>().ok();
        let whole = if six.is_some() { 128 } else { 32 };
        let mut bits = if kind == Kind::Net && six.is_none() { 8 * parts as u32 } else { whole };
        if kind == Kind::Net && self.take(&["/"]) {
            bits = self.value()?;
        } else if kind == Kind::Net && six.is_none() && self.take(&["mask"]) {
            let mask = self.word().and_then(|w| w.parse::<Ipv4Addr>().ok()).map(u32::from);
            let mask = mask.filter(|m| m.leading_ones() + m.trailing_zeros() >= 32);
            bits = mask
                .ok_or_else(|| self.wrong("a mask such as 255.255.0.0 belongs here"))?
                .leading_ones();
            self.at += 1;
        }
        let refuse = |p: &mut Self, message: &str| {
            p.at = start;
            Err(p.wrong(message))
        };
        if bits > whole {
            return refuse(self, &format!("a prefix has at most {whole} bits"));
        }
        let l3 = self.link.l3();
        let words: Vec<u32> = match (six, four) {
            (Some(ip), _) => ip
                .octets()
                .chunks(4)
                .map(|c| u32::from_be_bytes([c[0], c[1], c[2], c[3]]))
                .collect(),
            (None, Some(ip)) => vec![ip.into()],
            (None, None) => {
                return refuse(self, &format!("{text} is no address; names are not looked up"));
            }
        };
        let masks = (0..words.len() as u32)
            .map(|i| u32::MAX.checked_shl(32 - bits.saturating_sub(32 * i).min(32)).unwrap_or(0));
        let pairs: Vec<(u32, u32)> = words.into_iter().zip(masks).collect();
        if pairs.iter().any(|(word, mask)| word & !mask != 0) {
            return refuse(self, "the address has bits beyond its prefix");
        }
        let at = |place: u32| {
            let each = pairs.iter().enumerate().filter(|(_, (_, mask))| *mask != 0);
            let each = each.map(|(i, (k, mask))| Cond::Test {
                place: Place::At(place + 4 * i as u32),
                size: WORD,
                mask: *mask,
                cmp: Cmp::Eq,
                k: *k,
            });
            Cond::All(each.collect())
        };
        let on = |name: &str, src: u32, dst: u32| {
            Cond::All(vec![
                self.carries(name),
                Self::toward(way, |from| at(l3 + if from { src } else { dst })),
            ])
        };
        let held = |name: &str| proto.is_none_or(|p| p == name);
        let mut any = Vec::new();
        if six.is_some() {
            any.extend(held("ip6").then(|| on("ip6", 8, 24)));
        } else {
            any.extend(held("ip").then(|| on("ip", 12, 16)));
            any.extend(["arp", "rarp"].into_iter().filter(|n| held(n)).map(|n| on(n, 14, 24)));
        }
        if any.is_empty() {
            return refuse(self, "the address is not of that protocol");
        }
        Ok(Cond::Any(any))
    }
}
