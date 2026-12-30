---
schema: feature/v1
id: scripts-and-filters
kind: feature
title: Runs scripts over every operation, and writes and explains packet filters
short_title: Scripts, packet filters, editor
headline: "One request does the work of many calls, and a filter keeps a busy link out of the scan."
summary: "Rhai scripts call every operation with their caller's rights; the server derives, compiles and runs BPF filters; the page has an editor for both."
status: draft
weight: 60
domain: surfaces
rules: [project.surfaces-are-derived, project.no-probe-without-authorization]
docs: [docs/surfaces/scripting.md, docs/surfaces/bpf.md, README.md]
adrs: [adr-0010]
related: [derived-surfaces]
---

## What it does

`script.run` runs a Rhai script whose functions are the server's operations. `bpf.derive` writes the filter that lets only a scan's answers through, and masscan applies it with libpcap. The page has an editor that checks, runs and follows both.

## What it does not do

A script has no file, network or clock of its own. The filter language is a stated part of tcpdump's. PF_RING does not apply `--bpf`.
