Suggestion generators, provider prompts and output decoding belong here.

OpenRouter needs an explicit `OPENROUTER_MODEL` (example: `openai/gpt-6-luna`). Set `OPENROUTER_EFFORT` to a [supported effort](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens) for that model to send `reasoning.effort`, or leave it blank or unset to omit the `reasoning` field. Unknown non-blank values fail before HTTP. `prices.ts` estimates cost at listed rates only when usable reported cost is absent and the usage can be priced.
