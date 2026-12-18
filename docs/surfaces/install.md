---
# Derived by web/docs.mjs from this text and web/site/features.yaml.
title: "Install"
description: "The short way builds both programs from source into ~/.local/bin, without an administrator:"
features: [separation]
---

# Install

The short way builds both programs from source into `~/.local/bin`, without an administrator:

```sh
curl -fsSL https://korczis.github.io/masscan/install.sh | sh
```

[`scripts/install.sh`](../../scripts/install.sh) needs git, make, a C compiler and Rust, says what is
missing and then changes nothing. Its first lines list the options: `--claude` and `--allow` connect
Claude Code ([agents.md](agents.md)), `--prefix` and `--ref` choose the place and the version, and
`--uninstall` takes it back. A masscan from a package may still be the one your shell starts, and it
answers `unknown config option: call`. The script says so when it finds one: `hash -r` makes the shell
look again, and `export PATH="$HOME/.local/bin:$PATH"` puts the new one first. It gives masscan no right to send; that is a decision of its own, at the
end of this page.

## By hand

masscan alone still needs only a C compiler. The surfaces need Rust 1.90 or newer as well; node is
needed only to change the web page or to run the browser tests.

```sh
git clone https://github.com/korczis/masscan
cd masscan
make -j4                # bin/masscan
make surfaces           # bin/masscand
```

`sudo make install install-surfaces` puts both into `/usr/bin`; `PREFIX` and `DESTDIR` work as usual.

masscand runs on Linux and macOS. It is not written for Windows, where masscan builds and works
without it.

Try it. Without `--allow`, nothing can be transmitted:

```sh
bin/masscan --api --mcp --webmcp        # then open http://127.0.0.1:8080
bin/masscan --call targets list 10.0.0.0/30 -p80,443 --limit 4
```

`--api`, `--mcp`, `--webmcp` and `--call` hand over to the `masscand` beside masscan or on the `PATH`.
`masscand` takes the same words itself, and `masscand <command>` is `masscan --call <command>`.

To keep it running, with systemd for yourself or for the machine: [service.md](service.md).

## On a host others can reach

Give masscan alone the right to send, and run masscand as a user of its own:
[operate.md](operate.md#the-right-to-send).
