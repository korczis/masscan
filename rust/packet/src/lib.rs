//! What the packet runtime computes: recorded packets in, records for handlers out. Nothing here
//! opens an interface, starts a thread or sends. Every limit and every bound is decided in
//! `proved`, which is printed from the terms that `proofs/` proves things about.

pub mod account;
pub mod batch;
pub mod decode;
pub mod dns;
pub mod flow;
pub mod http;
pub mod journal;
pub mod pipeline;
pub mod plan;
pub mod pool;
pub mod proved;
pub mod source;
pub mod stream;
