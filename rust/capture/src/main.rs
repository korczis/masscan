//! Binds [`capture::run::main`] to the process: its arguments, libpcap, signals and the clock.

use capture::pcap::Pcap;
use std::time::Instant;

fn main() {
    capture::ffi::catch_signals();
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let library = std::env::var_os("MASSCAN_LIBPCAP");
    let load = || capture::ffi::load(library.as_deref()).map(|l| Box::new(l) as Box<dyn Pcap>);
    let start = Instant::now();
    let env = capture::run::Env {
        os: std::env::consts::OS,
        stopped: &capture::ffi::stopped,
        elapsed: &|| start.elapsed(),
    };
    let (mut out, mut err) = (std::io::stdout().lock(), std::io::stderr());
    let code = capture::run::main(&args, &load, &mut out, &mut err, &env);
    std::process::exit(code);
}
