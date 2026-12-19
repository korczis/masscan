//! HTTP/1.0 and 1.1 messages (RFC 9112) out of the two directions of a connection, fed in whatever
//! pieces they come. Heads are read by `httparse`. HTTP/2, HTTP/3 and what follows an upgrade are
//! not read, and neither is anything inside TLS.

use crate::stream::Piece;
use httparse::Status;
use serde_json::{Map, Value, json};
use std::collections::VecDeque;

/// Longest head and longest line of a chunk that is waited for.
pub const HEAD: usize = 16 * 1024;
const HEADERS: usize = 64;
/// Requests whose answers have not come yet. A client with more is followed without them.
const PENDING: usize = 64;
/// Longest value of a header that is handed on.
const VALUE: usize = 256;

/// A message, and whether all of it was seen.
#[derive(Debug, Clone, PartialEq)]
pub struct Message {
    pub body: Value,
    pub complete: bool,
}

#[derive(Debug, Default, PartialEq, Eq, Clone, Copy)]
enum State {
    #[default]
    Head,
    /// So many bytes of the body are still to come.
    Body(u64),
    ChunkSize,
    Chunk(u64),
    /// The line end after a chunk.
    ChunkEnd,
    Trailer,
    /// The body ends with the connection.
    UntilClose,
    /// Not HTTP, or no longer: nothing is said about this direction any more.
    Off,
}

#[derive(Debug, Default)]
pub struct Reader {
    state: State,
    /// Part of a head or line whose end has not come.
    buffer: Vec<u8>,
    message: Option<(Value, u64)>,
    missing: u64,
    /// Messages read so far.
    seen: u64,
}

/// What requests are still without an answer: whether the answer has no body.
#[derive(Debug, Default)]
pub struct Exchange {
    heads: VecDeque<bool>,
    pub sides: [Reader; 2],
}

/// Text from the network for a handler: bounded, and without anything a terminal would obey.
fn text(raw: &[u8]) -> String {
    let shown = String::from_utf8_lossy(&raw[..raw.len().min(VALUE)]);
    shown.chars().map(|c| if c.is_control() { '\u{fffd}' } else { c }).collect()
}

fn headers(list: &[httparse::Header<'_>]) -> Map<String, Value> {
    let mut out = Map::new();
    for h in list {
        let (name, value) = (h.name.to_ascii_lowercase(), text(h.value));
        match out.get_mut(&name) {
            Some(Value::String(old)) if old.len() < VALUE => *old = format!("{old}, {value}"),
            Some(_) => {}
            None => {
                out.insert(name, value.into());
            }
        }
    }
    out
}

/// How a body is delimited (RFC 9112, 6.3). `None`: the head contradicts itself.
fn framing(headers: &Map<String, Value>, request: bool, bare: bool) -> Option<State> {
    let field = |name: &str| headers.get(name).and_then(Value::as_str);
    if bare {
        return Some(State::Body(0));
    }
    match (field("transfer-encoding"), field("content-length")) {
        (Some(coding), None) if coding.trim().eq_ignore_ascii_case("chunked") => {
            Some(State::ChunkSize)
        }
        (Some(_), None) if !request => Some(State::UntilClose),
        // Two ways to count a body are how requests are smuggled. It is not guessed which one holds.
        (Some(_), _) => None,
        (None, Some(length)) => {
            let mut all = length.split(',').map(|n| n.trim().parse::<u64>().ok());
            let first = all.next().flatten()?;
            all.all(|n| n == Some(first)).then_some(State::Body(first))
        }
        (None, None) => Some(if request { State::Body(0) } else { State::UntilClose }),
    }
}

impl Exchange {
    /// Takes the next piece of one direction and hands out each message that ends in it.
    pub fn push(&mut self, side: usize, piece: &Piece<'_>, out: &mut dyn FnMut(Message)) {
        let reader = &mut self.sides[side];
        match piece {
            Piece::Data(data) => {
                let mut rest = *data;
                while !rest.is_empty() && reader.state != State::Off {
                    rest = reader.step(rest, &mut self.heads, out);
                }
            }
            Piece::Gap(size) => reader.gap(*size, out),
            Piece::End => reader.end(out),
        }
    }

    /// The connection is over without a word.
    pub fn close(&mut self, out: &mut dyn FnMut(Message)) {
        self.sides.iter_mut().for_each(|reader| reader.end(out));
    }

    /// Bytes kept of unfinished heads.
    pub fn held(&self) -> usize {
        self.sides.iter().map(|s| s.buffer.len()).sum()
    }
}

impl Reader {
    /// Uses up some of `data` and returns the rest.
    fn step<'a>(
        &mut self,
        data: &'a [u8],
        heads: &mut VecDeque<bool>,
        out: &mut dyn FnMut(Message),
    ) -> &'a [u8] {
        match self.state {
            State::Head => self.head(data, heads, out),
            State::Body(left) | State::Chunk(left) => {
                let take = left.min(data.len() as u64);
                self.count(take);
                let left = left - take;
                let chunk = matches!(self.state, State::Chunk(_));
                self.state = match (chunk, left) {
                    (true, 0) => State::ChunkEnd,
                    (true, left) => State::Chunk(left),
                    (false, left) => State::Body(left),
                };
                if self.state == State::Body(0) {
                    self.done(true, out);
                }
                &data[take as usize..]
            }
            State::UntilClose => {
                self.count(data.len() as u64);
                &[]
            }
            _ => self.line(data, out),
        }
    }

    fn count(&mut self, bytes: u64) {
        self.message.iter_mut().for_each(|(_, size)| *size += bytes);
    }

    /// A line of the chunked coding: a size, the end of a chunk, or a trailer.
    fn line<'a>(&mut self, data: &'a [u8], out: &mut dyn FnMut(Message)) -> &'a [u8] {
        let Some(end) = data.iter().position(|b| *b == b'\n') else {
            self.keep(data, out);
            return &[];
        };
        self.buffer.extend_from_slice(&data[..end]);
        let line = std::mem::take(&mut self.buffer);
        let line = line.strip_suffix(b"\r").unwrap_or(&line);
        let next = match self.state {
            State::ChunkSize => {
                let size = line.split(|b| *b == b';').next().unwrap_or_default();
                let size = std::str::from_utf8(size).ok().map(str::trim);
                let size = size.filter(|s| s.bytes().all(|b| b.is_ascii_hexdigit()));
                match size.and_then(|s| u64::from_str_radix(s, 16).ok()) {
                    Some(0) => Some(State::Trailer),
                    size => size.map(State::Chunk),
                }
            }
            State::ChunkEnd => line.is_empty().then_some(State::ChunkSize),
            _ => Some(State::Trailer),
        };
        let last = self.state == State::Trailer && line.is_empty();
        match next {
            _ if last => self.done(true, out),
            Some(state) => self.state = state,
            None => self.broken(out),
        }
        &data[end + 1..]
    }

    /// Keeps a part until the rest comes, within reason.
    fn keep(&mut self, data: &[u8], out: &mut dyn FnMut(Message)) {
        if self.buffer.len() + data.len() > HEAD {
            return self.broken(out);
        }
        self.buffer.extend_from_slice(data);
    }

    fn head<'a>(
        &mut self,
        data: &'a [u8],
        heads: &mut VecDeque<bool>,
        out: &mut dyn FnMut(Message),
    ) -> &'a [u8] {
        let before = self.buffer.len();
        // Only so much is looked at that a head can have.
        let look = &data[..data.len().min(HEAD + 1 - before)];
        self.buffer.extend_from_slice(look);
        let buffer = std::mem::take(&mut self.buffer);
        let mut space = [httparse::EMPTY_HEADER; HEADERS];
        let answers =
            buffer.starts_with(b"HTTP/") || (buffer.len() < 5 && b"HTTP/".starts_with(&buffer));
        let read = if answers {
            let mut r = httparse::Response::new(&mut space);
            let status = r.parse(&buffer);
            status.map(|s| (s, Head::answer(&r, heads)))
        } else {
            let mut r = httparse::Request::new(&mut space);
            let status = r.parse(&buffer);
            status.map(|s| (s, Head::request(&r)))
        };
        match read {
            Ok((Status::Partial, _)) if buffer.len() <= HEAD => {
                self.buffer = buffer;
                &data[look.len()..]
            }
            Ok((Status::Complete(size), Some(head))) => {
                match head.pending {
                    Pending::Add(bare) if heads.len() < PENDING => heads.push_back(bare),
                    Pending::Take => drop(heads.pop_front()),
                    _ => {}
                }
                self.message = Some((head.body, 0));
                self.state = head.state;
                if self.state == State::Body(0) {
                    self.done(true, out);
                }
                &data[size - before..]
            }
            _ => {
                self.broken(out);
                &[]
            }
        }
    }

    /// Hands out the message under way. The next thing is a head.
    fn done(&mut self, complete: bool, out: &mut dyn FnMut(Message)) {
        self.state = State::Head;
        if let Some((mut body, size)) = self.message.take() {
            body["body-length"] = json!(size);
            let missing = std::mem::take(&mut self.missing);
            if missing > 0 {
                body["missing"] = json!(missing);
            }
            self.seen += 1;
            out(Message { body, complete: complete && missing == 0 });
        }
    }

    fn broken(&mut self, out: &mut dyn FnMut(Message)) {
        self.done(false, out);
        self.buffer = Vec::new();
        self.state = State::Off;
    }

    /// Bytes that were never seen. Within a body of known length it is known what follows them;
    /// anywhere else it is not, and nothing more is said.
    fn gap(&mut self, size: u64, out: &mut dyn FnMut(Message)) {
        match self.state {
            State::Off => {}
            State::Body(left) | State::Chunk(left) if size <= left => {
                self.missing += size;
                self.state = match self.state {
                    State::Body(_) => State::Body(left - size),
                    _ if left == size => State::ChunkEnd,
                    _ => State::Chunk(left - size),
                };
                if self.state == State::Body(0) {
                    self.done(false, out);
                }
            }
            State::UntilClose => self.missing += size,
            _ => {
                self.missing += size;
                self.broken(out);
            }
        }
    }

    fn end(&mut self, out: &mut dyn FnMut(Message)) {
        let whole = self.state == State::UntilClose;
        self.done(whole, out);
        self.buffer = Vec::new();
        self.state = State::Off;
    }
}

enum Pending {
    /// A request; whether its answer has no body whatever it says.
    Add(bool),
    /// The answer to the oldest one.
    Take,
    Neither,
}

struct Head {
    body: Value,
    state: State,
    pending: Pending,
}

impl Head {
    fn request(r: &httparse::Request<'_, '_>) -> Option<Self> {
        let (method, target, version) = (r.method?, r.path?, r.version?);
        let headers = headers(r.headers);
        let state = framing(&headers, true, false)?;
        let body = json!({
            "request": true, "method": method, "target": text(target.as_bytes()),
            "version": format!("1.{version}"), "host": headers.get("host"), "headers": headers,
        });
        Some(Self { body, state, pending: Pending::Add(method == "HEAD") })
    }

    fn answer(r: &httparse::Response<'_, '_>, heads: &VecDeque<bool>) -> Option<Self> {
        let (status, version) = (r.code?, r.version?);
        let headers = headers(r.headers);
        let interim = (100..200).contains(&status);
        let bare = interim || matches!(status, 204 | 304) || heads.front() == Some(&true);
        let state = if status == 101 { State::Off } else { framing(&headers, false, bare)? };
        let body = json!({
            "request": false, "status": status, "reason": text(r.reason.unwrap_or("").as_bytes()),
            "version": format!("1.{version}"), "headers": headers,
        });
        let pending = if interim { Pending::Neither } else { Pending::Take };
        Some(Self { body, state, pending })
    }
}
