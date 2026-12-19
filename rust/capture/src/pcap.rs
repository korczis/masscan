//! What the program needs of libpcap, as two traits: the loaded library and one handle. `ffi`
//! implements them with the real libpcap. Tests implement them with fakes, which is how every
//! error libpcap can give is reached without opening an interface.
//!
//! The methods answer libpcap's own codes and decide nothing, so that the decisions are in safe
//! code that the fakes drive.

use std::ffi::CStr;

/// `PCAP_ERROR`.
pub const ERROR: i32 = -1;
/// What `pcap_next_ex` answers at the end of a recorded file.
pub const END_OF_FILE: i32 = -2;
/// `PCAP_ERROR_ACTIVATED`: the call comes too late.
pub const ACTIVATED: i32 = -4;
/// `PCAP_ERROR_NO_SUCH_DEVICE`.
pub const NO_SUCH_DEVICE: i32 = -5;
/// `PCAP_ERROR_PERM_DENIED`.
pub const PERM_DENIED: i32 = -8;
/// `PCAP_ERROR_IFACE_NOT_UP`; a capture that runs gets it when its interface goes.
pub const IFACE_NOT_UP: i32 = -9;
/// `PCAP_ERROR_PROMISC_PERM_DENIED`.
pub const PROMISC_PERM_DENIED: i32 = -11;
/// `PCAP_WARNING_PROMISC_NOTSUP`.
pub const WARNING_PROMISC_NOTSUP: i32 = 2;
/// `PCAP_TSTAMP_PRECISION_MICRO`.
pub const MICRO: i32 = 0;
/// `PCAP_TSTAMP_PRECISION_NANO`.
pub const NANO: i32 = 1;
/// `PCAP_IF_LOOPBACK`.
pub const IF_LOOPBACK: u32 = 1;
/// `PCAP_IF_UP`.
pub const IF_UP: u32 = 2;

/// One interface as `pcap_findalldevs` lists it. Its addresses are not read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Device {
    pub name: String,
    pub description: Option<String>,
    pub flags: u32,
}

/// What is set on a handle before it is activated.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Setting {
    Snaplen(i32),
    Promiscuous(bool),
    /// The read timeout, in milliseconds.
    Timeout(i32),
    /// The kernel's buffer, in bytes.
    Buffer(i32),
    Immediate(bool),
    Precision(i32),
}

/// Which packets of an interface are read: those it receives, those it sends, or both.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Direction {
    In,
    Out,
    Both,
}

impl Direction {
    /// `PCAP_D_IN`, `PCAP_D_OUT` or `PCAP_D_INOUT`.
    pub fn code(self) -> i32 {
        match self {
            Direction::In => 1,
            Direction::Out => 2,
            Direction::Both => 0,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Direction::In => "in",
            Direction::Out => "out",
            Direction::Both => "both",
        }
    }
}

/// A packet as libpcap hands it out: valid until the next call on its handle.
#[derive(Debug)]
pub struct Packet<'a> {
    pub seconds: i64,
    /// Microseconds or nanoseconds, as the handle's precision says.
    pub fraction: i64,
    /// Its length on the wire, as the source reports it.
    pub wire: u32,
    pub data: &'a [u8],
}

/// What `pcap_next_ex` answered: a packet, or its code (0 for a timeout).
#[derive(Debug)]
pub enum Next<'a> {
    Packet(Packet<'a>),
    Code(i32),
}

/// The loaded library.
pub trait Pcap {
    /// `pcap_lib_version`.
    fn version(&self) -> String;
    /// `pcap_findalldevs`: its code, its error text, and the list.
    fn devices(&self) -> (i32, String, Vec<Device>);
    /// `pcap_create`: a handle that has opened nothing yet.
    fn create(&self, name: &CStr) -> Result<Box<dyn Handle + '_>, String>;
    /// `pcap_open_offline_with_tstamp_precision`.
    fn offline(&self, path: &CStr, precision: i32) -> Result<Box<dyn Handle + '_>, String>;
    /// `pcap_datalink_val_to_name`.
    fn link_name(&self, link: i32) -> Option<String>;
}

/// One handle. Dropping it closes it.
pub trait Handle {
    /// One of the `pcap_set_*` calls.
    fn set(&mut self, setting: Setting) -> i32;
    fn activate(&mut self) -> i32;
    /// `pcap_geterr`.
    fn error(&self) -> String;
    /// `pcap_datalink`.
    fn link(&self) -> i32;
    /// `pcap_snapshot`.
    fn snapshot(&self) -> i32;
    /// `pcap_get_tstamp_precision`.
    fn precision(&self) -> i32;
    /// `pcap_setdirection` with a [`Direction::code`].
    fn direction(&mut self, code: i32) -> i32;
    /// `pcap_compile` for this handle's link type, optimised, with an unknown netmask: its code
    /// and the length of the program.
    fn compile(&mut self, expr: &CStr) -> (i32, u32);
    /// `pcap_setfilter` with the program `compile` made.
    fn install(&mut self) -> i32;
    /// `pcap_next_ex`.
    fn next(&mut self) -> Next<'_>;
    /// `pcap_stats`: its code, and packets received, dropped by the kernel and by the interface.
    fn stats(&mut self) -> (i32, [u32; 3]);
}
