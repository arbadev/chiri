{
  "responses": [
    {
      "claimId": "C1",
      "disposition": "accept",
      "reason": "The escaped backtick no longer consumes the code opener. For Shorten and tone, the tests preserve the full literal and clipped target while changing identical prose outside it.",
      "sources": [
        "src/adapters/outbound/suggestion/fake.ts:25–31,103–106",
        "tests/adapters/fake.test.ts:133–149",
        "council-fixes-unit.log:9–10"
      ]
    },
    {
      "claimId": "C2",
      "disposition": "refine",
      "reason": "The reported title cases pass, but combining a multiline title with adjacent code still breaks AC4. Consider these two lines:\n[g](/g \"Agenda:\n2. Type `\") then `Take a handful to start a row of your own.`\nThe full-context scan masks the title but not the single-line code. After `2.` splits the block, the local scan pairs the title’s backtick with the code opener. Fix tone changes “Take” to “Collect”; Shorten removes “of your own” inside code.",
      "sources": [
        "src/adapters/outbound/suggestion/fake.ts:18–28,95–106,124–129,171–182",
        "node_modules/@tiptap/extension-link/src/link.ts:364–376",
        "tests/adapters/fake.test.ts:138–155"
      ]
    },
    {
      "claimId": "C3",
      "disposition": "accept",
      "reason": "Both browser routes assert distinct pending drafts, unchanged preview revision, accepted text at +1, and original text after Undo at +2. The tip’s gate reports 477 unit and 82 browser passes; the scan reports zero hits.",
      "sources": [
        "e2e/first-run.spec.ts:19–55",
        "gate-58e3026.log:25–26,48,64,120",
        "scan-58e3026.log:5"
      ]
    }
  ],
  "recommendationChanged": {
    "changed": false,
    "reason": "Block 58e3026. The original reproductions are fixed, but accepting the mixed title/code case still alters protected text."
  },
  "outOfScopeFindings": [
    "Ambiguous focus intentionally remains a no-op (src/adapters/outbound/suggestion/fake.ts:63–82). The remaining blocker is a static trace; I did not rerun the gate."
  ]
}