---
schema: feature/v1
id: banner-grabbing
kind: feature
title: Reads banners from open ports
short_title: Banners
headline: "Completes the connection and reports what the service says about itself."
summary: "Recognises common protocols from their first bytes, reads certificates, titles and versions, and checks for a few known vulnerabilities."
status: stable
weight: 30
domain: results
rules: [project.network-input-is-hostile, project.protocol-ids-are-append-only]
docs: [docs/masscan.md]
adrs: [adr-0003, adr-0007]
related: [randomized-scanning, output-formats]
---

## What it does

`--banners` opens connections with a TCP stack of its own. The manual lists the supported protocols; `--hello-*` and `--http-*` options change what is sent.

## What it does not do

It is not a full version scanner like nmap. Without a separate source address or a firewalled source port, the host kernel resets the connections.
