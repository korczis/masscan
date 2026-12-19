//! Every ceiling of the server, in one place. A manifest asks for less or the same; the sandbox, the
//! package reader and the store enforce these.

use crate::manifest::Budget;

/// The most a manifest's `budget` may ask for.
pub const CEILING: Budget = Budget {
    fuel: 20_000_000_000,
    memory_pages: 1_024,
    batch_records: 65_536,
    batch_bytes: 16 << 20,
    output_bytes: 4 << 20,
    queue_batches: 256,
};

/// Bytes of one file of a package.
pub const FILE_BYTES: u64 = 8 << 20;
/// Bytes of all files of a package together.
pub const PACKAGE_BYTES: u64 = 32 << 20;
/// Files of a package.
pub const FILES: usize = 64;
/// Bytes of a WebAssembly module. Compiling takes time in proportion, so this also bounds that.
pub const MODULE_BYTES: usize = 4 << 20;
/// Elements of a module's tables.
pub const TABLE_ELEMENTS: usize = 65_536;
/// Bytes of the native stack wasm code may use.
pub const WASM_STACK: usize = 512 << 10;
/// Revisions the store keeps of one id.
pub const REVISIONS: usize = 16;
/// Activations the store remembers of one id.
pub const ACTIVATIONS: usize = 64;
/// Ids the store keeps.
pub const IDS: usize = 256;
/// Generations of one rule that still drain besides the active one.
pub const DRAINING: u64 = 4;
/// Flows one rule keeps pinned to their generation.
pub const PINNED_FLOWS: usize = 65_536;
/// The longest deadline, in ticks of `Sandbox::tick`; a longer one is cut to it.
pub const TICKS: u64 = 1 << 40;
