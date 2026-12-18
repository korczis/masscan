//! masscan's surfaces. `contract` holds what there is, `engine` does it, and `http`, `graphql`,
//! `mcp` and `cli` only carry requests to it and answers back. See docs/surfaces/ in the repository.

pub mod cli;
pub mod contract;
pub mod docs;
pub mod engine;
pub mod fault;
pub mod graphql;
pub mod http;
pub mod jobs;
pub mod masscan;
pub mod mcp;
pub mod policy;
pub mod service;
pub mod systemd;
