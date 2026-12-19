# Handlers of the packet runtime

A handler looks at packets, flows or messages and says what it saw. It is a package: a folder with a
manifest, its code, its schemas, recorded traffic and what it must answer to it. `masscand` installs,
checks and replaces it while it runs. The decision behind it is
[adr-0012](../../.ai/repo/adrs/0012-a-passive-packet-runtime-beside-the-scanner.md); how a capture
runs handlers and keeps what they say is [capture.md](capture.md).

## The package

```text
handlers/dns-observer/
  manifest.yaml      what it is, what it takes, what it may use
  handler.rhai       its code: handler.rhai, or handler.wasm
  README.md          what it is for, and an example
  lookups.pcap       recorded packets, with addresses for documentation only
  lookups.json       the observations they must give, written by handlers/fixtures.mjs
```

Fixture files sit beside the manifest, which names each pair under `fixtures`. Their expectations
are written by [`handlers/fixtures.mjs`](../../handlers/fixtures.mjs) from the bytes it put in the
recording, never copied from what this server answered; `node handlers/fixtures.mjs --check` fails
when a file differs. An expectation is an array of observations, or `{"fault": "<kind>"}` for a
fixture that must fail in that way (`always-fails` expects a `trap`). A package is installed only
when every fixture gives what it expects.

The shipped packages:

| Package | Runtime | Input | What it shows |
| --- | --- | --- | --- |
| [`null`](../../handlers/null/README.md) | wasm | packet | the cost of a call that says nothing |
| [`packet-meta`](../../handlers/packet-meta/README.md) | wasm (Rust) | packet | a direct WASM handler counting what a batch holds |
| [`talkers`](../../handlers/talkers/README.md) | rhai | packet | state that lives as long as its generation |
| [`dns-observer`](../../handlers/dns-observer/README.md) | rhai | dns | a UDP protocol message, decoded once and shared |
| [`http-observer`](../../handlers/http-observer/README.md) | rhai | http | TCP reassembly and an incremental HTTP/1.x reader, gaps marked incomplete |
| [`always-fails`](../../handlers/always-fails/README.md) | rhai | packet | a trap: the batch gives nothing, the instance is replaced, the capture goes on |

### manifest.yaml

Every field below is read, and an unknown one is refused.

| Field | Meaning |
| --- | --- |
| `schema` | `masscan.extension/v1` |
| `kind` | `packet-handler` |
| `id` | lower-case letters, digits and dashes, at most 64; what callers name |
| `version` | `major.minor.patch` |
| `title`, `description` | one line, and one or two sentences |
| `runtime` | `rhai` or `wasm` |
| `abi` | 1 |
| `entry` | the code's file name in the package |
| `sha256` | of that file; a package whose code differs is refused |
| `input` | `packet`, `flow`, `dns` or `http` |
| `links` | link types it can work with: `ethernet` (pcap 1), `raw` (101, 12, 14), `sll` (113), `sll2` (276), `null` (0, 108); a capture of another link type is refused for it |
| `prefilter` | a filter expression that lets through all it needs, or empty |
| `state` | `none`: every batch starts anew. `capture`: variables live as long as the generation. `flow`: as `capture`, and a flow stays with the generation that met it first |
| `rights` | what it asks for: `payload` (the first bytes of a packet's payload) |
| `config` | JSON Schema of its settings, with defaults |
| `output` | JSON Schema of the `fields` of one observation |
| `budget` | `fuel` per batch, `memory-pages` of 64 KiB, `batch-records`, `batch-bytes`, `output-bytes`, `queue-batches` (the capture's queue is as long as its least patient handler allows), each with a ceiling of the server |
| `fixtures` | list of `pcap`, `expect`, and optional `config` |
| `bench` | the fixture the benchmark repeats |
| `proofs` | ids of `proofs/Packet/Audit.lean` that its behaviour rests on |

## The interface of the code (ABI 1)

The module imports nothing. It exports its `memory` and

| Export | Type | What it does |
| --- | --- | --- |
| `abi` | `() -> i32` | answers 1 |
| `alloc` | `(len: i32) -> i32` | room for `len` bytes in its memory, valid until the next `alloc` |
| `configure` | `(ptr: i32, len: i32) -> i64` | reads a JSON object `{"source": …, "config": …}`; `source` is the text of a Rhai handler, and absent for others |
| `handle` | `(ptr: i32, len: i32) -> i64` | reads one batch and answers with observations |

An `i64` answer is `pointer << 32 | length` of UTF-8 text in its memory. `configure` answers with an
empty text, or with what is wrong. `handle` answers with a JSON array of observations.

A trap, spent fuel, more memory than granted, more output than granted, text that is no JSON, or an
observation that breaks the schema: the whole batch gives nothing, the fault is counted and shown, and the
instance is replaced by a fresh one of the same generation. A Rhai script that answers `{"error": …}`
from `configure` (a syntax error, for one) is reported as a `trap`: Rhai is compiled inside the guest,
so validation finds it when the first fixture runs, and the package is not installed.

### A batch

Numbers are little-endian. The header has 24 bytes:

| At | Size | |
| --- | --- | --- |
| 0 | 4 | `MPB1` |
| 4 | 4 | number of records |
| 8 | 8 | the generation |
| 16 | 8 | loss epoch: grows each time the capture learned that packets were lost somewhere |

Each record starts with 112 bytes, followed by its body, padded with zeros to a multiple of 8:

| At | Size | |
| --- | --- | --- |
| 0 | 4 | length of the record, head, body and padding |
| 4 | 2 | kind: 1 packet, 2 flow, 3 dns, 4 http |
| 6 | 2 | flags: 1 cut short, 2 to the flow's second side, 4 incomplete, 8 uncertain because of loss |
| 8 | 8 | number of the packet in the capture, from 1; for a message its last packet |
| 16 | 8 | time, nanoseconds since 1970 |
| 24 | 4 | bytes captured |
| 28 | 4 | bytes on the wire, as the source reports them |
| 32 | 2 | link type, the number of pcap |
| 34 | 2 | EtherType |
| 36 | 2 | outer VLAN, 0xffff without one |
| 38 | 2 | inner VLAN, 0xffff without one |
| 40 | 1 | 4 or 6, 0 without IP |
| 41 | 1 | IP protocol |
| 42 | 1 | hop limit |
| 43 | 1 | TCP flags |
| 44 | 2 | source port |
| 46 | 2 | destination port |
| 48 | 16 | source address; IPv4 in the first 4 bytes |
| 64 | 16 | destination address |
| 80 | 8 | number of the flow, 0 without one |
| 88 | 4 | payload bytes on the wire |
| 92 | 4 | TCP sequence number |
| 96 | 4 | TCP acknowledgement number |
| 100 | 4 | what was wrong with the packet, as bits: 1 cut, 2 bad header, 4 fragment, 8 not supported |
| 104 | 4 | length of the body |
| 108 | 4 | 0 |
| 112 | | the body |

The body of a packet is the beginning of its payload if the handler has the right `payload`, else empty.
The body of a flow or a message is a JSON object.

### An observation

```json
{"kind": "dns-query", "severity": "info", "record": 0, "fields": {"name": "www.example.com"}}
```

`kind` has the form of an id. `severity` is `info`, `notice`, `warning` or `alert`. `record` is the number
of the record in the batch it is about; leave it out for the whole batch. `fields` fits `output`.

## Writing one in Rhai

```rhai
fn handle(records) {
    let seen = [];
    for r in records {
        if r.dport == 53 { seen.push(#{ kind: "dns", record: r.index, fields: #{ from: r.src } }); }
    }
    seen
}
```

`config` is a constant with the settings. Each record is a map with `index`, `kind`, `number`, `time`,
`captured`, `length`, `link`, `ethertype`, `vlan`, `version`, `proto`, `ttl`, `flags` (text such as `SA`),
`sport`, `dport`, `src`, `dst`, `flow`, `payload_length`, `seq`, `ack`, `problems`, `cut`, `reverse`,
`incomplete`, `uncertain`, `payload` (a blob) for a packet, and `data` (a map) for a flow or a message.
`state` is a map the script may change; it lives as `state` of the manifest says. With `state: none`
the instance is configured again before every batch, so nothing one batch left reaches the next. There
is no `import`, no clock, no file and no network.
