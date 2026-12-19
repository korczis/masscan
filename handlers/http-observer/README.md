# http-observer

Takes HTTP/1.0 and 1.1 messages (`input: http`): the path that exercises the shared TCP
reassembly (`rust/packet/src/stream.rs`) and the incremental HTTP reader
(`rust/packet/src/http.rs`). Both directions of a connection go to one flow, so a request and its
answer come in order. For a request it says `http-request` with the method, target and host; for an
answer, `http-response` with the status and the body bytes seen. A message the reassembly could not
see whole (a gap, or a connection that ended early) is also an `http-incomplete` notice with how many
bytes it lacked; nothing is made up across the gap.

```json
{"kind": "http-incomplete", "severity": "notice", "record": 3, "fields": {"missing": 4}}
```

The fixture `exchange.pcap` holds two connections: a request cut in two segments and answered whole,
and an answer whose body lost four bytes. `exchange.json` is written by `handlers/fixtures.mjs` from
the bytes it sent, not from this server. HTTP/2, HTTP/3, upgraded connections and TLS are not read.
