# The fork

masscan is a port scanner you start in a terminal. This fork keeps it as it is and adds a typed
server in front of it, so that a program, an agent or a browser can use all of it safely.

## Why

- **Programs and agents had to guess.** They built a command line from text, read text back, and could
  not tell a refused option from an empty result: masscan exits with 0 after some errors.
- **Raw packets need rights.** Whatever scans has to be allowed to send them. A web service or an agent
  should not be.
- **A scan needs a limit the caller cannot change.** masscan does what it is told. Someone has to say
  which network, how fast and how long, before anyone asks.
- **Hand-written wrappers fall behind.** They cover the options their author used. Here the list is
  checked against masscan's own source, and a missing option fails the build.

## What is different

| | masscan | This fork |
|---|---|---|
| Ways in | command line, configuration file | the same, and HTTP, MCP, WebMCP, GraphQL, a web page and a second command line |
| Options | text, checked while it starts | typed, with ranges and examples, refused before anything starts |
| Who may scan what | whoever can start it | an allowed network, rate and budget set by the operator |
| A long scan | a process in a terminal | a job with states, events, a cursor, cancelling and resuming |
| Results | files and text in seven formats | typed records, page by page or as a stream, and the same seven formats |
| Errors | a line of text, sometimes with exit code 0 | a code, the words, whether to try again, and the details |
| Work of several steps | a shell script that reads text | a script in one request, with every operation as a typed function |
| Packet filter | `--bpf`, ignored without PF_RING | applied with libpcap; written, checked and explained by the server |
| Rights | the caller's process sends packets | only masscan sends packets; the server has no rights |
| Documentation | a manual page | OpenAPI with Swagger UI, GraphiQL, and a page for every operation and option |

How masscan scans is unchanged, and `make` without Rust builds it as before. The C code changed where it
had defects, and where `--bpf` is now applied.

## Features

- **Every function of the command line.** Each option is a typed input, an operation of its own, a
  switch of the operator, or refused with the reason. [Options](../generated/options.md) says which.
- **One contract, every surface.** The routes, tools, types, forms, help and reference pages are derived
  from it. Adding an option to the contract adds it everywhere, typed, without code.
- **Synchronous, asynchronous and streamed calls.** Wait for a scan, start it and ask later, or follow
  its events. See [jobs](jobs.md).
- **Plans.** `scan.plan` says how many probes a scan would send, how long it takes and whether it is
  allowed, and sends nothing.
- **Scripts.** Work of several steps runs in one request, in a small language whose functions are the
  operations. A script may do what its caller may, no more. See [scripts](scripting.md).
- **Packet filters that fit.** The server writes the filter that lets only a scan's answers through, shows
  what it does to a packet, and masscan applies it. See [packet filters](bpf.md).
- **An editor.** The page completes, checks and runs scripts, draws their calls over time, draws a filter as
  a graph and walks a packet through it.
- **Proof.** Every operation does its real work in a test on every surface, and every parameter is sent in a
  successful request, with its effect on a scan read from the wire. The build fails when a test, an example,
  a benchmark or a page is missing. [What is tested](verification.md).
- **A public site that cannot go stale.** Every push to `master` publishes it from that run's own test
  results, and a daily check asks whether production still serves the trunk.

## How it works

```mermaid
flowchart TB
  C["contract<br>options, operations, switches"] --> S["surfaces<br>HTTP, MCP, WebMCP, GraphQL, command line"]
  C --> D["documents<br>OpenAPI, schema, reference, this site"]
  S --> P["plan<br>masscan says what it understood"]
  P --> O["policy<br>network, rate, budget"]
  O --> X["masscan<br>the only process that sends"]
  X --> J["job<br>events, records, files"]
  J --> S
```

1. A request arrives on any surface and is checked against the types of the contract.
2. The server writes a configuration file that holds only what was asked for, and masscan prints back
   what it understood.
3. The policy judges that answer, not the words of the request. What is outside is refused with
   `scope_denied`.
4. masscan runs as a separate process. Its records become typed events of a job.

## Use it

```sh
make -j4 && make surfaces
bin/masscan --api --mcp --webmcp --allow 10.20.0.0/24 --max-rate 1000
```

Then open the page, or call `scan.plan` from a program. [Install](install.md), [operate](operate.md) and
[integrate](integrate.md) have the rest.
