
📊 [ACP] acp_status result:
[acp-status]
UNCOMPRESSED — 64.9K | 202 visible messages

Sorted by time

  m00001–m00473  (202 msgs, 64.9K (321/msg)) read
[/acp-status]


📊 [ACP] acp_status result:
[acp-status]
UNCOMPRESSED — 64.9K | 202 msgs
Sorted by size

  m00376 (5.3K) bash
  m00394 (3.5K) bash
  m00323 (2.4K) bash
  m00350 (2.3K) read
  m00325 (2.1K) bash
  m00473 (1.6K) bash
  m00421 (1.6K) bash
  m00351 (1.4K) read
  m00349 (1.2K) read
  m00174 (1.2K) bash
  m00403 (1.2K) read
  m00322 (1.2K) read
  m00381 (1.0K) read
  m00320 (963) read
  m00348 (914) read
  m00326 (908) grep
  m00353 (893) read
  m00352 (845) read
  m00203 (807) read
  m00429 (807) read
  m00406 (760) read
  m00402 (757) bash
  m00347 (755) read
  m00419 (745) read
  m00366 (717) read
  m00391 (711) read
  m00176 (703) read
  m00159 (694) grep

28 of 202 shown.
[/acp-status]

**The Claude request at `7fed06b` is compatible with `@anthropic-ai/sdk` 1.15.0. Keep `claude-opus-5-5` at `low` for now.** The audit found two incorrect failure reports, not a reason to change models, enable streaming, or add retries.

All links below were checked **2026-12-01**. I used the [Context7 TypeScript SDK reference](https://context7.com/anthropics/anthropic-sdk-typescript/llms.txt?tokens=2500&topic=structured+outputs+jsonSchemaOutputFormat+output_config), Anthropic’s documentation, and the installed source. `package.json:21` and `node_modules/@anthropic-ai/sdk/package.json:2–3` both say `1.15.0`; the relevant source also matches Anthropic’s [`sdk-v1.15.0` tag](https://raw.githubusercontent.com/anthropics/anthropic-sdk-typescript/sdk-v1.15.0/src/client.ts). Repository line references are for the requested commit, not the subsequently advanced branch.

### Smallest changes and tests

| Finding | Smallest change |
|---|---|
| **HTTP 402 is reported as an outage.** `src/adapters/outbound/suggestion/claude.ts:20–25` falls through to `GeneratorUnavailable`. Anthropic defines 402 as a [billing/payment error](https://platform.claude.com/docs/en/api/errors); the installed SDK has `PaymentRequiredError` in `src/core/error.ts:190,278–283` and exposes it in `src/client.ts:2250`. | Add `Anthropic.PaymentRequiredError` to the existing misconfiguration branch, matching OpenRouter. Add one mocked 402 to `tests/adapters/suggestion/claude.test.ts:86–92`; expect `GeneratorMisconfigured`, not provider text. |
| **The CLI invents a serving model when no Message arrives.** `scripts/ai-check.ts:52–53` substitutes the configured Claude model on HTTP/configuration failure. The [error envelope](https://platform.claude.com/docs/en/api/errors#error-shapes) is not a Message. When a Message does arrive, the [serving model](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback#server-side-fallback) can differ from the requested model. | Return `model: undefined` on that failure path for both providers. In `tests/adapters/suggestion/ai-check.test.ts:64–80`, add a mocked Claude HTTP failure expecting `model=unavailable input_tokens=n/a output_tokens=n/a`. Keep reporting returned metadata on a 200 refusal. |
| **The counters are valid, but not a whole-request cost total.** `src/adapters/outbound/suggestion/claude.ts:63–67` copies only top-level `input_tokens` and `output_tokens`. Those are the serving attempt’s fields; other attempts are in `usage.iterations`, and cached input has separate counters. [Fallback billing](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback#billing-and-rate-limits) · [Messages usage](https://platform.claude.com/docs/en/api/messages/create). | Clarify `docs/live-checks.md:25–31`, not the CLI format. In `tests/adapters/suggestion/claude.test.ts:94–103`, use a valid fallback boundary and distinct declined/serving iteration counts; assert the CLI-facing result contains only the serving counters. Don’t sum tokens across models. |
| **The baseline decoder can accept a replacement too long to refine.** `src/adapters/outbound/suggestion/draft.ts:15–20` accepts any replacement string; `src/domain/model.ts:23` limits a history replacement to 100,000. A provider token limit is not a character limit, and wire `maxLength` is [unsupported](https://platform.claude.com/docs/en/build-with-claude/structured-outputs#json-schema-limitations). | Enforce the existing history limit **locally** after decoding, without changing the wire schema or truncating Markdown. Test 100,000 accepted, 100,001 rejected. This finding is specific to `7fed06b`; check later branch work before duplicating it. |

### Request and response verification

Installed paths below are relative to `node_modules/@anthropic-ai/sdk/src/`. `M` means `resources/messages/messages.ts`; `B` means `resources/beta/messages/messages.ts`.

| Element | Verified behavior |
|---|---|
| **Interactive defaults and limits** | `src/adapters/outbound/suggestion/claude.ts:10–17,53–55`: Opus 5.5, explicit `low`, 16,000 output tokens, 60,000 ms. The model supports all five configured effort levels; its **API default is `medium`**, not `low`. Its limits are 1M context / 128K output. Adaptive thinking is always on and consumes the output budget even if invisible. Anthropic recommends starting at 64K for `xhigh`/`max`; with Chiri’s fixed cap those overrides can truncate. Sonnet 5.5 is a faster comparison candidate, not a proven better default. App input caps are separate: 100,000 document length, 20,000 target, 1–500 instruction, five history turns (`src/domain/limits.ts:1–5`). Installed: `M:5280–5316,7633–7648`. [Models](https://platform.claude.com/docs/en/models/overview) · [Effort](https://platform.claude.com/docs/en/build-with-claude/effort) · [Opus migration](https://platform.claude.com/docs/en/models/opus-5-5/migration-guide) |
| **Endpoint, auth, workspace, version** | `claude.ts:12–14,48–51`: server-side explicit key, fixed origin, redirects rejected, SDK logging and SDK spans off. Both paths POST JSON to `/v1/messages`. The SDK sends `Authorization: Bearer …`, not legacy `x-api-key`, and `anthropic-version: 2026-10-21`. An org-scoped key must select a workspace; a workspace-scoped key may omit it or name its own. Missing required/malformed ID → 400; inaccessible workspace → 404. Chiri’s printable-ASCII check is transport validation, not proof of access. The SDK also honors administrator-supplied `ANTHROPIC_CUSTOM_HEADERS`; explicit credentials do not disable that override. Installed: `client.ts:1063–1089,1106–1143,1438–1442,2146–2162`; `internal/request-options.ts:156–163`; `internal/tracing.ts:174–188`. Add version and JSON content-type assertions to the existing request test, not hand-built headers. [API overview](https://platform.claude.com/docs/en/api/overview) · [Workspace selection](https://platform.claude.com/docs/en/manage-claude/api-keys#select-a-workspace) · [Versioning](https://platform.claude.com/docs/en/api/versioning) · [SDK telemetry](https://platform.claude.com/docs/en/manage-claude/opentelemetry/sdk) |
| **Body and schema** | `claude.ts:53–59` sends top-level `system`, one `user` string, `model`, `max_tokens`, and `output_config.{effort,format}`. No sampling fields: this API version returns 400 for `temperature`, `top_p`, or `top_k` on **every** model. `format: {type:"json_schema", schema}` needs no structured-output beta or `strict` tool flag. `tests/adapters/suggestion/draft.test.ts:9–13` verifies a closed object, both strings required, `additionalProperties:false`. The API rejects raw `minLength`/`maxLength`, numeric bounds, arbitrary-key objects, recursion and `oneOf`; only a subset of regex is supported. Keep rationale trimming, nonblank validation and the 200-character limit local. Installed: `M:5010–5016,5303–5316,7659–7667,7721–7729,7764,7819`. [Create Message](https://platform.claude.com/docs/en/api/messages/create) · [Schema restrictions](https://platform.claude.com/docs/en/build-with-claude/structured-outputs#json-schema-limitations) · [Version changes](https://platform.claude.com/docs/en/api/versioning) |
| **Refusal fallback** | `claude.ts:56–59`: Chiri defaults **on**; Anthropic defaults to **opt-in**. `beta.messages.create` moves `betas` into `anthropic-beta: server-side-fallback-2026-07-01` and sends `fallbacks:"default"` in the body. `off` uses stable `messages.create`, with neither field nor header. June’s beta accepts only an explicit list. This feature is for eligible classifier declines, **not** 429/5xx failover; it is supported on direct Claude and Anthropic-managed Google Cloud, not Message Batches. No fallback is guaranteed; Haiku 5.5 with `"default"` runs alone. The July format is inherited; effort can fall back to a supported model default. Installed: `B:123–184,5485–5506,5575–5585`; `lib/internal/beta-messages-request.ts:18–27`; `resources/beta/beta.ts:1207–1208`. [Fallback contract and support](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback#server-side-fallback) |
| **Timeout, cancellation, retries** | SDK defaults are ten minutes and two retries. Chiri explicitly supplies the timeout and `maxRetries:0`. This bypasses the SDK’s long-nonstreaming preflight; it does **not** promise completion in 60 seconds. The fetch timer ends at headers, so retaining the Effect deadline through body parsing matters. `tests/adapters/suggestion/claude.test.ts:106–127` covers stalled-body abort, one fetch and caller cancellation. A server-side fallback can still run inside that one HTTP request. Installed: `M:354–377`; `client.ts:1106–1125,1731–1748,1778–1782,1867–1914,1999–2016,2075–2087`. [SDK long requests](https://platform.claude.com/docs/en/cli-sdks-libraries/sdks/typescript#long-requests) · [Retries](https://platform.claude.com/docs/en/api/errors#retries) |
| **Stops, errors, metadata** | `claude.ts:20–36,63–67`: a 200 `refusal` is checked before content. Only `end_turn` with decodable text succeeds. Ignoring thinking/fallback blocks is correct; nonstreaming fallback omits the declined partial text. `max_tokens` and `model_context_window_exceeded` are truncations even if the text looks valid; tool/pause/stop-sequence, beta compaction, null or unknown stops do not constitute an edit. Add `model_context_window_exceeded` with otherwise-valid text to the existing negative table. Malformed JSON → invalid output; 400/401/403/404 → misconfigured; 429 → rate-limited; network/timeout/5xx including 529 → unavailable. Some 429s are spend caps, not short waits. Keep exceptions, raw content and refusal details out of reports. Installed: `M:5132–5149,5170–5183,5630–5637`; `B:5220–5250,5410–5456,7033–7041,8396–8440`; `core/error.ts:104–126,278–297`; `internal/parse.ts:41–55`. [Stop reasons](https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons) · [Structured-output exceptions](https://platform.claude.com/docs/en/build-with-claude/structured-outputs#invalid-outputs) · [Errors](https://platform.claude.com/docs/en/api/errors) · [Nonstreaming fallback](https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback#non-streaming-responses) |

Changed files: none. Tests were inspected, not run. No provider requests, environment inspection, or lifecycle operations. **Recommended next step:** fix the 402 and model-provenance cases using mocked HTTP; leave model selection unchanged without measured interactive quality and latency.