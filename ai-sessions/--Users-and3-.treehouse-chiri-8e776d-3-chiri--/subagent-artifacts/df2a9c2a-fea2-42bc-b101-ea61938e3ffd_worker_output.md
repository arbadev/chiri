What this change does: ENG-11 lets each writer choose from a server-controlled model list. The server checks an explicit choice before calling the provider, and the pending bar names the model that answered rather than the one currently selected.

**Must fix — 1. A failed model-list request can silently spend on the wrong model.** `src/adapters/inbound/editor/suggestion/client.ts:14–33`

Static repro: choose the second model, reload, and return a single 503 from `GET /api/models` while leaving `POST /api/suggestions` healthy. The client never reads the saved choice, caches the failed lookup for the page’s lifetime, and omits `model` from every subsequent request. OpenRouter then uses the first offer (`src/adapters/outbound/suggestion/openrouter.ts:127`). The writer gets charged for a different model even though their choice is still offered. If the GET hangs instead, Submit waits with no feedback before even entering the generating state (`src/adapters/inbound/editor/suggestion/flow.ts:246–251`).

Cache successful lists only. Bound the lookup, and distinguish “could not check the saved choice” from “checked and the choice was removed.” On lookup failure, send the saved ID through the existing server validation or show a retryable failure without posting. Add a browser case with a saved second choice and a failed GET; assert no request silently selects the first model.

**Optional — 2. A configuration error is recorded as an unexpected failure.** `src/adapters/inbound/http/handler.ts:50–56`  
With a malformed offer list, POST a well-shaped explicit model ID. Listing fails before generation (`src/application/request-suggestion.ts:18`); the response correctly says `GeneratorMisconfigured`, but the usage log says `UnexpectedFailure`. Skip the pre-generation usage record or preserve the typed outcome so operators can distinguish bad configuration from a crash.

**Verdict: fix 1 first.** Read-only review; no tests, browser, server or paid calls were run.