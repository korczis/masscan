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

`gates.yaml` declares the gates of `.github/workflows/unittests.yml` and
`.github/workflows/surfaces.yml`, and nothing that does not run there. The gate `sanitize` builds masscan with AddressSanitizer and UndefinedBehaviorSanitizer and
stops at the first finding; there is no list of accepted ones.
