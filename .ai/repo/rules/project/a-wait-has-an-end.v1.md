---
id: project.a-wait-has-an-end
version: 1
kind: rule
title: A wait has an end and says what did not come
description: A loop that waits in a test, a benchmark, an example or the server stops after a stated time with the name of what it waited for, and every CI job has a time limit.
statement: Give every waiting loop a deadline and an error that names what did not come; give every CI job a limit; end what a test or a measurement started before the next one begins.
status: active
class: blocking
depends_on: []
tags: [testing, ci]
---

# Rationale

Three times a loop without an end hid a real defect of this fork behind a job stopped by its own limit:
a scan that failed on Linux while the test waited for it to run, a server a failed test had left alive,
and a benchmark that waited behind scans an earlier measurement had resumed. Each log named nothing.

# Required behaviour

- A waiting loop counts its turns or looks at a clock. When the time is over it throws, and the error
  names what did not come and what was there instead.
- A job of `.github/workflows/` has `timeout-minutes`.
- A test or a measurement ends what it started, also when it fails.
- A benchmark writes each step and its time, so that a stopped run says where it was.
- What holds on one operating system only is tested on it: CI runs the server's tests on Linux, and the
  regression and sanitizer jobs on Linux and macOS without one result hiding the other.

# Verification

`node --test tests/surfaces/waits.test.mjs`, the suite `waits` of `web/suites.json`. It reads every
loop that pauses in a test, a benchmark, an example, a script or a workflow, and every job. Its first
tests show the ways of writing the defect that it recognizes, and what it lets pass.

It reads text, not a program, so two things are left to a reviewer: a loop that waits without a pause,
such as one that reads a stream, and the loops of the server itself, whose ends are tested by what the
server does (`rust/masscand/tests/service.rs`, `engine.rs`).
