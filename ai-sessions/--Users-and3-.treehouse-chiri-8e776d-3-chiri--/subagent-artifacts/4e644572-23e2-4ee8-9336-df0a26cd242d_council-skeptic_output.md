{
  "recommendation": "Do not land 0c046f96. Two blockers: the public model list can disclose a misplaced credential, and the documented real-provider journey now gives an incorrect expectation. AC10 is separate lead-only proof, not a worker defect.",
  "evidence": [
    {
      "claim": "Blocker — AC4. If a provider key is pasted into the single-model setting while its key setting is empty or different, its shape passes ModelId. publicModel rejects only substrings matching currently configured credentials; keyless GET then returns the misplaced value as default, id and name. The helper also reads both raw keys outside client construction, contrary to SPEC §6. The matching-sentinel test and repository scan do not cover this case.",
      "sources": [
        "src/domain/model.ts:7",
        "src/adapters/outbound/suggestion/models.ts:4-9",
        "src/adapters/outbound/suggestion/openrouter.ts:16-24",
        "src/adapters/outbound/suggestion/claude.ts:109-113",
        "src/adapters/inbound/http/handler.ts:22-29",
        "tests/adapters/http/models.test.ts:50-58",
        "scripts/secret-scan.mjs:18-22",
        "SPEC.md:638-640"
      ]
    },
    {
      "claim": "Blocker — shared DoD 10. J11.1 says to use a README provider row and expect “OpenRouter”. That row now explicitly offers a multi-model configuration, for which the chip shows the model name instead. The journey guard excludes real-model steps from its browser comparison; green is not evidence that this instruction stayed true.",
      "sources": [
        "KANBAN.md:69",
        "docs/user-journey.md:133-137",
        "README.md:20-22",
        "src/adapters/inbound/editor/model-menu.tsx:6-12",
        "tests/docs/user-journey.test.ts:12-25"
      ]
    },
    {
      "claim": "AC1–3 met on configured adapters: measured example, ordered per-entry effort, single-model fallback, bounded selection, indistinguishable pre-call refusal, served rather than requested attribution. AC4 otherwise returns the specified local catalogue.",
      "sources": [
        ".env.example:15-21",
        "src/application/request-suggestion.ts:8-30",
        "src/composition/server.ts:33-50",
        "tests/adapters/http/models.test.ts:22-84"
      ]
    },
    {
      "claim": "AC5–7 and 9 met for tested offers. Real keys and pointer, unchanged header dimensions, reload/removal, visible and accessible attribution, delayed discovery, cross-tab capture, Refine and stale Regenerate are covered. Four isolated repeats passed 20/20 each.",
      "sources": [
        "e2e/models.spec.ts:16-66",
        "e2e/models.spec.ts:68-178",
        "repeat-menu.log:24",
        "repeat-flight.log:24",
        "repeat-discovery.log:24",
        "repeat-tabs.log:24"
      ]
    },
    {
      "claim": "AC8 and 11 supported by demo/eval evidence and named document updates. AC12 gate results confirmed: 1042 units, 394 browser passes, zero scan hits, successful build, mock 16/16. Baseline 390 browser cases were discovered, not shown passing in the baseline report.",
      "sources": [
        "report.md:14-22",
        "SPEC.md:404-419",
        "SPEC.md:460",
        "SPEC.md:516-517",
        "src/adapters/outbound/suggestion/README.md:3",
        "gate-check.log:22",
        "gate-browser.log:472",
        "gate-scan.log:5",
        "gate-build.log:9-26",
        "after-eval.log:22"
      ]
    }
  ],
  "assumptions": [
    {
      "assumption": "No pre-existing assertion was loosened and the tree is clean on current main; counts alone do not establish either. No git diff/status tool was available.",
      "status": "unverified"
    }
  ],
  "risks": [
    "Recommendation: the optional models port lets the next configured adapter compile without discovery, then return 503. Keep a catalogue contract check for future adapters (src/application/ports/suggestion-generator.ts:42-46; src/application/request-suggestion.ts:8-11)."
  ],
  "confidence": {
    "level": "high",
    "reason": "Both blockers follow directly from source and documented behavior; neither requires a paid run."
  },
  "challengeClaims": [
    "A clean secret scan verifies repository contents, not runtime model-list responses.",
    "An unchanged journey test does not protect J11.1 when that step is intentionally excluded."
  ],
  "ownerDecisions": [
    "After fixes, lead alone samples two models on the revised head; council memo and landing check remain pending (KANBAN.md:65-66,90-95,477; report.md:16,38-40)."
  ],
  "changeMyMind": [
    "Reject credential-shaped public identifiers independently of configured-key equality; demonstrate fixed generic refusal without echo using constructed sentinels, including absent/different key settings.",
    "Align J11.1 and its browser companion with both README setup paths; keep the browser proof stubbed. No live calls or test reruns were performed in this review."
  ]
}