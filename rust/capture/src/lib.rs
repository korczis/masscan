//! `masscan-capture`: the one program of masscan's packet runtime that opens an interface. It
//! reads, through libpcap loaded when it starts, and writes what it reads to standard output in
//! the format of [`frames`]; the server reads that with [`frames::Reader`] and needs no right of
//! its own. Nothing here sends a packet or looks a name up.

pub mod ffi;
pub mod filter;
pub mod frames;
pub mod pcap;
pub mod run;
