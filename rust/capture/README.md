# masscan-capture

The one program of masscan's packet runtime that opens a network interface
([adr-0012](../../.ai/repo/adrs/0012-a-passive-packet-runtime-beside-the-scanner.md)). It reads through
libpcap and writes what it reads to standard output. It has no function that sends: no binding of
libpcap's sending functions exists, and a test checks the source, the list of bound symbols and the
built program for them. The server starts it and reads its output with `capture::frames::Reader`,
the same reader it uses for files, so the server needs no right of its own.

```text
masscan-capture --list
masscan-capture (--interface NAME | --read FILE) [--filter EXPR] [--snaplen N] [--buffer BYTES]
  [--promiscuous] [--direction in|out|both] [--latency MS | --immediate] [--seconds N]
  [--precision micro|nano]
```

- `--list` prints the interfaces as JSON: `name`, `description`, `up`, `loopback`. Addresses are
  left out on purpose.
- `--interface NAME` opens that interface and no other. A name that `pcap_findalldevs` does not
  list is refused with exit code 4 before anything is opened.
- `--read FILE` opens a recorded file through libpcap (`-` is standard input). Everything except
  opening an interface can be tested this way, without any right.
- It reads until SIGTERM or SIGINT, the end of the file, `--seconds`, a closed standard output, or
  an error.

libpcap is loaded when the program starts: `libpcap.A.dylib`, `libpcap.dylib`, `libpcap.so.1`,
`libpcap.so`, `libpcap.so.0.8`, the names masscan's `src/stub-pcap.c` tries, or the file named in
`MASSCAN_LIBPCAP`. It needs libpcap 1.5 or newer, for the time stamp precision functions.

## Filters

A filter is compiled by `pcap_compile` for the link type of the opened handle, with the optimizer
on and `PCAP_NETMASK_UNKNOWN`. So `ip broadcast` is refused, because it needs a netmask. A program
of more than 4096 instructions is refused.

libpcap resolves host, network, port and protocol names while it compiles, and a lookup can send a
DNS query. So before `pcap_compile` runs, a check of the program's own (`capture::filter::check`)
takes only the keywords of pcap-filter(7) and words written in digits: numbers, IPv4 and IPv6
addresses and networks, MAC addresses, `N:N` between brackets and `N-N` after `portrange`. Write
`tcp port 80`, not `tcp port http`, and `ip proto 89`, not `ip proto ospf`. `gateway` is refused
because it looks its host up. `geneve`, `ifindex` and `vxlan` are refused because an older libpcap
reads them as names.

## Output, version 1

First, one line of JSON (`capture::frames::Header`, schema `masscan.capture/v1`). It gives the
interface or file, the link type number and name, the requested and effective snaplen, the
requested buffer, promiscuous mode requested and effective, direction, latency, the requested and
effective precision, the filter and the length of its program, the libpcap version, and what the
backend tells and does not tell. It ends with `unsupported`, the settings that could not be
honoured. A setting that decides what is read (the interface, the filter, the direction) is never
listed there: if it can not be honoured, the program ends with an error.

Then records, little-endian, each a multiple of 8 bytes. A record starts with its type (u8) and 7
zero bytes.

| Type | Body |
| --- | --- |
| 1, packet | time in ns since 1970 (u64), bytes captured (u32), bytes on the wire (u32), the bytes, zeros to a multiple of 8 |
| 2, loss | received, dropped by the kernel, dropped by the interface (u64 each); `u64::MAX` when the backend does not count it. Sent at least once a second and at the end |
| 3, end | reason (u8: 1 signal, 2 seconds, 3 end of file, 4 interface gone, 5 error), 7 zero bytes, text length (u32), the text, zeros to a multiple of 8 |

Each packet is copied out of libpcap's buffer before the next read. A batch of up to 512 packets
is written as one block, or less when a read times out. If the reader of the output blocks, the
program blocks too. libpcap's buffer and the kernel's then fill up, and the packets the kernel
drops are counted in `pcap_stats`, so the next loss record shows them. The counters of libpcap are
32 bits wide; their wraps are added up.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | done: a signal, `--seconds`, the end of a file, or a closed standard output |
| 1 | anything else, among them an interface that went away while it was read |
| 2 | wrong use |
| 3 | no permission |
| 4 | no such interface |
| 5 | filter refused |
| 6 | libpcap missing |

An error is one line of JSON on standard error: `{"error": {"code": …, "message": …}}`.

## Rights

It never needs root, and it should not be run as root.

- **macOS**: reading needs read access to `/dev/bpf*`. Either the ChmodBPF launch daemon that
  Wireshark ships gives it to the group `access_bpf`, or an administrator adds the user to that
  group.
- **Linux**: it needs the capability `cap_net_raw`, and `cap_net_admin` for `--promiscuous`. An
  administrator gives them once with `setcap cap_net_raw,cap_net_admin+ep masscan-capture`, or
  with `AmbientCapabilities=CAP_NET_RAW CAP_NET_ADMIN` in the systemd unit that starts the server.

Without the right, it exits with 3, and its message gives the advice for the system it runs on.
`--list` needs no right. On macOS, libpcap's listing may briefly bind a BPF device to each
interface to see whether it can be opened. It reads nothing.

## What the packets are, and what they are not

- **Checksums.** With checksum offload, a host's outgoing packets are captured before the NIC
  fills in their checksums, so a TCP or UDP checksum of a sent packet often looks wrong. That is
  not a fault on the wire.
- **VLAN tags.** On Linux the kernel takes the 802.1Q tag out of the frame (VLAN offload), and
  libpcap puts it back from the packet's metadata. A filter with `vlan` works on what libpcap
  shows, not on the frame as it was on the wire.
- **Merged packets.** With GRO or LRO, the kernel merges consecutive TCP segments before the
  capture sees them. One record can then hold several frames of the wire, and its wire length is
  more than an MTU. The wire length is what the backend reports, not a measurement of one frame.
  Turn GRO and LRO off (`ethtool -K IF gro off lro off`) when single frames matter.
- **Link types.** Packets keep the link type of the interface, which the header names: Ethernet
  (`EN10MB`, 1), raw IP (`RAW`, 12 on Linux and macOS), loopback (`NULL`, 0, on macOS `lo0`),
  `LINUX_SLL` (113) and `LINUX_SLL2` (276) for Linux's `any`, and others. Nothing assumes Ethernet.
- **`--immediate`** hands every packet out as it arrives. It costs a wakeup, a system call and a
  small write per packet instead of per buffer, so under load it uses far more CPU and drops
  sooner than `--latency`. Without it, packets wait up to `--latency` ms (default 100, at most
  1000) and come in batches. With it, the program still wakes up every 100 ms to see a signal and
  to write loss.
- **Rings are not zero copy.** On Linux, libpcap reads from a ring that the kernel maps into the
  process (TPACKET). The kernel has already copied each packet into that ring, and this program
  copies it again into its block, then into the pipe to the server. Mapped rings save system
  calls, not copies. Which TPACKET version a handle uses is not reported by libpcap. The header
  says only what the version string of libpcap tells, and claims nothing about TPACKET_V3.
- **Direction.** `--direction` is set with `pcap_setdirection`. A backend that can not set it, a
  recorded file among them, ends the program with an error instead of reading both ways.
- **Loss counters.** On Linux, libpcap reports received, kernel drops and interface drops. BPF on
  macOS counts no interface drops, so that counter is `u64::MAX`. A recorded file has no counters.

## Tests

`cargo test -p masscan-capture` runs everything without opening an interface. The tests drive
every libpcap error through a fake (`tests/common`, `tests/run.rs`). They test the real libpcap
through `--read` with files the tests write (`tests/binary.rs`), and on a handle of `nosuch0` that
never activates (`tests/real.rs`). `tests/capture/live.test.mjs` captures on a real interface and
runs only when `CAPTURE_IF` names one; it belongs to a job that runs in a network namespace.
