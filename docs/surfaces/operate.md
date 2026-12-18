---
# Derived by web/docs.mjs from this text and web/site/features.yaml.
title: "Operate"
description: "Scan only networks you are authorised to scan. masscand makes the scope explicit, it does not give you a right to it."
features: [scope, plans, separation, service]
operations: [system.status]
---

# Operate

Scan only networks you are authorised to scan. masscand makes the scope explicit, it does not give
you a right to it.

## Scope and limits

The operator sets these when the service starts. No request can change them.

```sh
masscand --api --mcp --webmcp --allow 10.20.0.0/16 --allow 192.0.2.10-192.0.2.20 \
  --max-rate 5000 --max-packets 2000000 --max-jobs 2 --max-duration 1800
```

- Without `--allow`, only work that sends nothing runs: plans, lists, conversions, offline scans.
- Every address of a scan must lie inside the allowed ranges. One outside refuses the whole scan with
  `scope_denied` and names the range.
- `--max-rate` is shared. Jobs running side by side get no more than it together.
- A caller's `approved: true`, a configuration file of the user or the system, and options that set
  paths have no effect: the plan holds only typed options, and the server chooses every path.
- `POST /api/v1/scans/plan` says what would happen and whether it would be admitted. The page shows
  the same before it starts anything.

All switches: [switches.md](../generated/switches.md). `max-rate` is the one name that means two things.
masscan knows it as an alias of `rate`, the speed of one scan. On the command line of a service it is the
ceiling for all scans together.

## A settings file

What does not change from start to start can stand in a file, in YAML. Save it as `masscand.yaml`, or
use the copy in a checkout, [`examples/surfaces/masscand.yaml`](../../examples/surfaces/masscand.yaml):

<!-- begin example masscand.yaml -->
```yaml
# Settings of masscan as a service. Run it:
#   masscand --server-config examples/surfaces/masscand.yaml
api: true
mcp: true
webmcp: true
listen: 127.0.0.1:8642

# What may ever be scanned, and how hard. Without `allow`, nothing is transmitted.
allow: [10.20.0.0/16]
max-rate: 5000
max-jobs: 2
max-duration: 1800

# Options of a scan that its caller may leave out.
job-defaults:
  rate: 1000
  retries: 1
```
<!-- end example masscand.yaml -->

```sh
masscand --server-config masscand.yaml --check-server-config    # what would be in effect, and from where
masscand --server-config masscand.yaml
```

- The command line counts more than the file, and the file more than the default. A list on the command
  line replaces the file's list; `--api`, `--mcp` or `--webmcp` there replaces the file's whole choice.
- Paths in the file count from the file's own directory.
- `job-defaults` are options of a scan that apply when its caller leaves them out. They are habits, not
  limits: a caller may send another value. Targets cannot stand there, so a request without targets
  never scans anything. Nor can what may hold a login (headers, cookies, a request's body or address,
  the first words to a server, a whole file), because `system.status` shows the defaults to every caller.
- An unknown or wrong setting stops the start. The message names its place and never repeats what
  stands there.
- This is not masscan's own configuration, which goes to `-c` of a scan. The file's schema is
  [server-config.schema.json](../generated/server-config.schema.json).

## Who may ask

By default the service listens on `127.0.0.1:8642` and takes requests from programs on that machine. It
refuses a foreign `Host` (DNS rebinding) and a foreign `Origin` (other web pages). If the address is in
use, it says so and ends; it never takes another one.

Anything but loopback needs a token:

```sh
umask 077; openssl rand -hex 32 > masscand.token
masscand --api --mcp --listen 0.0.0.0:8642 --token-file masscand.token \
  --public-host scans.example.org --allow 10.20.0.0/16
```

Every request then carries `Authorization: Bearer ...`, MCP included. The page asks for the token and
keeps it in the tab's own storage until the tab closes. masscand speaks plain HTTP: put a proxy with TLS
in front of it, and name the proxy's host with `--public-host`. There is one token and no user accounts.
Whoever has it can do all the server allows.

A page of another web site is refused, whatever it sends. To let one in, name its site:

```sh
masscand --api --allow-origin https://scans.example.org
```

It is then a caller like any other: the same scope, limits and token. The whole site is let in, not one
page, so name only a site whose every page you trust. Your browser may ask you as well before a public
page reaches your machine.

## The right to send

Only masscan needs it. On Linux:

```sh
sudo setcap cap_net_raw,cap_net_admin+ep /usr/bin/masscan
```

`masscand system status` says under `worker` whether masscan would get the right from where it runs, and
what is missing. It can be withheld although the file has it: `NoNewPrivileges=yes` in a unit, or a
container without the capability.

On macOS the user needs access to `/dev/bpf*`, for example through Wireshark's ChmodBPF. Do not run
masscand as root.

`masscand system adapters` lists what masscan can see. `masscand system adapter-check` opens an
adapter and asks the gateway for its address, which is a packet, so it needs a scope.

masscan sends through the interface of the default route. For another network, give `adapter` and
`router-ip`. Banners need a source address the operating system does not use (`adapter-ip`), because
its kernel resets connections it did not open.

## Scripts

`--allow-scripts` lets callers send Lua for masscan to run. It runs with the server user's rights, so
leave it off unless you trust every caller. masscan needs the Lua 5.3 library for it.

## State

Jobs are kept under `--state-dir`, in folders only the server's user can read. `--keep-jobs` bounds
how many. Stopping, restarting and what a supervisor can ask: [service.md](service.md).

## When something is wrong

| You see | It means | Do |
|---|---|---|
| `[hint] build it with "make surfaces"` | masscan found no `masscand` | `make surfaces`, or put it on the `PATH` |
| `no --allow: only offline work runs` | no scope was given | start with `--allow` |
| `scope_denied`, with ranges | addresses outside the scope | narrow the scan, or let the operator widen the scope |
| `--listen ...: Address already in use` | another program has the address | stop it, or give another `--listen` |
| `belongs to a surface that is off` | the service runs without that surface | start it with the switch it names |
| `it is an option of a scan` | a scan's option on the command line of a service | send it with a request, or put it under `job-defaults` |
| `this server does not answer to that Host` | a name the server was not told | `--public-host NAME` |
| `requests from another origin are refused` | a page of a web site the server was not told | `--allow-origin ORIGIN` |
| `masscan may not open the adapter` | masscan lacks the right to send | [the right to send](#the-right-to-send) |
| `could not determine default interface` | no default route | give `adapter` and `router-ip` |
| a scan succeeds and finds nothing | often the wrong interface, or a firewall | `masscand system adapter-check`, then `show: closed` to see refusals |
| no banners | the kernel reset the connections | give a free address as `adapter-ip` |
| `masscan found no Lua 5.3 library` | scripts need it at run time | install `liblua5.3` |
| `masscan ... is too old for this server` | another masscan is first on the `PATH` | `--masscan PATH` |
| a job stays `queued` | `--max-jobs` are running | wait, cancel one, or raise the limit |
