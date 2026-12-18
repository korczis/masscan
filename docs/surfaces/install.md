# Install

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
bin/masscan --serve                     # then open http://127.0.0.1:8765
bin/masscan --call targets list 10.0.0.0/30 -p80,443 --limit 4
```

`masscan --serve`, `masscan --mcp` and `masscan --call` hand over to the `masscand` beside them or on
the `PATH`. `masscand serve`, `masscand mcp` and `masscand <command>` are the same thing said
directly.

## On a host others can reach

Give masscan alone the right to send, and run masscand as a user of its own:
[operate.md](operate.md#the-right-to-send).
