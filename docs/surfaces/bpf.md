---
# Derived by web/docs.mjs from this text and web/site/features.yaml.
title: "Packet filters"
description: "A packet filter is a small program the kernel runs on every packet before anyone else sees it. A scan on a busy link spends most of its receiving on packets that are no answer to it, and a filter drops them where that is cheapest."
tags: [feature/packet-filters, feature/editor, operation/bpf.compile, operation/bpf.run, operation/bpf.derive, operation/bpf.language]
---

# Packet filters

A packet filter is a small program the kernel runs on every packet before anyone else sees it. A scan
on a busy link spends most of its receiving on packets that are no answer to it, and a filter drops
them where that is cheapest.

masscan has an option for it, `--bpf`, but it was read and then ignored unless PF_RING was used. This
fork applies it with libpcap, and the server can write, check and explain the filter.

## Let the server write it

`bpf.derive` takes the same options as a scan and answers with the filter that lets its answers through:

```sh
masscand bpf derive 10.20.0.0/24 -p80,443 --adapter-port 61000
```

Start a server that may scan your network, and give the `expression` to the scan as the option `bpf`:

```sh
masscand --api --mcp --webmcp --allow 10.20.0.0/24
```

```sh
masscand scan run 10.20.0.0/24 -p80,443 --adapter-port 61000 --server http://127.0.0.1:8642 \
  --bpf 'arp or icmp or icmp6 or (((tcp src port 80 or tcp src port 443) and (dst port 61000)) and (src net 10.20.0.0/24))'
```

A derived filter may pass too much, never too little, and its `notes` say what else passes:

- ARP and ICMP always do. masscan finds its router with the one, and routers report errors with the other.
- Without `adapter-port` the source port of the scan is not known in advance, so answers to any port pass.
- More than 32 ranges of ports, or more than 32 blocks of addresses, pass as a whole. A long filter would
  cost more than it saves.
- With `vlan` every IP packet passes: the tag moves the fields a narrower filter would read.

A filter can only take answers away. It never widens a scan: the scope is judged from the targets, as
for every scan.

## Check it, read it, try it

| Operation | Answers |
|---|---|
| `bpf.compile` | the program: each instruction in words, where it goes on, and the part of the expression it came from, which the two verdicts at the end do not have; also as bytecode for `iptables -m bpf` |
| `bpf.run` | which packets of a pcap file pass, how many steps each took, and with `trace` the way of one packet, register by register |
| `bpf.derive` | the filter that fits a scan |
| `bpf.language` | every word an expression can use, for an editor or an agent |

None of them opens an adapter or captures anything. A mistake is refused with its place:

```sh
curl -sS http://127.0.0.1:8642/api/v1/bpf/compile -H 'content-type: application/json' \
  -d '{"expression": "tcp prot 80"}'      # 1:5: this does not continue the filter
```

The page has an [editor](scripting.md#the-editor) for filters that draws the program as a graph and
walks a packet through it.

## The language

It is the language of `tcpdump`, as far as a scan's answers need it:

- `host`, `net`, `port`, `portrange`, `proto` with `src`, `dst`, `src or dst`, `src and dst`;
- `ip`, `ip6`, `arp`, `rarp`, `tcp`, `udp`, `sctp`, `icmp`, `icmp6`, `igmp`, `esp`, `ah`, `pim`, `vrrp`,
  and `ether host`, `ether proto`;
- `less`, `greater`, `len`, and bytes of a header with arithmetic: `tcp[tcpflags] & tcp-syn != 0`;
- `and`, `or`, `not` and parentheses. `and` and `or` bind alike, from the left, as in tcpdump.

Words it does not have, such as `vlan` or `gateway`, are refused by name and never read as something
else. Host names and service names are not looked up: write addresses and numbers.

libpcap compiles the filter of a real scan itself, so `--bpf` on masscan's own command line takes all of
tcpdump's language.

## How it is known to be right

`tests/fixtures/filters.mjs` asks the real libpcap for its program of every expression in the list. A
test runs both programs over the same 8 000 packets, with header options, fragments, IPv6 and cut-off
packets among them, and wants the same verdict each time. Another test sends every possible answer of a
scan through the filter derived for it and allows none to be lost.

One difference is left. A load from beyond the end of a packet drops it, and the two compilers may load
in a different order, so a packet cut off in the middle of a header can get another verdict when an
expression mixes `not` with headers that packet does not have.

## Limits

- The filter needs libpcap. With PF_RING masscan says that it is not applied.
- libpcap may hand over a few packets that arrived before the filter was set. masscan checks every
  answer itself, so they cost time and change no result.
- A filter that no packet can pass, such as `tcp && udp`, compiles here. libpcap refuses it, so a scan
  with it does not start.
- `bpf.run` reads pcap files of Ethernet and raw IP packets, not pcapng.
