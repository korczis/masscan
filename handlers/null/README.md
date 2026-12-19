# null

Says nothing about any batch: it answers `[]`. It is the baseline of the sandbox, so what it costs is
the cost of calling a handler at all.

Its module is 158 bytes of WebAssembly written by `handlers/fixtures.mjs`, not compiled from a
language. `alloc` grows the memory to hold the batch and traps when the growth is refused; `handle`
answers the text `[]` kept at address 16.

```sh
node handlers/fixtures.mjs   # writes handler.wasm, quiet.pcap, quiet.json and the sha256 line
```
