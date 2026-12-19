# packet-meta

For every batch: how many records it held, how many bytes they had on the wire, and how many packets
were TCP, UDP, ICMP (of IPv4 or IPv6) or something else. A record that is not a packet counts as other.

```json
{"kind": "batch", "severity": "info", "fields": {"records": 6, "bytes": 392, "tcp": 3, "udp": 2, "icmp": 1, "other": 0}}
```

`handler.rs` is its source, in Rust without any dependency. `rust/guest/build.sh` builds it into
`handler.wasm` with the flags of the Rhai guest; `node handlers/fixtures.mjs` then writes the
`sha256` line of the manifest.
`make guests` (CI job `guests`, a need of every deploy) builds both again and fails when a
committed byte differs, so the `.wasm` here is what `handler.rs` says.
