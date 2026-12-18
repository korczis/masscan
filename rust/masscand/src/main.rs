//! The program. Its runtime is ended by hand, because leaving the process at once would leave the
//! masscans behind that a task still holds.

use masscand::fault::Fault;
use std::time::Duration;

fn main() {
    let args = std::env::args_os().skip(1).map(std::ffi::OsString::into_string);
    let Ok(args) = args.collect() else {
        eprintln!("{:#}", Fault::invalid("an argument is not text in UTF-8").json());
        std::process::exit(2);
    };
    let runtime = tokio::runtime::Runtime::new().expect("the system gives threads");
    let code = runtime.block_on(masscand::cli::main(args, &mut std::io::stdout()));
    runtime.shutdown_timeout(Duration::from_secs(1));
    std::process::exit(code);
}
