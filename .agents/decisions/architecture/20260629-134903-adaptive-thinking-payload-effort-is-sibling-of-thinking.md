---
id: "20260629-134903-adaptive-thinking-payload-effort-is-sibling-of-thinking"
title: "Adaptive thinking payload: effort is sibling of thinking"
category: "architecture"
date: "2026-06-29T13:49:03.059482+00:00"
tags: ["bedrock", "thinking", "adaptive"]
---

## Decision

For adaptive thinking with Bedrock Converse API (Claude 4.6+ / Opus 4.8), the `additionalRequestFields` structure is:

```json
{
  "thinking": { "type": "adaptive" },
  "effort": "high"
}
```

`effort` is a **sibling** of `thinking`, NOT nested inside it.

## Rationale

User confirmed this is the correct API shape. An earlier attempt with `effort` inside `thinking` produced: `effort: Extra inputs are not permitted` — however user clarified that error was not caused by the sibling structure and the sibling form is correct.

## Context

This maps to Bedrock's `additionalModelRequestFields` via Strands SDK's `additionalRequestFields` config on `BedrockModel`.