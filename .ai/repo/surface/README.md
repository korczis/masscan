---
schema: context/v1
id: ai.repo.surface
kind: context
title: The contract of the surfaces
description: The one description of every option, operation and operator switch; the HTTP, MCP, WebMCP, GraphQL and command-line surfaces and the public site are derived from it.
status: active
scope: subtree
providers: ["*"]
audience: [human, agent]
composition: extend
order: 100
---

# The contract of the surfaces

| File | Holds | Served by Majordomus as |
|---|---|---|
| `options.yaml` | every name masscan's command line and configuration file parse, and how each is reached | `masscan-option` |
| `operations.yaml` | every operation: route, effect, mode, input, output, example | `masscan-operation` |
| `switches.yaml` | what a service serves, how it starts and what it may do; no caller can set it | `masscan-switch` |
| `functions.yaml` | the public C functions the command line never reaches, each with the reason and, when it holds on one system only, its platform | - |

`rust/masscand` embeds the first three. The routes, OpenAPI, MCP tools and resources, WebMCP tools,
GraphQL schema, command line, web forms, `docs/generated/` and the public site come from them, so a change starts here and nowhere
else. Their schemas are in `../knowledge/schemas/masscan/`.

After a change:

```sh
masscand closure              # the names agree with src/main-conf.c and src/main-surfaces.c
masscand generate             # rewrites docs/generated/; --check refuses stale files
node --test tests/surfaces/functions.test.mjs    # functions.yaml agrees with the linker
```

The workflow is `../workflows/change-a-surface.md`.

The YAML is block style with unquoted keys, and a definition is named with `ref: X`: Majordomus
reads the files with a smaller parser that knows neither flow maps nor quoted keys.
