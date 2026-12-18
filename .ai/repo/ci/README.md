---
schema: context/v1
id: ai.repo.ci
kind: context
title: CI model
description: The gates this repository really runs, as Majordomus reads them.
status: active
scope: subtree
providers: ["*"]
audience: [human, agent]
composition: extend
order: 100
children:
  require_contract: false
---

# CI model

`gates.yaml` declares the gates of `.github/workflows/unittests.yml`, and nothing that does not run
there. The sanitizer build is not a gate: it has known findings
(`../knowledge/curated/sanitizer-baseline.md`) and would fail every change. It becomes one when that
list is empty.
