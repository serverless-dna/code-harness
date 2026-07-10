---
id: "20260629-140643-adaptive-thinking-effort-goes-inside-output-config-with-beta"
title: "Adaptive thinking: effort goes inside output_config with beta header"
category: "architecture"
date: "2026-06-29T14:06:43.177469+00:00"
tags: ["bedrock", "thinking", "adaptive"]
---

## Decision

For adaptive thinking via the Bedrock Converse API, the correct `additionalModelRequestFields` structure is:

```json
{
  "thinking": { "type": "adaptive" },
  "anthropic_beta": ["effort-2025-11-24"],
  "output_config": { "effort": "high" }
}
```

- `effort` MUST be nested inside `output_config`, NOT at the top level
- The `anthropic_beta` header `"effort-2025-11-24"` is REQUIRED
- Valid effort values: "low", "medium", "high", "xhigh", "max"
- Adaptive thinking requires temperature=1

## Rationale

Putting `effort` at the top level produces: "effort: Extra inputs are not permitted". The Anthropic model validates the request fields strictly and `effort` is only recognized inside `output_config`.

## Context

- This corrects the earlier assumption that `effort` was a sibling of `thinking`
- The Python example `additional_request_fields={"thinking": {"type": "adaptive"}, "effort": "high"}` was either incorrect or worked with a different API version/endpoint
- Confirmed via Anthropic SDK source (anthropic-sdk-python) and AWS docs for Bedrock InvokeModel API