---
# Derived by web/docs.mjs from this text and web/site/features.yaml.
title: "Jobs, events and errors"
description: "A scan is a job, whichever way it was asked for. What differs is who waits."
features: [jobs, results, errors]
operations: [scan.run, scan.start, scan.stream, scan.resume, jobs.results, jobs.events, jobs.stream, jobs.artifact, jobs.cancel, script.stream]
---

# Jobs, events and errors

A scan is a job, whichever way it was asked for. What differs is who waits.

| Ask with | The answer comes | Closing the request |
|---|---|---|
| `scan.run` | when the scan is over, with the records | cancels the scan |
| `scan.stream` | while it runs, event by event, then the result | cancels the scan |
| `scan.start` | at once, with the job | changes nothing; the job goes on |

## States

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> running
  queued --> cancelled: cancel
  running --> succeeded
  running --> failed: masscan reported an error
  running --> cancelled: cancel
  running --> interrupted: deadline, output limit or crash
  cancelled --> [*]: resume starts a new job
  interrupted --> [*]: resume starts a new job
```

masscan ends with status 0 after some errors, so a job is `succeeded` only when masscan also reported
none. Every other end has a `reason` and `partial: true`; the records found until then stay.

## Events

Each event has a sequence number. Pass the last one you saw as `after` and you get the rest, also
after a lost connection. Where the rest starts, and how many events it says you `missed`, is decided
by the same proved core as a capture's stream (`proved::resume`, claim *cursor* in
[proofs/linkage.json](../../proofs/linkage.json)); the property tests in
`rust/masscand/tests/ws_properties.rs` break a stream at any points and read it back as one.
Over server-sent events each frame carries that number as its `id`. A client that reconnects with
`Last-Event-ID` (EventSource does so by itself) gets the events after it, as if it had passed `after`;
an `after` in the address wins over the header. The web page does the same when a job's stream
breaks before its end: it opens it again up to three times, half a second, one and two seconds
apart, and says so only when the stream still ends too soon. A stream that starts a scan
(`scan.stream`, `script.stream`) is never opened twice, since that would start it again.
Over a [WebSocket](websocket.md) the page follows a job the same way: when the connection goes, it
calls `jobs.stream` again with `after` set to the last event it showed.

| Type | Carries |
|---|---|
| `state` | the new state, its reason |
| `progress` | percent, probes sent and planned, rate, phase |
| `record` | one finding: an open port, or a banner |
| `log` | a line masscan printed |
| `missed` | how many events retention had already dropped |

A script's stream (`script.stream`) has two types of its own: `print`, a line the script printed, and
`call`, an operation it carried out with its time. [scripting.md](scripting.md) has the rest.

- `jobs.events` answers a page. With `wait-ms` it waits until there is news.
- `jobs.stream` sends them as server-sent events until the job ends. Closing it leaves the job alone.
  The web page's job view follows it: the bar and the probe count move with each `progress`, and
  a new `state` or `record` draws the job again while it runs.

A job keeps its last 10 000 events in memory. Its records are complete on disk: read them with
`jobs.results` page by page (`offset`, `limit`, `next`), or take the file with `jobs.artifact`.

## Retrying

Send an `idempotency-key` with a scan. The same key and input answer the same job and scan nothing
twice; the same key with another input is a `conflict`. The key finds its job also after a restart with
other settings, even if they would refuse that scan now.

## Cancelling and resuming

`jobs.cancel` interrupts masscan so that it writes down where it was, and kills its whole process
group if it does not end. A job with `resumable: true` continues with `scan.resume` as a new job, from
the next probe. The scope is judged again.

## Errors

Every surface gives the same error: `code`, `message`, `retry` (whether the same request can work
later) and `details`.

| Code | HTTP | Command's exit status | Retry |
|---|---|---|---|
| `invalid_input` | 400 | 2 | no |
| `unauthorized` | 401 | 3 | no |
| `scope_denied` | 403 | 3 | no |
| `not_found` | 404 | 4 | no |
| `conflict` | 409 | 5 | no |
| `failed` | 502 | 1 | yes |
| `prerequisite_missing` | 503 | 6 | yes |
| `internal` | 500 | 1 | yes |

Over MCP and WebMCP a refusal is a tool result the agent can read (`isError` in MCP), not a protocol
error. Secrets in options are never shown back.
