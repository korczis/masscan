---
schema: feature/v1
id: derived-surfaces
kind: feature
title: Serves every function over HTTP, MCP, WebMCP and GraphQL
short_title: API, MCP, WebMCP, GraphQL
headline: "Gives programs, agents and browsers everything the command line can do, inside limits the operator sets."
summary: "A server derives an HTTP API, MCP and WebMCP tools, GraphQL, a web page and a command line from one contract and runs masscan behind them."
status: draft
weight: 50
domain: surfaces
rules: [project.surfaces-are-derived, project.no-probe-without-authorization]
docs: [docs/surfaces/README.md, docs/surfaces/service.md, docs/surfaces/fork.md, README.md]
adrs: [adr-0009, adr-0011]
related: [output-formats, resumable-sharded-scans]
---

## What it does

`masscan --api --mcp --webmcp`, any of the three, runs one service on one address, and `--systemd-unit` prints the systemd unit that keeps it running. `masscan --mcp --mcp-transport=stdio` is an MCP server on standard streams. Scans run as jobs that can be streamed, cancelled and resumed. The server has Swagger UI at `/swagger` and GraphiQL at `/graphiql`.

https://korczis.github.io/masscan/ has a page for every operation, option and test suite, built from the same contract.

## What it does not do

It has one token and no user accounts, and no TLS of its own. It does not run on Windows.
