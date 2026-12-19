---
schema: feature/v1
id: randomized-scanning
kind: feature
title: Scans huge ranges in random order
short_title: Randomized scanning
headline: "Covers every chosen address and port once, in an order that spreads the load over the target networks."
summary: "Sends stateless probes for TCP, UDP, SCTP, ICMP, ARP and other IP protocols over IPv4 and IPv6 at a chosen rate."
status: stable
weight: 10
domain: scanning
rules: [project.no-probe-without-authorization, project.hot-path-stays-cheap]
docs: [docs/masscan.md]
adrs: [adr-0001, adr-0002, adr-0006]
related: [resumable-sharded-scans, banner-grabbing]
---

## What it does

`masscan -p80,U:53 <ranges> --rate <n>` sends probes in a shuffled order and accepts only replies that carry the right cookie. `--excludefile` removes ranges that must not be scanned.

## What it does not do

It does not resolve host names, and it has no default ports. A very large range is refused until an exclusion is given.
