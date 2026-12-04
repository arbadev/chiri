{
  "responses": [
    {
      "claimId": "R1",
      "disposition": "accept",
      "reason": "A 403 with `metadata.patterns` now yields `GeneratorRefused` without inspecting the message. Plain access-denied 403 still yields `GeneratorMisconfigured`. Mocks cover both.",
      "sources": [
        "or-errors.doc:438–451",
        "src/adapters/outbound/suggestion/openrouter.ts:30–41",
        "tests/adapters/suggestion/openrouter.test.ts:78–101"
      ]
    },
    {
      "claimId": "R2",
      "disposition": "accept",
      "reason": "OpenRouter documents code 400 for `context_length_exceeded` and choice-level errors alongside partial content. The classifier checks the error before decoding text. The HTTP 200 regression supplies otherwise usable content and expects `InvalidGeneratorOutput`, not key troubleshooting.",
      "sources": [
        "or-errors.doc:619–635,699–717",
        "src/adapters/outbound/suggestion/openrouter.ts:30–39,64–72",
        "tests/adapters/suggestion/openrouter.test.ts:124–137"
      ]
    },
    {
      "claimId": "R3",
      "disposition": "accept",
      "reason": "Both adapters reject the entire draft if the replacement or untruncated rationale contains a credential sent. Four changed/unchanged route cases now assert the exact generic 502 body, including a credential crossing the clipping boundary. `--show` additionally withholds both fields for an inactive provider’s configured credential. No route or port change.",
      "sources": [
        "src/adapters/outbound/suggestion/draft.ts:30–36",
        "src/adapters/outbound/suggestion/claude.ts:69–72",
        "src/adapters/outbound/suggestion/openrouter.ts:99–104",
        "tests/adapters/suggestion/claude.test.ts:184–191",
        "tests/adapters/suggestion/openrouter.test.ts:164–170",
        "tests/adapters/suggestion/ai-check.test.ts:103–120"
      ]
    },
    {
      "claimId": "H1",
      "disposition": "accept",
      "reason": "The migration note explains that `CLAUDE_TIMEOUT_MS` is ignored. FOCUS-1 explicitly forbids the old display CLI and holds fixture, provider and settings constant while varying only the prompt. Zero paid runs are claimed.",
      "sources": [
        "docs/live-checks.md:13",
        "report.md:86–94,106"
      ]
    }
  ],
  "recommendationChanged": {
    "changed": true,
    "reason": "READY for the landing check at 223679a7418246ad41d8c4d92e6b96aaeecd5183; previous HOLD withdrawn. All seven AI-Q1 criteria are supported offline; no reproducible blocker remains. Six red cases → 127/127 related tests; final gate 376/376 unit (+51), 23/23 browser, zero scan hits (red-council.log:8–17; green-council.log:9–10; gate-council.log:25–26,61; scan-council.log:5)."
  },
  "outOfScopeFindings": [
    "The Spanish signal is not a language classifier; live prose quality remains unverified. An accepted expansion can exceed the next Ask’s document limit (tests/fixtures/ai/check-draft.ts:25–28,120; src/domain/request.ts:7–15). I inspected existing evidence without rerunning tests or calling providers."
  ]
}