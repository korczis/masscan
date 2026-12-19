//! The program: what it is asked, what it opens, and the loop that copies packets out of libpcap
//! and writes them. It reaches libpcap, signals and the clock only through what it is given, so
//! tests drive all of it with fakes.

use crate::filter;
use crate::frames::{
    Backend, Counters, Header, Latency, Link, Loss, Pair, Reason, SCHEMA, SNAPLEN_MOST, UNKNOWN,
    Unsupported, Writer,
};
use crate::pcap::{self, Direction, Handle, Next, Pcap, Setting};
use serde_json::json;
use std::ffi::{CString, OsString};
use std::io::{self, ErrorKind, Write};
use std::time::Duration;

/// Most instructions of a filter program, as many as a kernel loads.
pub const LONGEST: u32 = 4096;
/// How long the kernel may hold packets back when nothing else is asked, in milliseconds.
pub const LATENCY: u32 = 100;
/// How often the loop wakes up without packets in immediate mode, in milliseconds.
pub const WAKE: u32 = 100;
/// Packets read before what was gathered is written.
const BATCH: usize = 512;

pub const USAGE: &str = "\
usage: masscan-capture --list
       masscan-capture (--interface NAME | --read FILE) [--filter EXPR] [--snaplen N]
         [--buffer BYTES] [--promiscuous] [--direction in|out|both] [--latency MS | --immediate]
         [--seconds N] [--precision micro|nano]
It opens one interface, or a recorded file, for reading and writes what it reads to standard
output: a line of JSON, then records (schema masscan.capture/v1). It sends nothing. A filter is
written with numbers and keywords only: no name is looked up.
";

/// What ends the program early: its exit code, a code word, and what to say.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Fail {
    pub exit: i32,
    pub code: &'static str,
    pub message: String,
}

fn fail(exit: i32, code: &'static str, message: impl Into<String>) -> Fail {
    Fail { exit, code, message: message.into() }
}

fn usage(message: impl Into<String>) -> Fail {
    fail(2, "usage", message)
}

fn refused(message: impl Into<String>) -> Fail {
    fail(5, "filter", message)
}

/// What the program reads.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Source {
    Interface(String),
    File(String),
}

/// A capture as it was asked for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Options {
    pub source: Source,
    pub filter: String,
    pub snaplen: u32,
    pub buffer: Option<u32>,
    pub promiscuous: bool,
    pub direction: Direction,
    pub latency: Option<u32>,
    pub immediate: bool,
    pub seconds: Option<u64>,
    pub nano: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Command {
    Help,
    List,
    Capture(Options),
}

fn number(flag: &str, text: &str, most: u64) -> Result<u64, Fail> {
    let n = text.parse::<u64>().ok().filter(|n| (1..=most).contains(n));
    n.ok_or_else(|| usage(format!("{flag} takes a number from 1 to {most}, not {text:?}")))
}

/// Reads the arguments, the program's name left out.
pub fn parse(args: &[OsString]) -> Result<Command, Fail> {
    let mut args = args.iter().map(|a| a.to_str().ok_or_else(|| usage("an argument is no text")));
    let (mut list, mut help, mut sources) = (false, false, Vec::new());
    let mut o = Options {
        source: Source::File(String::new()),
        filter: String::new(),
        snaplen: SNAPLEN_MOST,
        buffer: None,
        promiscuous: false,
        direction: Direction::Both,
        latency: None,
        immediate: false,
        seconds: None,
        nano: false,
    };
    while let Some(flag) = args.next() {
        let flag = flag?;
        let mut value =
            || args.next().unwrap_or_else(|| Err(usage(format!("{flag} takes a value"))));
        match flag {
            "--help" | "-h" => help = true,
            "--list" => list = true,
            "--interface" => sources.push(Source::Interface(value()?.into())),
            "--read" => sources.push(Source::File(value()?.into())),
            "--filter" => o.filter = value()?.into(),
            "--snaplen" => o.snaplen = number(flag, value()?, SNAPLEN_MOST.into())? as u32,
            "--buffer" => o.buffer = Some(number(flag, value()?, i32::MAX as u64)? as u32),
            "--promiscuous" => o.promiscuous = true,
            "--direction" => {
                o.direction = match value()? {
                    "in" => Direction::In,
                    "out" => Direction::Out,
                    "both" => Direction::Both,
                    other => {
                        return Err(usage(format!(
                            "--direction is in, out or both, not {other:?}"
                        )));
                    }
                }
            }
            "--latency" => o.latency = Some(number(flag, value()?, 1000)? as u32),
            "--immediate" => o.immediate = true,
            "--seconds" => o.seconds = Some(number(flag, value()?, u32::MAX.into())?),
            "--precision" => {
                o.nano = match value()? {
                    "micro" => false,
                    "nano" => true,
                    other => {
                        return Err(usage(format!("--precision is micro or nano, not {other:?}")));
                    }
                }
            }
            other => return Err(usage(format!("{other:?} is not an option\n{USAGE}"))),
        }
    }
    if help {
        return Ok(Command::Help);
    }
    if o.latency.is_some() && o.immediate {
        return Err(usage("--latency and --immediate exclude each other"));
    }
    match (list, sources.len()) {
        (true, 0) => Ok(Command::List),
        (false, 1) => Ok(Command::Capture(Options { source: sources.remove(0), ..o })),
        _ => Err(usage(format!("give --list, or one --interface or --read\n{USAGE}"))),
    }
}

/// What the program reaches beyond libpcap.
pub struct Env<'a> {
    /// `std::env::consts::OS`.
    pub os: &'a str,
    /// Whether a signal asked it to stop.
    pub stopped: &'a dyn Fn() -> bool,
    /// Time since it started.
    pub elapsed: &'a dyn Fn() -> Duration,
}

/// The loader of libpcap.
pub type Load<'a> = &'a dyn Fn() -> Result<Box<dyn Pcap>, String>;

/// Runs the program and answers its exit code. Errors are one line of JSON on `err`.
pub fn main(
    args: &[OsString],
    load: Load,
    out: &mut dyn Write,
    err: &mut dyn Write,
    env: &Env,
) -> i32 {
    match parse(args).and_then(|command| command_run(command, load, out, env)) {
        Ok(()) => 0,
        Err(Fail { exit, code, message }) => {
            let _ = writeln!(err, "{}", json!({"error": {"code": code, "message": message}}));
            exit
        }
    }
}

fn command_run(command: Command, load: Load, out: &mut dyn Write, env: &Env) -> Result<(), Fail> {
    match command {
        Command::Help => written(out.write_all(USAGE.as_bytes()).and_then(|()| out.flush())),
        Command::List => {
            let pcap = load().map_err(|e| fail(6, "libpcap", e))?;
            let list: Vec<_> = devices(&*pcap)?
                .into_iter()
                .map(|d| {
                    let (up, loopback) = (d.flags & pcap::IF_UP != 0, d.flags & pcap::IF_LOOPBACK != 0);
                    json!({"name": d.name, "description": d.description, "up": up, "loopback": loopback})
                })
                .collect();
            written(writeln!(out, "{}", json!(list)).and_then(|()| out.flush()))
        }
        Command::Capture(o) => {
            let pcap = load().map_err(|e| fail(6, "libpcap", e))?;
            capture(&*pcap, &o, out, env)
        }
    }
}

/// A closed standard output is how a reader says it has had enough, so it ends the program well.
fn written(result: io::Result<()>) -> Result<(), Fail> {
    match result {
        Err(e) if e.kind() != ErrorKind::BrokenPipe => Err(fail(1, "output", e.to_string())),
        _ => Ok(()),
    }
}

fn devices(pcap: &dyn Pcap) -> Result<Vec<pcap::Device>, Fail> {
    match pcap.devices() {
        (0, _, list) => Ok(list),
        (_, error, _) => Err(fail(1, "list", format!("the interfaces can not be listed: {error}"))),
    }
}

/// What a user must be given to read packets here; never root.
pub fn advice(os: &str) -> &'static str {
    match os {
        "macos" => {
            "reading needs the right to open /dev/bpf*: install the ChmodBPF launch daemon that \
             Wireshark ships, or let an administrator add the user to the group access_bpf; do \
             not run it as root"
        }
        "linux" => {
            "reading needs the capability cap_net_raw, and cap_net_admin for --promiscuous: let \
             an administrator run setcap cap_net_raw,cap_net_admin+ep on masscan-capture, or \
             give its systemd unit AmbientCapabilities=CAP_NET_RAW CAP_NET_ADMIN; do not run it \
             as root"
        }
        _ => "reading needs the right to capture on this system; do not run it as root",
    }
}

/// What libpcap tells of the backend on `os`, and what it does not.
pub fn backend(os: &str, file: bool, libpcap: &str) -> Backend {
    let bsd = matches!(os, "macos" | "freebsd" | "openbsd" | "netbsd" | "dragonfly");
    let (kind, interface, notes) = match (file, os) {
        (true, _) => ("savefile", false, vec!["a recorded file has no loss counters".into()]),
        (false, "linux") => {
            let ring = match libpcap.contains("TPACKET_V3") {
                true => "libpcap was built with TPACKET_V3; which ring version this capture uses",
                false => "which ring version this capture uses",
            };
            ("packet socket", true, vec![format!("{ring} is not reported by libpcap")])
        }
        (false, _) if bsd => ("bpf", false, vec!["BPF counts no drops of the interface".into()]),
        (false, _) => ("unknown", false, vec!["libpcap reports nothing of this system".into()]),
    };
    let live = !file && (bsd || os == "linux");
    let counters = Counters { received: live, kernel: live, interface };
    Backend { system: os.into(), kind: kind.into(), counters, notes }
}

/// Opens what `o` names, as asked, or says why it can not.
fn open<'p>(
    pcap: &'p dyn Pcap,
    o: &Options,
    os: &str,
) -> Result<(Box<dyn Handle + 'p>, Header), Fail> {
    let mut unsupported = Vec::new();
    let (mut handle, interface, file) = match &o.source {
        Source::Interface(name) => (live(pcap, name, o, os, &mut unsupported)?, Some(name), None),
        Source::File(path) => (offline(pcap, path, o, &mut unsupported)?, None, Some(path)),
    };
    if o.direction != Direction::Both && handle.direction(o.direction.code()) != 0 {
        let message =
            format!("only {} packets can not be read: {}", o.direction.name(), handle.error());
        return Err(fail(1, "direction", message));
    }
    let instructions = install(&mut *handle, &o.filter)?;
    let number = handle.link();
    let name = (number >= 0).then(|| pcap.link_name(number)).flatten();
    let name =
        name.ok_or_else(|| fail(1, "link", format!("libpcap names no link type {number}")))?;
    let snapshot = u32::try_from(handle.snapshot()).ok().filter(|n| *n > 0);
    let effective = snapshot.map_or(o.snaplen, |n| n.min(o.snaplen));
    let precision = |nano: bool| String::from(if nano { "nano" } else { "micro" });
    let promiscuous =
        o.promiscuous && !unsupported.iter().any(|u: &Unsupported| u.setting == "promiscuous");
    let libpcap = pcap.version();
    let header = Header {
        schema: SCHEMA.into(),
        interface: interface.cloned(),
        file: file.cloned(),
        link: Link { number, name },
        snaplen: Pair { requested: o.snaplen, effective },
        buffer: o.buffer,
        promiscuous: Pair { requested: o.promiscuous, effective: promiscuous },
        direction: o.direction.name().into(),
        latency: Latency { immediate: o.immediate, ms: timeout(o) },
        precision: Pair {
            requested: precision(o.nano),
            effective: precision(handle.precision() == pcap::NANO),
        },
        filter: o.filter.clone(),
        instructions,
        backend: backend(os, file.is_some(), &libpcap),
        libpcap,
        unsupported,
    };
    Ok((handle, header))
}

fn timeout(o: &Options) -> u32 {
    if o.immediate { WAKE } else { o.latency.unwrap_or(LATENCY) }
}

fn note(setting: &str, reason: impl Into<String>) -> Unsupported {
    Unsupported { setting: setting.into(), reason: reason.into() }
}

/// Opens the interface `name`, and only it: one that `pcap_findalldevs` does not list is not
/// tried.
fn live<'p>(
    pcap: &'p dyn Pcap,
    name: &str,
    o: &Options,
    os: &str,
    unsupported: &mut Vec<Unsupported>,
) -> Result<Box<dyn Handle + 'p>, Fail> {
    let missing =
        || fail(4, "no-such-interface", format!("there is no interface {name}; --list names them"));
    if !devices(pcap)?.iter().any(|d| d.name == name) {
        return Err(missing());
    }
    let mut handle =
        pcap.create(&CString::new(name).unwrap_or_default()).map_err(|e| fail(1, "open", e))?;
    let mut settings = vec![
        ("snaplen", Setting::Snaplen(o.snaplen as i32)),
        ("promiscuous", Setting::Promiscuous(o.promiscuous)),
        ("latency", Setting::Timeout(timeout(o) as i32)),
    ];
    settings.extend(o.buffer.map(|bytes| ("buffer", Setting::Buffer(bytes as i32))));
    for (what, setting) in settings {
        if handle.set(setting) != 0 {
            return Err(fail(1, "open", format!("libpcap refuses the {what}: {}", handle.error())));
        }
    }
    if o.immediate && handle.set(Setting::Immediate(true)) != 0 {
        unsupported.push(note("immediate", "libpcap can not hand packets out at once"));
    }
    if o.nano && handle.set(Setting::Precision(pcap::NANO)) != 0 {
        unsupported.push(note("precision", "this interface has no nanosecond timestamps"));
    }
    match handle.activate() {
        0 => {}
        pcap::PERM_DENIED | pcap::PROMISC_PERM_DENIED => {
            return Err(fail(3, "permission", format!("{}: {}", handle.error(), advice(os))));
        }
        pcap::NO_SUCH_DEVICE => return Err(missing()),
        pcap::WARNING_PROMISC_NOTSUP => unsupported.push(note("promiscuous", handle.error())),
        code if code > 0 => unsupported.push(note("open", handle.error())),
        _ => return Err(fail(1, "open", format!("{name} can not be opened: {}", handle.error()))),
    }
    Ok(handle)
}

fn offline<'p>(
    pcap: &'p dyn Pcap,
    path: &str,
    o: &Options,
    unsupported: &mut Vec<Unsupported>,
) -> Result<Box<dyn Handle + 'p>, Fail> {
    let c = CString::new(path).map_err(|_| usage("a file name has no NUL byte"))?;
    let precision = if o.nano { pcap::NANO } else { pcap::MICRO };
    let handle = pcap.offline(&c, precision).map_err(|e| fail(1, "read", e))?;
    let asked = [
        ("promiscuous", o.promiscuous),
        ("buffer", o.buffer.is_some()),
        ("latency", o.latency.is_some() || o.immediate),
    ];
    for (setting, _) in asked.iter().filter(|(_, asked)| *asked) {
        unsupported.push(note(setting, "a recorded file has no such setting"));
    }
    Ok(handle)
}

/// Compiles the filter for the handle's link type and installs it; answers its length.
fn install(handle: &mut dyn Handle, expr: &str) -> Result<u32, Fail> {
    if expr.is_empty() {
        return Ok(0);
    }
    filter::check(expr).map_err(refused)?;
    let (code, length) = handle.compile(&CString::new(expr).unwrap_or_default());
    if code != 0 {
        return Err(refused(format!("libpcap refuses the filter: {}", handle.error())));
    }
    if length > LONGEST {
        return Err(refused(format!(
            "the filter has {length} instructions; a kernel loads {LONGEST}"
        )));
    }
    if handle.install() != 0 {
        return Err(refused(format!("the filter can not be installed: {}", handle.error())));
    }
    Ok(length)
}

fn capture(pcap: &dyn Pcap, o: &Options, out: &mut dyn Write, env: &Env) -> Result<(), Fail> {
    let (mut handle, header) = open(pcap, o, env.os)?;
    let mut writer = Writer::new(out);
    match pump(&mut *handle, &mut writer, &header, o, env) {
        Ok((Reason::InterfaceGone, text)) => Err(fail(1, "interface-gone", text)),
        Ok((Reason::Error, text)) => Err(fail(1, "capture", text)),
        Ok(_) => Ok(()),
        Err(e) => written(Err(e)),
    }
}

/// libpcap's counters have 32 bits and wrap; this keeps their sum.
#[derive(Default)]
struct Sum {
    last: u32,
    total: u64,
}

impl Sum {
    fn add(&mut self, now: u32) -> u64 {
        self.total += u64::from(now.wrapping_sub(self.last));
        self.last = now;
        self.total
    }
}

/// The loss so far, with what the backend does not count as [`UNKNOWN`].
fn loss(handle: &mut dyn Handle, sums: &mut [Sum; 3], counters: Counters) -> Loss {
    let (code, now) = handle.stats();
    if code != 0 {
        return Loss::UNKNOWN;
    }
    let known = [counters.received, counters.kernel, counters.interface];
    let [received, kernel, interface] =
        [0, 1, 2].map(|i| if known[i] { sums[i].add(now[i]) } else { UNKNOWN });
    Loss { received, kernel, interface }
}

fn time(seconds: i64, fraction: i64, nano: bool) -> u64 {
    let fraction = u64::try_from(fraction).unwrap_or(0) * if nano { 1 } else { 1000 };
    u64::try_from(seconds).unwrap_or(0).saturating_mul(1_000_000_000).saturating_add(fraction)
}

/// Why a read that gave no packet ends the capture, if it does.
fn ending(code: i32, error: String, stopped: bool) -> Option<(Reason, String)> {
    let gone = matches!(code, pcap::IFACE_NOT_UP | pcap::NO_SUCH_DEVICE)
        || ["disappeared", "went down"].iter().any(|word| error.contains(word));
    match code {
        0 if !stopped => None,
        _ if stopped => Some((Reason::Signal, String::new())),
        pcap::END_OF_FILE => Some((Reason::EndOfFile, String::new())),
        _ if gone => Some((Reason::InterfaceGone, error)),
        _ => Some((Reason::Error, error)),
    }
}

/// Reads until something ends the capture, then writes the last loss and the end. Each packet
/// is copied out of libpcap before the next read; a batch is written when it is full or a read
/// times out.
fn pump(
    handle: &mut dyn Handle,
    writer: &mut Writer<&mut dyn Write>,
    header: &Header,
    o: &Options,
    env: &Env,
) -> io::Result<(Reason, String)> {
    writer.header(header)?;
    writer.flush()?;
    let (snaplen, nano) = (header.snaplen.effective as usize, header.precision.effective == "nano");
    let (mut sums, counters) = (<[Sum; 3]>::default(), header.backend.counters);
    let mut reported = (env.elapsed)();
    let (reason, text) = 'read: loop {
        let now = (env.elapsed)();
        if (env.stopped)() {
            break (Reason::Signal, String::new());
        }
        if o.seconds.is_some_and(|s| now >= Duration::from_secs(s)) {
            break (Reason::Seconds, String::new());
        }
        if now.saturating_sub(reported) >= Duration::from_secs(1) {
            writer.loss(&loss(handle, &mut sums, counters))?;
            reported = now;
        }
        for _ in 0..BATCH {
            let code = match handle.next() {
                Next::Packet(p) => {
                    let data = &p.data[..p.data.len().min(snaplen)];
                    writer.packet(time(p.seconds, p.fraction, nano), p.wire, data)?;
                    continue;
                }
                Next::Code(code) => code,
            };
            match ending(code, handle.error(), (env.stopped)()) {
                Some(end) => break 'read end,
                None => break,
            }
        }
        writer.flush()?;
    };
    writer.loss(&loss(handle, &mut sums, counters))?;
    writer.end(reason, &text)?;
    writer.flush()?;
    Ok((reason, text))
}
