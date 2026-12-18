---
# Derived by web/docs.mjs from this text and web/site/features.yaml.
title: "Run it as a service"
description: "One process serves what you choose, on one address, until it is told to stop. It stays in the foreground, so a terminal, systemd or a container can watch it. It starts no scan by itself."
features: [service]
operations: [scan.resume, system.status]
---

# Run it as a service

One process serves what you choose, on one address, until it is told to stop. It stays in the
foreground, so a terminal, systemd or a container can watch it. It starts no scan by itself.

## What it serves

```sh
masscan --api --mcp --webmcp --listen=127.0.0.1:8080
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
  `/web/v1/`. Those routes are for the page only. A program needs `--api`.
- A browser without WebMCP shows the same page, which says that the browser has no WebMCP.
- A surface that is off answers 404 and names the switch that turns it on.
- masscan hands its command line to `masscand` by replacing itself. The process you started is the one
  that serves, gets your signals and gives the exit status.

A scan's options and targets have no place on this command line. They belong to a request, or to
`job-defaults` in [the settings file](operate.md#a-settings-file).

## MCP without a server

An MCP client can start masscan for itself and speak over standard input and output:

```sh
masscan --mcp --mcp-transport=stdio
```

This serves the one client that started it. It goes with no other surface, no `--listen` and no token.
Only MCP is written to standard output. If a service already uses the same state directory, give one of
them another `--state-dir`, or let the client connect to the service at `/mcp`.

## Ask it how it is

| Request | Answer |
|---|---|
| `GET /healthz` | 200 while the process answers at all |
| `GET /readyz` | 200 when it can take work, 503 when not, with each check by name |
| `system.status`, on every surface | the surfaces, the address, the policy, the worker and what is missing |

`/healthz` and `/readyz` need no token and name no path and no network. `/readyz` is 503 when the state
directory cannot be written, when the service is stopping, or when `--masscan` names a masscan that does
not work. Whether masscan may send raw packets is shown apart, under `scans`: a service without that
right still plans, lists and converts. So a running service is no proof that a scan will work; run one.

`--check-server-config` says before the start what would be in effect and where each value came from. It
opens no address and creates nothing.

## Stopping

On SIGTERM or Ctrl+C the service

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
| 1 | stopped before every scan could write down where it was |
| 2, 3 | a setting is wrong or refused |
| 5 | the address or the state directory is in use |
| 6 | something it needs is missing |

## systemd

The service prints its own unit. Printing installs and starts nothing.

### For yourself

```sh
mkdir -p ~/.config/systemd/user
masscan --api --mcp --webmcp --systemd-unit=user > ~/.config/systemd/user/masscan.service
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
make -j4 && make surfaces
sudo make install install-surfaces install-service \
  SERVICE="--api --mcp --webmcp --allow 10.20.0.0/16"
sudo systemctl enable --now masscan.service
systemctl status masscan.service
journalctl -u masscan.service -f
```

It

1. creates the account `masscand`, which owns `/var/lib/masscand` and nothing else,
2. copies masscan to `/usr/libexec/masscan/masscan`, which only that account may run, and gives that
   copy `cap_net_raw` and `cap_net_admin`,
3. checks the settings, prints the unit, has `systemd-analyze verify` read it and puts it in place,
4. reloads systemd. Enabling and starting stay with you, as above.

Run it again after an update; it replaces what it installed. `sudo make uninstall-service` stops the
service and removes the unit and the copy. Your jobs stay in `/var/lib/masscand`, and the account with
them.

By hand it is the same with `--systemd-unit=system`:

```sh
masscan --api --mcp --webmcp --masscan=/usr/libexec/masscan/masscan --systemd-unit=system \
  | sudo tee /etc/systemd/system/masscan.service
```

### What is in the unit

- `Type=notify`: the unit is active when the service answers on its address.
- `Restart=on-failure`, with a limit. Refused settings are not tried again.
- `KillMode=mixed` and a stop timeout 10 seconds above `--shutdown-timeout`, so that systemd ends only
  what the service could not.
- The machine's unit runs as `masscand` without any capability. masscan takes its right from its own
  file, so `NoNewPrivileges=yes` would break every scan, and the unit says so.
- A token given with `--token-file` is handed over as a systemd credential. The unit holds its path,
  never the token. This needs systemd 250; without a token the unit works with older ones too.

Print the unit again after you change a setting. Settings in a `--server-config` file need only a
restart, except `shutdown-timeout`, which the unit's own timeout follows.

Both units, as this build prints them:
[for a user](../generated/masscan-user.service),
[for the machine](../generated/masscan-system.service).
