# Captures and their streams

A capture session reads packets from a source, passes them through the operator's filter and each
rule's own, through the stages its rules need (decode, flows, streams, DNS, HTTP), hands what each
rule takes to its [handler](handlers.md), and keeps what the handlers say as a bounded stream. It
never transmits, resolves a name or writes a file. The decision behind it is
[adr-0012](../../.ai/repo/adrs/0012-a-passive-packet-runtime-beside-the-scanner.md); what it must
prove on every change is the rule
[`project.packet-runtime-is-evidenced`](../../.ai/repo/rules/project/packet-runtime-is-evidenced.v1.md).

## What is there, and what is not

| Part | State |
|---|---|
| Replay of an uploaded pcap (`capture.start` with `data`) | implemented, tested end to end on every shipped package |
| Live capture from an interface | **not implemented**: `rust/capture` opens libpcap and its tests read real files through it, but `capture.start` has no live source yet, and the `scope` proof has no production caller until it has |
| Filters | the operator's filter and each rule's filter are libpcap programs, compiled for the recording's link type |
| Stages | link, IPv4/IPv6, TCP/UDP metadata; flows; TCP reassembly with gaps; DNS over UDP; HTTP/1.x messages |
| Handlers | Rhai in WebAssembly and direct WebAssembly, ABI 1, see [handlers](handlers.md) |

## The plan

`capture.plan` answers what a capture would run before anything runs: each rule's handler resolved
to its revision and digest, each filter compiled, the typed graph of stages, and the limits. A rule
that takes packets does not pay for reassembly: the graph holds only the stages some rule needs, and
the graph is accepted only when it has no cycle, no missing input and no mismatched edge (proof
*graph*).

## The stream

Every event has the envelope `masscan.event/v1` (`StreamEvent` in the contract):

- `seq`, its place in the session's journal; `time`, when it was kept;
- `kind` and `severity`; `masscan.*` kinds are the runtime's own (session, reload, fault, gap),
  any other is what a handler said, and then `fields` are untrusted text and `untrusted` is true;
- `rule`, `generation` (the handler generation the work was admitted under) and `epoch` (the loss
  epoch, which grows when the source reports loss it cannot attribute to a flow);
- `record`, its place in the batch the handler was given, and `packet`, the capture's own number of
  that packet, which does not depend on how the capture was cut into batches.

A session's view carries `loss`: the packets its source says the system received, and those the
kernel and the interface dropped, as the source last said them. Such a loss names no packet and no
flow, so it never becomes a gap in a stream; each rise starts a new epoch instead. What a source
cannot know is `null`, never 0: a recording knows nothing of the kernel that wrote it, and libpcap
on some systems counts nothing. The page shows `null` as *unknown*.

The journal keeps at most `retention.events` events and `retention.bytes` bytes (the server allows
at most 100,000 events and 64 MiB a session, and one event at most 64 KiB).

### Reading

- `stream.read` answers the events from `cursor` on, at most `limit` events and `max-bytes` bytes;
  with `wait-ms` it holds the answer until there is one. The answer's `cursor` is where to go on.
- Events the journal no longer holds are a `gap` of exact size, and the read goes on from the
  oldest event it holds. Cursor 0 reads from the start.
- A reader that resumes behind what it already holds passes `held`, the cursor an earlier answer
  gave it: each event before it comes with `duplicate: true` (proof *cursor*).
- `stream.follow` streams events for at most `seconds`, then answers where it stopped. A reader
  that leaves, or a window that ends, never stops the session; only `capture.stop` does. A stop
  also abandons what was read and not handled yet, and counts each such record in the rule's
  `dropped`, so a slow handler never holds it up; the session ends with the reason `stopped`.
  Over HTTP each event is a server-sent event named `event`, with its `seq` as the `id`; its
  `kind` stays in the data, because a handler may have written it. The answer comes last as `done`.
  A reader that reconnects with `Last-Event-ID` reads on from the event after it, as if it had
  passed that number plus one as `cursor`.
- An event longer than the session keeps (`event-bytes`) is replaced by a short
  `masscan.refused` event with the same `seq`, rule and generation, which names the kind and size
  of what was refused; the stream's `refused` counts it.

## Handlers while the capture runs

`bindings.upsert` prepares a handler away from the capture (validate, compile, instantiate, run it
on its own fixtures) and makes it the rule's next generation only if the caller saw the generation
that is active (`expected-generation`); a stale one is a conflict, and a failed preparation leaves
the running generation as it was (proof *reload*). Work is admitted one handler batch at a time
(as many records as the active generation's `batch-records`), under the generation active when the
handler thread takes that batch, and runs on that generation's instance (proof *generation*). A
replacement therefore waits for at most one batch of the old handler, never for the rest of a
buffer. A handler that keeps state per flow (`state: flow`, only on flow input) keeps a
flow on the generation that met it first until the flow ends (proof *pinning*); an old generation
is dropped only when no work and no flow names it (proof *retire*). A session's view shows, per
rule, the generations that drain and how many flows are pinned.

A replacement asks for its rights as a first handler does, and it runs with the payload bytes the
rule was started with: one that would need others is refused, and a capture for it is started
instead. The same holds for what the capture fixed when it started: a replacement must read the
recording's link type (its manifest's `links`) and let as many batches wait as the session's
queue holds (`queue-batches`; the queue is as long as the least patient handler of the session
allows, at most 64). Asking again for the handler that runs, with the same settings, changes
nothing and answers `steps: ["unchanged"]` whatever generation it names, so a retried request is
safe; it still needs the rights the handler asks for.

`extensions.validate` runs a package's code on its fixtures, so a sent package needs
`--allow-handlers` there as it does for `extensions.install`; two checks run at once and more
wait their turn.

## In the server's page

`masscand --api` serves the same runtime as pages, drawn from the same operations:

- `#/captures` lists the sessions and starts one from a recording; **Plan** draws the stages and
  the rules they feed as a graph (Cytoscape.js laid out by ELK, with the same stages as a list
  for a screen reader).
- `#/captures/<session>` shows the counters, what the source lost (or *unknown*), each rule with its generation, handler, dropped and
  faults, and the events as they come (`stream.read`, by cursor). Reading can be paused and
  resumed; what is shown exports as NDJSON. The page keeps the newest 500 events and says how
  many left it, and how many the server's retention dropped before they were read. While the
  capture runs, a rule's handler is replaced from the page (`bindings.upsert` with the
  generation the page showed: a stale one is refused and the rules are read again), and
  **Stop the capture** calls `capture.stop`.
- `#/handlers` lists the packages and any stored record the server refused; `#/handlers/<id>`
  shows the active manifest, budget and revisions, activates a revision and rolls back.

What a handler said is shown as text, never as markup, marked `untrusted`, cut to 400
characters, with control, invisible and direction-changing characters written as their codes.
`tests/web/capture.test.mjs` proves all of it in a real Chrome and refuses any line of
`web/src/capture.js` that no test ran.

## TCP and HTTP

Each direction of a connection is reassembled by sequence number, with repeats counted once and
bytes that were never seen said as a gap. A direction whose first packet was not its first one
(joined midway) starts with a gap of unknown size, so its middle is never read as the start of a
message. HTTP/1.x messages come out whole, or marked incomplete with the bytes `missing`; a
message's `packet` is the packet that ended it, which for a body cut short is the end of its
connection.

## Limits

At most 16 sessions; each sets aside its queue, buffers and journal from 1 GiB before it starts
(proof *budget*); 65,536 flows a session, 64 MiB of reassembly, flows idle for 120 s end. A full
flow table ends the quietest flow, found by an index of flows by their last packet, never by
looking at every flow. A DNS message describes at most 64 questions and 64 answers in at most
16 KiB of JSON (names that point back at a long name would otherwise make a small datagram a
large record); what is not described is counted in its `more`.

## What it costs

`node tests/bench/bench.mjs` replays the recording each first-party handler checks against, from
`handlers/`, through `capture.start` until it is a sizeable capture, and builds one recording
with 120,000 UDP flows in 198.18.0.0/15, more than a session's flow table holds. Nothing is
captured from a network and nothing transmits. The bench job of CI fails when a figure is below
its floor in `tests/bench/floors.json`: rates at about a tenth of what a laptop measured, and
exact counts (the flows evicted, none dropped or faulted). The site draws the same figures.

<!-- begin figure capture -->
<!-- end figure capture -->

<!-- begin captures -->
<!-- end captures -->
