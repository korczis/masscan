---
# Derived by web/docs.mjs from this text and web/site/features.yaml.
title: "Scripts and the editor"
description: "Some questions take more than one call: look for open ports, then ask only those hosts for banners; compare three rates; go through a network block by block and note what was refused. A script does that next to the server, in one request."
tags: [feature/scripts, feature/editor, operation/scan.plan, operation/script.run, operation/script.stream, operation/script.check, operation/script.functions, operation/script.library]
---

# Scripts and the editor

Some questions take more than one call: look for open ports, then ask only those hosts for banners;
compare three rates; go through a network block by block and note what was refused. A script does that
next to the server, in one request.

Scripts are written in [Rhai](https://rhai.rs/book/), a small language that looks like JavaScript and
Rust. Every operation of the server is a function. `scan.plan` is `scan_plan`, and it takes the same
input as everywhere else:

```rhai
let plan = scan_plan(#{ range: params.range, ports: "80,443", rate: 500 });
print(`${plan.probes} probes, ${plan.seconds} s`);
plan.admitted
```

The value of the last expression is the answer. `params` holds what the caller sent along. Start a server,
and send it a script:

```sh
masscand --api --mcp --webmcp
```

```sh
masscand script run --server http://127.0.0.1:8642 \
  --json '{"source": "scan_plan(#{ range: params.range, ports: \"80\" }).probes", "params": {"range": ["10.0.0.0/30"]}}'
```

## Operations

| Operation | Answers |
|---|---|
| `script.run` | the value, the printed lines and every call with its time, when the script is over |
| `script.stream` | the same, with each line and call as an event while it runs |
| `script.check` | what is wrong, with line and column, and which operations the script names; runs nothing |
| `script.functions` | every function, what it takes and what it may do |
| `script.library` | the scripts that come with the server |

An agent has them as MCP tools, so it can do in one call what would take it many, and read only the
result.

## What a script may do

Exactly what its caller may do. Each function goes through the same checks, scope, rate and budget as a
request of its own, so there is nothing to allow first:

- an address outside `--allow` is refused inside a script as outside it;
- the language reaches no file, process, network or clock, has no `import` and no `eval`, and a script
  cannot start another script;
- a script ends at its deadline (`deadline-seconds`, at most `--max-duration`), after 1 000 calls, or at
  the limits of the language for steps, memory and depth;
- closing the request ends the script and cancels the scan it is waiting for. A job started with
  `scan_start` goes on, as it does for every caller.

This is not the option `script`, which hands Lua to masscan itself and needs the operator's
`--allow-scripts`.

## Refusals

A refusal can be caught. It has the same `code`, `message` and `details` as on every surface:

```rhai
try {
    scan_run(#{ range: [block], ports: "80" })
} catch (error) {
    if error.code != "scope_denied" { throw error; }
    print(`${block} is outside the scope`);
}
```

A script that fails answers with `state: "failed"` and the line and column. One that does not parse is an
`invalid_input` and never starts.

## Worth knowing

- Inputs have masscan's names, and a dash may be written as an underscore: `adapter_port` is `adapter-port`.
- `try` is a statement and has no value. Give a variable its value inside `catch`.
- A closure cannot use the value its method was called on: `params.rates.map(|r| params.range)` fails with
  "data race detected". Use a `for` loop there.

## The library

<!-- begin scripts -->
| Script | What it does |
|---|---|
| [Block by block](../../examples/scripts/block-by-block.rhai) | Splits the targets into CIDR blocks and scans one after another. A refused block is noted and the others go on. |
| [Compare rates](../../examples/scripts/compare-rates.rhai) | Plans the same scan at several rates and says how long each would take. Nothing is sent. |
| [The filter for a scan](../../examples/scripts/filter-for-a-scan.rhai) | Derives the filter that lets only a scan's answers through, and scans with it. |
| [Follow a job](../../examples/scripts/follow-a-job.rhai) | Starts a scan that goes on by itself, reads its events until it ends, then its records. |
| [Scan in two steps](../../examples/scripts/two-steps.rhai) | Looks for open ports first, then asks only the hosts that answered for their banners. |
| [What changed](../../examples/scripts/what-changed.rhai) | Scans a network and compares it with the last complete scan of it that the server kept: which open ports are new, and which are gone. |
<!-- end scripts -->

Each is a file in [`examples/scripts/`](../../examples/scripts/README.md), and a test runs it as it stands.

## The editor

The page of the server has an editor at `#/ide`.

- **Script** completes functions and their inputs from the contract, marks mistakes while you type, and names
  the operations the script uses and what each may do. While it runs, it shows the lines and draws the calls
  over time; a bar there leads to its row in the table.
- **Filter** compiles a [packet filter](bpf.md) as you type, draws it as a graph, lists its instructions
  with the words they came from, tries it on a capture and follows one packet step by step.

The work is kept in the address, so a link opens it again. Opening a link runs nothing.

| Keys | Do |
|---|---|
| Ctrl or Cmd with Enter | run the script, or try the filter |
| Ctrl with Space | complete |
| Tab | take a completion; otherwise leave the editor |
| Escape | close a list, leave full screen |

For an editor of your own, [`masscan.d.rhai`](../generated/masscan.d.rhai) describes the functions to the
Rhai language server.
