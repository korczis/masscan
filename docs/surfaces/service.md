---
# Derived by web/docs.mjs from this text and web/site/features.yaml.
title: "Run it as a service"
description: "One process serves what you choose, on one address, until it is told to stop. It stays in the foreground, so a terminal, systemd or a container can watch it. It starts no scan by itself."
tags: [feature/service, operation/scan.resume, operation/system.status]
---

# Run it as a service

One process serves what you choose, on one address, until it is told to stop. It stays in the
foreground, so a terminal, systemd or a container can watch it. It starts no scan by itself.

## What it serves

```sh
masscand --api --mcp --webmcp --listen=127.0.0.1:8642
```

| Switch | What you get |
|---|---|
| `--api` | `/api/v1/*`, `/openapi.json`, `/graphql`, Swagger UI at `/swagger`, GraphiQL at `/graphiql` |
| `--mcp` | MCP over Streamable HTTP at `/mcp` |
| `--webmcp` | the web page at `/`, which registers its tools with the browser through WebMCP |
| always | `/healthz` and `/readyz` |

- Any one, two or three of them work, in any order. They share one engine, one queue and one policy, so
  a second surface adds no second budget.
- `--webmcp` alone is complete: forms, jobs and results work through the page's own routes under
  `/web/v1/`. They are made for the page and may change with it, so a program should use `--api`. They
  are no smaller door: leaving out `--api` takes no right from anyone who can reach the service. The
  address, the token and the allowed network do that, and they hold here too.
- A browser without WebMCP shows the same page, which says that the browser has no WebMCP.
- A surface that is off answers 404 and names the switch that turns it on.
- masscan hands its command line to `masscand` by replacing itself. The process you started is the one
  that serves, gets your signals and gives the exit status.

A scan's options and targets have no place on this command line. They belong to a request, or to
`job-defaults` in [the settings file](operate.md#a-settings-file).

## MCP without a server

An MCP client can start masscan for itself and speak over standard input and output:

```sh
masscand --mcp --mcp-transport=stdio
```

This serves the one client that started it. It goes with no other surface, no `--listen` and no token.
Only MCP is written to standard output.

One masscand holds the usual state directory, and only that one transmits, so that one `--max-rate`
counts for all. Another one that starts meanwhile, for example in a second window, works beside it: it
says so on standard error, plans, lists and does offline work, and refuses a scan that would transmit.
The next holder takes over its jobs. So that every client can scan, run one service and let them
connect to it at `/mcp`. A second service is refused with the address of the first. A directory named
with `--state-dir` is never replaced by another, and has a budget of its own.

## Ask it how it is

| Request | Answer |
|---|---|
| `GET /healthz` | 200 while the process answers at all |
| `GET /readyz` | 200 when it can take work, 503 when not, with each check by name |
| `system.status`, on every surface | the surfaces, the address, the policy, the worker and what is missing |

`/healthz` and `/readyz` need no token, answer to any `Host`, and name no path and no network. `/readyz`
is 503 when the state directory cannot be written, when the service is stopping, or when the masscan
that `--masscan` names does not work or is gone. A masscan that was repaired is noticed at the next
start. Whether masscan may send raw packets is shown apart, under `scans`: a service without that right
still plans, lists and converts. So a running service is no proof that a scan will work; run one.

`--check-server-config` says before the start what would be in effect and where each value came from. It
opens no address and creates nothing.

## Stopping

On SIGTERM, on Ctrl+C or when its terminal closes (unless `nohup` started it), the service

1. refuses new scans with 503, and goes on answering questions,
2. interrupts the running scans and lets each write down where it was,
3. marks them, and those that were waiting, as `interrupted`,
4. ends with exit status 0.

`--shutdown-timeout` (10 seconds) bounds all of that. When it is over, or on a second signal, every
masscan that is left is killed and the exit status is 1. No scan outlives the service.

After a start, earlier jobs are there with their results. None of them runs again by itself.
`scan.resume` goes on with one that wrote down its place.

| Exit status | Meaning |
|---|---|
| 0 | stopped when asked |
| 1 | stopped before every scan could write down where it was, or the address is not there (yet) |
| 2, 3 | a setting is wrong or refused |
| 5 | the address or the state directory is in use |
| 6 | something it needs is missing |

## systemd

The service prints its own unit. Printing installs and starts nothing.

### For yourself

```sh
mkdir -p ~/.config/systemd/user
masscand --api --mcp --webmcp --systemd-unit=user > ~/.config/systemd/user/masscan.service
systemctl --user daemon-reload
systemctl --user enable --now masscan.service
systemctl --user status masscan.service
journalctl --user -u masscan.service -f
```

`loginctl enable-linger` keeps it running after you log out. A user's service can give masscan no right
to send; `/usr/bin/masscan` has to have it [from its file](operate.md#the-right-to-send).

### For the machine

`make install-service` does the whole installation. Say what may be scanned in `SERVICE`:

```sh
make -j4 && make surfaces                              # as yourself
sudo make install install-surfaces install-service \
  SERVICE="--api --mcp --webmcp --allow 10.20.0.0/16"
sudo systemctl enable --now masscan.service
systemctl status masscan.service
journalctl -u masscan.service -f
```

It

1. checks the settings, prints the unit and has `systemd-analyze verify` read it; what is refused here
   has changed nothing,
2. creates the account `masscand`, which owns its state directory and nothing else,
3. copies masscan to `/usr/libexec/masscan/masscan`, which only that account may run, and gives that
   copy `cap_net_raw` and `cap_net_admin`,
4. puts the unit in place and reloads systemd. Enabling and starting stay with you, as above.

Run it again after an update; it replaces what it installed. `sudo make uninstall-service` stops the
service and removes the unit and the copy. Your jobs stay in `/var/lib/masscand`, and the account with
them.

By hand it is the same with `--systemd-unit=system`:

```sh
masscand --api --mcp --webmcp --masscan=/usr/libexec/masscan/masscan --systemd-unit=system \
  | sudo tee /etc/systemd/system/masscan.service
```

### What is in the unit

- `Type=notify`: the unit is active when the service answers on its address.
- `Restart=on-failure`, every 5 seconds for at most 100. An address that comes up late is found that way.
  Refused settings are not tried again.
- `KillMode=mixed` and a stop timeout 10 seconds above `--shutdown-timeout`, so that systemd ends only
  what the service could not.
- The machine's unit runs as `masscand` without any capability. masscan takes its right from its own
  file, so `NoNewPrivileges=yes` would break every scan, and the unit says so.
- A token given with `--token-file` is handed over as a systemd credential. The unit holds its path,
  never the token. This needs systemd 250. Without a token 244 is enough.
- systemd creates and owns `/var/lib/masscand`. For another `--state-dir` the installer makes the
  directory if it is missing. It refuses one that belongs to somebody else, and a name with a double
  quote or a backslash.
- With a port below 1024 the unit gives the server the one right to use it.

What you say on the command line is written into the unit, so print it again after a change. What you
leave to the `--server-config` file needs only a restart. Some settings shape the unit wherever they
stand, because systemd acts on them too: `state-dir`, `token-file`, `shutdown-timeout`, the directory of
`masscan`, and a `listen` with a port below 1024 or an address that other machines reach. Print the unit
again after a change of these as well. `--check-server-config` marks a setting of the file that the
command line replaces with `instead-of`.

Both units, as this build prints them:
[for a user](../generated/masscan-user.service),
[for the machine](../generated/masscan-system.service).
