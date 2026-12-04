{
  "recommendation": "Do not land e499d525. The seed-shelf fix works, but the backward slide can strike the kept sentence’s punctuation and move a mark across a complex grapheme. Both are preview bugs; neither requires changing Accept.",
  "evidence": [
    {
      "claim": "Blocker — `Great! Great!👍` → `Great!👍`. The raw deletion is ` Great!`. The surrogate after the second `!` makes `whole(0)` false; `equal(-1)` matches `!`, so the fallback deletes `! Great` instead. The writer sees the first sentence’s exclamation mark struck out even though the preview reconstructs the right text.",
      "sources": [
        "KANBAN.md:579",
        "src/adapters/inbound/editor/suggestion/decorations.ts:145-177",
        "node_modules/prosemirror-changeset/dist/index.js:71-86"
      ]
    },
    {
      "claim": "Blocker — decomposed Hangul `가 개` → `개` (U+1100 U+1161, space, U+1100 U+1162). The raw cuts are inside both syllables. Main expands them to strike both syllables and insert the kept one. The new fallback instead crosses the common U+1100 because it is a BMP letter, then strikes only the first syllable and space. The displayed syllables remain intact, but their existing mark placement is not preserved.",
      "sources": [
        "KANBAN.md:580",
        "src/adapters/inbound/editor/suggestion/decorations.ts:30-36",
        "src/adapters/inbound/editor/suggestion/decorations.ts:150-158",
        "src/adapters/inbound/editor/suggestion/decorations.ts:172-189",
        "node_modules/prosemirror-changeset/dist/index.js:74-86"
      ]
    },
    {
      "claim": "Met — the selected starter passage goes through Improve → shorter and asserts the deletion text in the editor. Unit cases cover both slide directions, mark mismatches, contractions, flags and combining accents. Accept, revision and Undo assertions remain.",
      "sources": [
        "e2e/first-run.spec.ts:19-41",
        "e2e/first-run.spec.ts:43-56",
        "tests/adapters/editor/suggestion.test.ts:86-121"
      ]
    },
    {
      "claim": "Met — production scope is the decoration calculation. It retains `simplifyChanges` and compares edge characters with matching markup. Accept uses the parsed replacement, not those decorations. No changed port, typed failure, request, storage, dependency or gate configuration is reported.",
      "sources": [
        "src/adapters/inbound/editor/suggestion/decorations.ts:123-150",
        "src/adapters/inbound/editor/suggestion/decorations.ts:177-190",
        "src/adapters/inbound/editor/suggestion/flow.ts:75-83",
        "src/adapters/inbound/editor/suggestion/flow.ts:133-145",
        "Provided changed-path inventory"
      ]
    },
    {
      "claim": "Met on supplied results — typecheck and lint passed; units 496 → 510/510, browser 120 → 120/120, scan 0. Both 1,300-item cases finish well under 500 ms: 10.6 ms and 6.9 ms. Test changes are additive.",
      "sources": [
        "Provided final-gate.log and final-scan.log results",
        "Provided 1,300-item benchmark and diff summary",
        "KANBAN.md:579"
      ]
    }
  ],
  "assumptions": [
    {
      "assumption": "The final report lists the versioned ProseMirror APIs used by the edge reader, including `maybeChild` and `sameMarkup`. That documentation-consulted list was not supplied (KANBAN.md:61,76; package.json:23).",
      "status": "unverified"
    },
    {
      "assumption": "Clean team review and current-main/clean-tree evidence were not inspected in this pass; the card’s Done line alone does not establish them (KANBAN.md:62-66,577).",
      "status": "unverified"
    }
  ],
  "confidence": {
    "level": "high",
    "reason": "Both counterexamples follow directly from the installed prefix/suffix scan and the negative-shift branch; these are static traces, not claimed test runs."
  },
  "challengeClaims": [
    "The 23,328 successful reconstructions do not establish which occurrence of `!` was struck. Both placements reconstruct the same proposal.",
    "An individual BMP letter need not be a complete grapheme."
  ],
  "ownerDecisions": [],
  "changeMyMind": [
    "Show exact deletion and insertion endpoints for both examples and their mirrors, preserving sentence priority and main’s complex-grapheme placement, with the gate and scan still green."
  ],
  "risks": [
    "No gate or benchmark rerun. The new defects affect what the writer reviews, not accepted or stored text.",
    "The reported five-unit `mall ` mark in one changed row among 1,300 identical rows is a separate, pre-existing ChangeSet limitation; it is not a blocker for this ticket."
  ]
}