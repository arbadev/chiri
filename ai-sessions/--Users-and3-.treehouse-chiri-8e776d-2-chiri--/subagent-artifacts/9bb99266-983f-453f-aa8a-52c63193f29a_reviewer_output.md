## Verdict

**One blocker: OpenRouter can reject the document for moderation, but the app tells the writer to check their credentials.** A generic permission-denied 403 correctly maps to `GeneratorMisconfigured`. OpenRouter also documents a distinguishable 403 with `error.metadata.reasons` and `flagged_input`. That is a content refusal, not a configuration fault: it should return `GeneratorRefused` (422), not 503 (`SPEC.md` §4.7; `src/adapters/inbound/http/contract.ts:10–14`).

## Inline annotation and revision

> `case 400: case 401: case 402: case 403: case 404: return new GeneratorMisconfigured();`

**[W1]** `src/adapters/outbound/suggestion/openrouter.ts:13,28,50–62` discards the body on HTTP 403 and retains only the error code inside HTTP 200. Neither path can distinguish moderation from permissions. Recognize the documented moderation metadata on both paths, retain the generic 403 fallback, and add paired fixtures. Do not copy the flagged text or provider diagnostic into failures or logs.

**Other checks:** The request uses strict structured output, restricts routing, and refuses redirects. The shared contract exercises injected transport; the sentinel test checks failures, route bodies, and logs (`tests/adapters/suggestion/openrouter.test.ts:27–52,103–114`). The public catalog lists the example model with structured-output support. I did not rerun the reported gate or make a generation call; `ai:check` remains deferred to AI-2.

## Sources

- [OpenRouter error codes and moderation metadata](https://github.com/OpenRouterTeam/docs/blob/main/api_reference/errors-and-debugging.mdx#moderation-errors)
- [OpenRouter public model catalog](https://openrouter.ai/api/v1/models)