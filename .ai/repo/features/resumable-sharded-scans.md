---
schema: feature/v1
id: resumable-sharded-scans
kind: feature
title: Pauses, resumes and splits a scan
short_title: Resume and shards
headline: "A scan can be stopped and continued later, or divided between machines, without repeating targets."
summary: "Saves the position and settings on interrupt, continues from them, and gives each shard its own part of the same order."
status: stable
weight: 20
domain: scanning
rules: [project.configuration-round-trips]
docs: [docs/masscan.md]
adrs: [adr-0001]
related: [randomized-scanning]
---

## What it does

Interrupting a scan writes `paused.conf`, and `--resume paused.conf` continues it. `--shard 1/3 --seed <n>` runs the first of three parts.

## What it does not do

Shards do not coordinate: every machine must be given the same seed, targets, ports and exclusions.
