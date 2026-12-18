#[tokio::main]
async fn main() {
    let code =
        masscand::cli::main(std::env::args().skip(1).collect(), &mut std::io::stdout()).await;
    std::process::exit(code);
}
