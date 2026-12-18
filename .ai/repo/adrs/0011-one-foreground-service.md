---
schema: adr/v1
id: adr-0011
kind: adr
title: "masscan as a service is one foreground process that systemd keeps running"
status: proposed
date: 2026-12-18
tags:
  - surfaces
  - architecture
  - operations
related:
  - file:.ai/repo/adrs/0009-surfaces-are-derived-from-one-contract.md
  - rule:project.surfaces-are-derived
  - file:.ai/repo/surface/switches.yaml
  - file:rust/masscand/src/service.rs
  - file:rust/masscand/src/systemd.rs
  - file:src/main-surfaces.c
  - file:scripts/service.sh
provenance:
  origin: authored
  derived_from:
    - file:.ai/repo/surface/switches.yaml
    - file:rust/masscand/src/service.rs
---

# 11. masscan as a service is one foreground process that systemd keeps running

## Context

The surfaces of adr-0009 have to run for months without a terminal, be started by masscan itself, and
stop without leaving a scan behind. The process that listens on the network must not be the one that may
send raw packets.

## Decision

- `--api`, `--mcp` and `--webmcp` select what one process serves on one address. Any combination shares
  one engine, queue, policy and job store. A surface that is off has no route.
- Any of these words, anywhere on masscan's command line, makes `src/main-surfaces.c` replace the
  process by `masscand`. The process id, the signals and the exit status stay those of the process that
  was started.
- The service stays in the foreground. There is no `--daemon`, no fork and no PID file; systemd, a
  container or a terminal supervises it.
- Switches are in the contract with a role: a surface, a setting, or what one start does. Settings come
  from the command line, then from the file of `--server-config`, then from the contract's default. How a
  service starts is never an operation of that service.
- A scan's options and targets on the command line of a service are refused. A start never begins a
  scan. `job-defaults` may hold every scan option but targets and what can be a credential.
- The page has routes of its own, `/web/v1/`, so that `--webmcp` is complete without `--api`. They go to
  the same engine. They are made for the page, not walled off: the address, the token and the policy
  decide who may come in, on every surface alike.
- `--systemd-unit` prints the unit of exactly this start and writes nothing. `scripts/service.sh`
  installs it, and enabling stays with the operator.
- The unit is `Type=notify`. The server sends `READY=1` after it listens, which is what "active" means.
- On a stop the service refuses new scans, lets the running ones write down where they were, marks them
  `interrupted`, and ends within `--shutdown-timeout`. After that deadline it kills what is left.
  Nothing resumes by itself.
- The machine's unit runs as the account `masscand` without any capability. A copy of masscan that only
  this account may run has `cap_net_raw` and `cap_net_admin` in its file.

## Alternatives rejected

- A server per surface: three queues and three budgets, so three times the traffic the operator allowed.
- Double fork and a PID file: the supervisor then guesses which process it watches.
- Root, or ambient capabilities, for the server: it would give the right to send to the process that
  reads requests.
- `NoNewPrivileges=yes`, `DynamicUser=`, a system call filter: each of them silently takes the right to
  send away from the masscan the server starts, so every scan that transmits fails.
- `Type=exec`: the unit would be active before the address is bound.
- Socket activation: the service would have to start before it can say whether its settings are valid.
- Reload on SIGHUP: the policy is fixed when jobs are admitted. A restart is honest, and jobs survive it.

## Consequences

- The names masscan gives up are `--api`, `--mcp`, `--webmcp` and the four that go with them. None was an
  option of masscan. `--max-rate` is both masscan's alias of `--rate` and the service's ceiling; the
  command line it stands on decides, and a test keeps it the only such name.
- A browser on the same machine is a caller like any other: loopback is no permission. `Host` and
  `Origin` are checked on every route but `/healthz` and `/readyz`. The token is asked for wherever an
  operation is called; the page's files and the descriptions of the surfaces do without it.
- A change of `shutdown-timeout`, `state-dir`, `token-file`, the directory of `masscan`, or of `listen` to
  or from a port below 1024 or an address beyond loopback needs a new unit, because systemd acts on them
  too. The file's other settings need a restart only. A test compares this with the units themselves.
