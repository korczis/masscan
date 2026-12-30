---
# Derived by web/docs.mjs from this text and web/site/features.yaml.
title: "The page of the server"
description: "The server's page shows what scans found as a tree, and everything in it has an address of its own. Open http://127.0.0.1:8642/ while masscand --webmcp runs."
tags: [feature/tree, operation/scan.plan]
---

# The page of the server

The server's page shows what scans found as a tree, and everything in it has an address of its own.
Open `http://127.0.0.1:8642/` while `masscand --webmcp` runs.

| Page | Address | What it shows |
|---|---|---|
| Jobs | `#/jobs` | every network, its scans under it, their addresses under them |
| A network | `#/networks/10.0.0.0%2F24` | its addresses over its scans, and what the last scan changed |
| A scan | `#/jobs/` and its id | progress, addresses by port, events, files, the same call elsewhere |
| An address | `#/addresses/10.0.0.5` | its ports over the scans that could have asked it, and what they said |
| A port | `#/ports/tcp%2F22` | who has it open, in each network by the last complete scan that asked it |
| An operation, an option | `#/operations/scan.plan`, `#/options/rate` | its meaning, its form or type, and who has it |

A line opens in place with the arrow before its name. The name leads to the page, and so does a click
anywhere else on the line. What is open, filtered and sorted stands in the address, so a view can be
kept or sent to somebody who may use the same server.

The page of a network has a column for each scan, on a phone too: the scan is named once, with its label, and
the open ports of an address stand under it as bars that begin at one line, so they compare. Every other list has columns on a desk; on a phone the name
and the state of a line stand side by side, and what there is to say of it follows below.

<!-- begin screen network -->
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../figures/page-network-dark.png">
  <img alt="The page of a network: the open ports of each address side by side over four scans, and what the last scan changed" src="../figures/page-network-light.png" width="100%">
</picture>
<!-- end screen network -->

## What it says, and what it does not

- The figures of a network are those of its last complete scan, with its time. They are never a sum over
  scans, because each scan is another look at the same network.
- A pale mark says that no answer was recorded. It does not say that the port is closed.
- *What the last scan changed* compares the last complete scan with the one before it that asked a port in
  common, and only ports both of them asked. A port that one of them never asked is not called gone, and
  one that gave no open answer now is not called closed.
- A scan is complete when it ended by itself and covered its whole network. A cancelled scan, a shard and a
  resumed scan saw a part, so they are shown, and nothing is concluded from their silence.
- Text a host sent is shown as text. Nothing in it is followed.
- A page of an address or a network reads its last 8 scans, and at most 100,000 records of each. It says
  so when there is more.

These pages are for the person at the server. They stand behind its token and in the part of the address
after `#`, which a browser sends to nobody, so no search engine sees your network.

## How it is held to that

`web/src/tree.js` computes the tree, and nothing else does. `proofs/Tree.lean` is a model of it, of which
[Lean](https://lean-lang.org) proves that an open port counts once and none is lost, that a closed group is still
named, that an address is on the page opened for it, and that nothing is called opened or gone that both
scans did not ask. The proofs are about the model. To hold the code to it, `lake exe vectors` writes the
model's answers to 60 cases, and `tests/web/tree.test.mjs` asks the code for the same.

A walk in a real browser follows every link from the first page on, and fails for a line that leads
nowhere and a link that does not arrive. [verification.md](verification.md) has the results.

## The same from a script

[What changed](../../examples/scripts/what-changed.rhai) scans a network and compares it with the last
complete scan of it, on the server and in one request. See [scripting.md](scripting.md).
