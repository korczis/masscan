//! The only `unsafe` code of the runtime: libpcap, loaded when the program starts, and the
//! handler of SIGTERM and SIGINT. Every function bound here reads or configures; no function of
//! libpcap that puts a packet on the wire has a binding, and [`SYMBOLS`] lists all there are.

use crate::pcap::{Device, Handle, Next, Packet, Pcap, Setting};
use libloading::Library;
use std::error::Error;
use std::ffi::{CStr, OsStr, c_char, c_int, c_uint, c_void};
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicBool, Ordering};

/// The names libpcap is looked for under, as masscan's `src/stub-pcap.c` does.
pub const NAMES: &[&str] =
    &["libpcap.A.dylib", "libpcap.dylib", "libpcap.so.1", "libpcap.so", "libpcap.so.0.8"];

/// `PCAP_ERRBUF_SIZE`.
const ERRBUF: usize = 256;
/// `PCAP_NETMASK_UNKNOWN`: no netmask is looked up, and `broadcast` of IPv4 is refused.
const NETMASK_UNKNOWN: u32 = 0xffff_ffff;

type P = *mut c_void;

/// `struct pcap_if`.
#[repr(C)]
struct Interface {
    next: *mut Interface,
    name: *const c_char,
    description: *const c_char,
    addresses: *mut c_void,
    flags: c_uint,
}

/// The part of `struct pcap_pkthdr` that every system has; macOS adds a comment behind it.
#[repr(C)]
struct Header {
    ts: libc::timeval,
    caplen: u32,
    len: u32,
}

/// `struct pcap_stat` outside Windows.
#[repr(C)]
struct Stats {
    received: c_uint,
    dropped: c_uint,
    interface: c_uint,
}

/// `struct bpf_program`.
#[repr(C)]
struct Program {
    len: c_uint,
    insns: *mut c_void,
}

macro_rules! table {
    ($($field:ident: $name:literal => fn($($arg:ty),*) -> $ret:ty;)*) => {
        /// The functions of libpcap, typed as `pcap.h` declares them.
        struct Fns { $($field: unsafe extern "C" fn($($arg),*) -> $ret,)* }

        /// Every symbol this program takes from libpcap.
        pub const SYMBOLS: &[&str] = &[$($name),*];

        fn bind(library: &Library) -> Result<Fns, String> {
            Ok(Fns { $($field: {
                // SAFETY: the type is the one `pcap.h` gives this symbol.
                let symbol = unsafe { library.get::<unsafe extern "C" fn($($arg),*) -> $ret>($name) };
                *symbol.map_err(|e| format!("the library has no {}: {}", $name, reasons(&e)))?
            },)* })
        }
    };
}

table! {
    lib_version: "pcap_lib_version" => fn() -> *const c_char;
    findalldevs: "pcap_findalldevs" => fn(*mut *mut Interface, *mut c_char) -> c_int;
    freealldevs: "pcap_freealldevs" => fn(*mut Interface) -> ();
    create: "pcap_create" => fn(*const c_char, *mut c_char) -> P;
    open_offline: "pcap_open_offline_with_tstamp_precision" => fn(*const c_char, c_uint, *mut c_char) -> P;
    set_snaplen: "pcap_set_snaplen" => fn(P, c_int) -> c_int;
    set_promisc: "pcap_set_promisc" => fn(P, c_int) -> c_int;
    set_timeout: "pcap_set_timeout" => fn(P, c_int) -> c_int;
    set_buffer_size: "pcap_set_buffer_size" => fn(P, c_int) -> c_int;
    set_immediate_mode: "pcap_set_immediate_mode" => fn(P, c_int) -> c_int;
    set_tstamp_precision: "pcap_set_tstamp_precision" => fn(P, c_int) -> c_int;
    activate: "pcap_activate" => fn(P) -> c_int;
    geterr: "pcap_geterr" => fn(P) -> *const c_char;
    datalink: "pcap_datalink" => fn(P) -> c_int;
    datalink_val_to_name: "pcap_datalink_val_to_name" => fn(c_int) -> *const c_char;
    snapshot: "pcap_snapshot" => fn(P) -> c_int;
    get_tstamp_precision: "pcap_get_tstamp_precision" => fn(P) -> c_int;
    setdirection: "pcap_setdirection" => fn(P, c_int) -> c_int;
    compile: "pcap_compile" => fn(P, *mut Program, *const c_char, c_int, u32) -> c_int;
    setfilter: "pcap_setfilter" => fn(P, *mut Program) -> c_int;
    freecode: "pcap_freecode" => fn(*mut Program) -> ();
    next_ex: "pcap_next_ex" => fn(P, *mut *mut Header, *mut *const u8) -> c_int;
    stats: "pcap_stats" => fn(P, *mut Stats) -> c_int;
    close: "pcap_close" => fn(P) -> ();
}

/// libpcap, loaded.
pub struct Loaded {
    f: Fns,
    _library: Library,
}

/// Loads libpcap: the file `name` if one is given, else the first of [`NAMES`] that loads.
pub fn load(name: Option<&OsStr>) -> Result<Loaded, String> {
    let names = name.map_or_else(|| NAMES.iter().map(OsStr::new).collect(), |name| vec![name]);
    let mut tried = Vec::new();
    for name in names {
        // SAFETY: loading runs the library's initialisers, and libpcap's set up only its own state.
        match unsafe { Library::new(name) } {
            Ok(library) => return Ok(Loaded { f: bind(&library)?, _library: library }),
            Err(e) => tried.push(reasons(&e)),
        }
    }
    Err(format!(
        "libpcap can not be loaded ({}); install it (libpcap0.8 on Debian, libpcap on Fedora), or \
         name its file in MASSCAN_LIBPCAP",
        tried.join("; ")
    ))
}

/// An error and its sources: libloading's own text is only `dlopen failed`.
fn reasons(e: &dyn Error) -> String {
    let (mut text, mut source) = (e.to_string(), e.source());
    while let Some(e) = source {
        text = format!("{text}: {e}");
        source = e.source();
    }
    text
}

/// A string of libpcap, which ends with NUL and lives at least until the next call.
fn text(at: *const c_char) -> Option<String> {
    // SAFETY: `at` is null or a NUL-terminated string of libpcap, read before its next call.
    (!at.is_null()).then(|| unsafe { CStr::from_ptr(at) }.to_string_lossy().into_owned())
}

impl Loaded {
    fn handle(&self, p: P, errbuf: &[c_char; ERRBUF]) -> Result<Box<dyn Handle + '_>, String> {
        if p.is_null() {
            return Err(text(errbuf.as_ptr()).unwrap_or_default());
        }
        let program = Program { len: 0, insns: null_mut() };
        Ok(Box::new(Opened { f: &self.f, p, program }))
    }
}

impl Pcap for Loaded {
    fn version(&self) -> String {
        // SAFETY: it takes nothing and answers a static string.
        text(unsafe { (self.f.lib_version)() }).unwrap_or_default()
    }

    fn devices(&self) -> (i32, String, Vec<Device>) {
        let (mut first, mut errbuf) = (null_mut(), [0; ERRBUF]);
        // SAFETY: both pointers are valid for writing, the buffer has PCAP_ERRBUF_SIZE bytes.
        let code = unsafe { (self.f.findalldevs)(&mut first, errbuf.as_mut_ptr()) };
        let (mut list, mut at) = (Vec::new(), first);
        while !at.is_null() {
            // SAFETY: a node of the list libpcap made, which is freed only below.
            let node = unsafe { &*at };
            let name = text(node.name).unwrap_or_default();
            list.push(Device { name, description: text(node.description), flags: node.flags });
            at = node.next;
        }
        // SAFETY: the list is libpcap's, or null, which it takes too, and is not read again.
        unsafe { (self.f.freealldevs)(first) };
        (code, text(errbuf.as_ptr()).unwrap_or_default(), list)
    }

    fn create(&self, name: &CStr) -> Result<Box<dyn Handle + '_>, String> {
        let mut errbuf = [0; ERRBUF];
        // SAFETY: a NUL-terminated name and a buffer of PCAP_ERRBUF_SIZE bytes.
        let p = unsafe { (self.f.create)(name.as_ptr(), errbuf.as_mut_ptr()) };
        self.handle(p, &errbuf)
    }

    fn offline(&self, path: &CStr, precision: i32) -> Result<Box<dyn Handle + '_>, String> {
        let mut errbuf = [0; ERRBUF];
        let precision = precision as c_uint;
        // SAFETY: a NUL-terminated path and a buffer of PCAP_ERRBUF_SIZE bytes.
        let p = unsafe { (self.f.open_offline)(path.as_ptr(), precision, errbuf.as_mut_ptr()) };
        self.handle(p, &errbuf)
    }

    fn link_name(&self, link: i32) -> Option<String> {
        // SAFETY: it takes a number and answers a static string or null.
        text(unsafe { (self.f.datalink_val_to_name)(link) })
    }
}

/// A handle of libpcap, and the filter program compiled for it.
struct Opened<'a> {
    f: &'a Fns,
    p: P,
    program: Program,
}

impl Handle for Opened<'_> {
    fn set(&mut self, setting: Setting) -> i32 {
        let (f, p) = (self.f, self.p);
        // SAFETY: `p` is a live handle; these store a value that `pcap_activate` uses.
        unsafe {
            match setting {
                Setting::Snaplen(bytes) => (f.set_snaplen)(p, bytes),
                Setting::Promiscuous(on) => (f.set_promisc)(p, c_int::from(on)),
                Setting::Timeout(ms) => (f.set_timeout)(p, ms),
                Setting::Buffer(bytes) => (f.set_buffer_size)(p, bytes),
                Setting::Immediate(on) => (f.set_immediate_mode)(p, c_int::from(on)),
                Setting::Precision(precision) => (f.set_tstamp_precision)(p, precision),
            }
        }
    }

    fn activate(&mut self) -> i32 {
        // SAFETY: `p` is a live handle.
        unsafe { (self.f.activate)(self.p) }
    }

    fn error(&self) -> String {
        // SAFETY: `p` is a live handle; its error text lives as long as it does.
        text(unsafe { (self.f.geterr)(self.p) }).unwrap_or_default()
    }

    fn link(&self) -> i32 {
        // SAFETY: `p` is a live handle.
        unsafe { (self.f.datalink)(self.p) }
    }

    fn snapshot(&self) -> i32 {
        // SAFETY: `p` is a live handle.
        unsafe { (self.f.snapshot)(self.p) }
    }

    fn precision(&self) -> i32 {
        // SAFETY: `p` is a live handle.
        unsafe { (self.f.get_tstamp_precision)(self.p) }
    }

    fn direction(&mut self, code: i32) -> i32 {
        // SAFETY: `p` is a live handle.
        unsafe { (self.f.setdirection)(self.p, code) }
    }

    fn compile(&mut self, expr: &CStr) -> (i32, u32) {
        let (p, program) = (self.p, &mut self.program);
        // SAFETY: a live handle, a program to fill, and a NUL-terminated expression.
        let code = unsafe { (self.f.compile)(p, program, expr.as_ptr(), 1, NETMASK_UNKNOWN) };
        (code, self.program.len)
    }

    fn install(&mut self) -> i32 {
        // SAFETY: a live handle and the program `compile` filled; libpcap copies it.
        unsafe { (self.f.setfilter)(self.p, &mut self.program) }
    }

    fn next(&mut self) -> Next<'_> {
        let (mut header, mut data) = (null_mut(), null());
        // SAFETY: a live handle and two places to write a pointer to.
        let code = unsafe { (self.f.next_ex)(self.p, &mut header, &mut data) };
        if code != 1 {
            return Next::Code(code);
        }
        // SAFETY: on 1 the header and its `caplen` bytes stay valid until the next call on this
        // handle, and the packet borrows the handle, so no such call is made while it lives.
        let (header, data) = unsafe {
            let header: &Header = &*header;
            (header, std::slice::from_raw_parts(data, header.caplen as usize))
        };
        // suseconds_t is i32 on macOS and i64 on Linux: the conversion is needed on one of them.
        #[allow(clippy::useless_conversion)]
        let fraction = i64::from(header.ts.tv_usec);
        Next::Packet(Packet { seconds: header.ts.tv_sec, fraction, wire: header.len, data })
    }

    fn stats(&mut self) -> (i32, [u32; 3]) {
        let mut stats = Stats { received: 0, dropped: 0, interface: 0 };
        // SAFETY: a live handle and a `struct pcap_stat` to fill.
        let code = unsafe { (self.f.stats)(self.p, &mut stats) };
        (code, [stats.received, stats.dropped, stats.interface])
    }
}

impl Drop for Opened<'_> {
    fn drop(&mut self) {
        // SAFETY: the program is empty or `pcap_compile`'s, and the handle is not used again.
        unsafe {
            (self.f.freecode)(&mut self.program);
            (self.f.close)(self.p);
        }
    }
}

static STOP: AtomicBool = AtomicBool::new(false);

extern "C" fn on_signal(_: c_int) {
    STOP.store(true, Ordering::SeqCst);
}

/// Makes SIGTERM and SIGINT ask the read loop to stop. Without SA_RESTART a read they interrupt
/// returns, so the loop sees the request before its timeout ends.
pub fn catch_signals() {
    for signal in [libc::SIGTERM, libc::SIGINT] {
        // SAFETY: the handler only stores to an atomic, which a signal handler may do.
        unsafe {
            let mut action: libc::sigaction = std::mem::zeroed();
            action.sa_sigaction = on_signal as extern "C" fn(c_int) as libc::sighandler_t;
            libc::sigaction(signal, &action, null_mut());
        }
    }
}

/// Whether a signal asked the program to stop.
pub fn stopped() -> bool {
    STOP.load(Ordering::SeqCst)
}
