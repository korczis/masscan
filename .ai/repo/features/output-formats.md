---
schema: feature/v1
id: output-formats
kind: feature
title: Writes results for other tools
short_title: Output formats
headline: "Saves results as text, XML, JSON or a compact binary file that converts to the others later."
summary: "Writes one of several formats while scanning, rotates files, and converts saved binary scans."
status: stable
weight: 40
domain: results
rules: [project.protocol-ids-are-append-only]
docs: [docs/masscan.md]
adrs: [adr-0007]
related: [banner-grabbing]
---

## What it does

`-oX`, `-oJ`, `-oD`, `-oG`, `-oL` and `-oB` choose the format. `--readscan <file>` reads a binary scan and writes any other format.

## What it does not do

The XML resembles nmap's but is not identical. One scan writes one file format at a time.
