---
schema: context/v1
id: ai.repo.workflows
kind: context
title: Workflows
description: The multi-step processes a worker follows here, and when each applies.
status: active
scope: subtree
providers: ["*"]
audience: [human, agent]
composition: extend
order: 100
---

# Workflows

Multi-step processes a worker follows in this repository. Each is a sequence of commands
and the facts that make each step correct, not a rule: the rules live under `../rules/`
and the workflows show when to apply them.

| workflow | when |
|---|---|
| [`task-lifecycle.md`](task-lifecycle.md) | every session: start, orient, checkpoint, check, hand over or finish |
| [`plan.md`](plan.md) | the repository has a plan under `../project/` and work is taken from it |
| [`continuity.md`](continuity.md) | resuming after a session ended, or leaving work for one that has not begun |
| [`verify-a-change.md`](verify-a-change.md) | before saying a change to `src/` works |
| [`add-a-banner-protocol.md`](add-a-banner-protocol.md) | teaching masscan a new TCP or UDP protocol |
| [`add-an-output-format.md`](add-an-output-format.md) | adding a result format |
| [`change-a-surface.md`](change-a-surface.md) | changing an option, an operation, the server or its page |
