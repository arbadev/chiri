**Verdict: Pass for the text-cursor rule in `a86cd28`.** The heuristics are gone. A read-only ProseMirror check confirmed that a selection wholly inside the target collapses at the end of the replacement and an outside caret follows normal mapping. Reject, dismiss, and cancel still refocus the editor without setting a selection.

**Inline evidence:** SPEC §3.8 says the selection “collapses at the end of the accepted text.” The keyboard e2e starts at `Home`, accepts, types `" Still writing."`, and checks both the exact first paragraph and the unchanged second paragraph.

**Open decision, not a blocker:** If the replacement ends in a horizontal rule, backward search selects the rule itself rather than producing a text caret. The check reproduced this; no fallback heuristic is proposed.

**Sources:** [Accept implementation](./src/adapters/inbound/editor/suggestion/flow.ts#L129-L134) · [Keyboard e2e](./e2e/accessibility.spec.ts#L16-L35) · [SPEC §3.8](./SPEC.md#L224)