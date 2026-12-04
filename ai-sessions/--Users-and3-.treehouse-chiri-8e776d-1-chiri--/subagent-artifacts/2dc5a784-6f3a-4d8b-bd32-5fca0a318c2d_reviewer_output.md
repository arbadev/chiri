## Structured review

**Request one change.** A parseable but invalid request can return **503 instead of the field-specific 400** required by ENG-3 criterion 3. The tests cover invalid bodies with `fake`, and unknown providers with a valid body, but not both together.

The status table otherwise matches SPEC §4.7. The one-line route delegates to the server-only composition module, the only production importer of the fake generator. The badge helper returns a registered name or `null`; neither it nor the unknown-provider response exposes the configured value. I found no current secret disclosure.

## Inline annotation

> `Effect.flatMap((input) => Effect.provide(requestSuggestion(input), generator())),`

**`src/adapters/inbound/http/handler.ts:22`:** Effect builds the provider layer before running `requestSuggestion`, which is where schema validation happens. With an unregistered provider, a body missing `documentId` therefore gets `503 GeneratorMisconfigured`, not `400 InvalidRequest` naming `documentId`. Defer provider failure until after validation without decoding twice. Add a regression test for this combination and retain the existing valid-body 503 test.

**Sources:** Commit `34499c973`, `KANBAN.md` ENG-3, SPEC §§4.6–4.8 and 6, and the installed Effect implementation (`src/internal/layer.ts:15–21`). No external sources.