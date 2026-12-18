# masscan and masscand for Linux. `docker build -f tests/lab/Dockerfile .` from the repository root.
FROM rust:1.90-slim-bookworm AS build
RUN apt-get update && apt-get install -y --no-install-recommends make gcc libc6-dev git
WORKDIR /src
COPY rust rust
COPY web/src web/src
COPY web/dist web/dist
COPY .ai/repo/surface .ai/repo/surface
RUN cargo build --release --locked --manifest-path rust/Cargo.toml
COPY Makefile ./
COPY src src
RUN mkdir -p bin tmp && make -j2 && strip bin/masscan

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends libpcap0.8 liblua5.3-0 libcap2-bin && rm -rf /var/lib/apt/lists/*
COPY --from=build /src/bin/masscan /src/rust/target/release/masscand /usr/local/bin/
# Only masscan may send raw packets; the server that is reachable over HTTP has no privilege.
RUN setcap cap_net_raw,cap_net_admin+ep /usr/local/bin/masscan && useradd --create-home --uid 10001 masscand
USER masscand
ENTRYPOINT ["masscand"]
CMD ["serve"]
