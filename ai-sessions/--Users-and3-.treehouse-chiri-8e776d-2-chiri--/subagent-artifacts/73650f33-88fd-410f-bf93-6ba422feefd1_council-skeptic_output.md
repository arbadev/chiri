{
  "responses": [
    {
      "claimId": "C1",
      "disposition": "accept",
      "reason": "The escaped backtick no longer consumes the code opener. For Shorten and tone, the tests preserve the entire literal and a target clipped inside it, while changing identical prose in the next paragraph.",
      "sources": [
        "src/adapters/outbound/suggestion/fake.ts:25–31",
        "tests/adapters/fake.test.ts:133–149",
        "council-fixes-unit.log:9–10"
      ]
    },
    {
      "claimId": "C2",
      "disposition": "refine",
      "reason": "The reported title cases pass, but this valid two-line paragraph still exposes code:\n```markdown\n[guide](/seed \"Agenda:\n2. tick `\") then `Take a handful to start a row of your own.`\n```\nThe prepass masks the title but leaves the single-line code raw. After the `2.` split, the block matcher pairs the title’s backtick with the real code opener. Fix tone changes “Take” to “Collect” inside code; Shorten removes “of your own”. The editor serializes the title verbatim.",
      "sources": [
        "src/adapters/outbound/suggestion/fake.ts:95–106,123–131,171–182",
        "node_modules/@tiptap/extension-link/src/link.ts:371–376",
        "tests/adapters/fake.test.ts:138–155"
      ]
    },
    {
      "claimId": "C3",
      "disposition": "accept",
      "reason": "Rebased baseline → tip: 466→477 unit, 82→82 browser, zero scan hits. Both routes assert visibly different pending drafts, unchanged revision before Accept, accepted text at +1, and original text restored at +2.",
      "sources": [
        "report.md:15–22",
        "gate-58e3026.log:25–26,48,64,120",
        "scan-58e3026.log:5",
        "e2e/first-run.spec.ts:19–55"
      ]
    }
  ],
  "recommendationChanged": {
    "changed": false,
    "reason": "Still block 58e3026: Accept can save altered inline code, violating AC4. The combined title/code case is a static trace; I did not rerun tests."
  },
  "outOfScopeFindings": [
    "Pre-existing: ambiguous focus intentionally yields no suggestion (src/adapters/outbound/suggestion/fake.ts:63–69,85–88)."
  ]
}