---
schema: context/v1
id: ai.repo.knowledge.schemas
kind: context
title: Schemas of this repository's own kinds
description: JSON Schemas of the object kinds this repository adds to Majordomus.
status: active
scope: subtree
providers: ["*"]
audience: [human, agent]
composition: extend
order: 100
children:
  require_contract: false
---

# Schemas of this repository's own kinds

`../kinds.yaml` declares the kinds, and each names its schema here as
`<vendor>/<name>/<name>.v<N>.schema.json`. A change that an existing object would fail is a new
version beside the old one.
