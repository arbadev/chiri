## Summary

**The baseline next-key defect is proved without relying on the screenshot or on a persistence claim.** On the starter’s prescribed route, Improve leaves `A number of` selected in the editor. Typing `shorter` changes the manuscript to `shorter neighbors`; Enter splits that paragraph. It never refines the proposal (`physical-baseline-local.jsonl:29–32`). That is evidence against readiness at `e027026`; none of the three in-flight fixes is evidence about this revision.

## Strengths

- **[S1] Edit, preview and navigation are distinguishable.** `witness-baseline.jsonl:4–5` shows decorated selection text but unchanged editor Markdown *before* Enter, then changed Markdown on the **same path** after Enter. Local matrix row 96 shows intentional Accept producing `We can use seeds.`; row 161 shows slip Enter changing **path** despite identical Markdown. These are three different outcomes.
- **[S2] The two-writer result is specific and useful.** `journeys-baseline-local.jsonl:75–82` and `journeys-baseline-shared.jsonl:1–8` show A saved at revision 1, B still reading revision 0, B’s conflicting draft retained in its editor, and A’s text in authoritative storage and after reload. Local used same-storage tabs; shared marked the second context isolated. This proves stale-write protection in those sequences—not live synchronization, simultaneous-write coverage, or durable backup of B.

## Weaknesses

- **[W1] Major — durability is overstated.** The original witness ends at `saving`, revision 0. Local matrix row 81 subsequently shows `saved`, revision 1, for the plain-Enter reproduction, but no independent storage read or reload of that ID. A reload does not *make* an edit durable. By contrast, `edges-baseline-shared.jsonl:11,14` actually distinguishes accepted editor text from unchanged or competing authoritative text under refusal/conflict.
- **[W2] Major — quiet arrival is neither a clean pass nor a missing-button failure.** `journeys-baseline-local.jsonl:38–41`: caret stayed at 1170, editor kept focus, `scrollY` changed **1006→1036**, and the arrival row contains `["show",true]`. The PNG still shows the far-end caret, not the proof or the button; the AX capture includes **Show change**. Ctrl-K then focused Refine at scroll 0. The summary’s `offered:false` contradicts the arrival row if read as an arrival measurement. No button activation or stable viewport-relative caret measurement is shown.
- **[W3] Major — the phone target floor has a counterexample.** `physical-baseline-local.jsonl:12,77,90` reports the **Chiri** link at **31.4 px box / 24 px sampled hit height**, versus the 44 px coarse-pointer requirement. Conversely, the compact title and Theme controls have ~28 px boxes but **45 px sampled hits**; do not flag those from visual height alone. The sampled desktop Ask and decision controls reach 34 px (rows 64, 76).
- **[W4] Scope — 260 completed cells are not cross-mode parity.** They are 240 distinct local desktop state/key pairs and 20 shared desktop **unreachable** pairs, with one failed local leave setup before the successful repeat (rows 201–202). The table describes the recorded starting focus, not every way to enter a state. In particular, held Enter leaves the proposal pending in `physical-baseline-local.jsonl:61`; it is not the fresh Enter that edits it.
- **[W5] Minor — narrow the Hallmark interpretation.** The reported lint floor is not a keyboard or touch-target pass. The 4 px double insertion cue is supported by `src/adapters/inbound/editor/suggestion/suggestion.module.css:17–23`. The two 16ch rules in `src/adapters/inbound/editor/editor-surface.module.css:103–105` target particular paragraph shapes; CSS `:only-child` counts elements, not text nodes. “Intended for blank lines” is supported; “matches only” blank prose is stronger than the selector proves.

## Questions for Authors

- **[Q1]** Is there a same-ID authoritative read or reload for the unintended edit, rather than a different document’s successful save? If not, keep the observed edit and reported save; drop the reload claim.

## Verdict and revision plan

**High confidence in the baseline manuscript-edit finding.** For the report, lead with the starter witness; separate editor change, save acknowledgement and independent readback. Record the wordmark exception. Describe quiet arrival as “stayed at the far end, retained focus, exposed Show change in AX”; leave zero motion and visible button activation unverified. None of those qualifications weakens the core reproduction.

## Inline annotations

> “Reload or save makes that edit real”

**[W1/Q1]** The edit is already real in the editor. The matrix records a save acknowledgement; the five-row witness does not record a reload.

> “260/260 independently entered cells.”

**[W4]** Correct as completed desktop pairs, not as 260 first-attempt successes or equivalent coverage in both modes.

> “the page does not scroll” — SPEC §3.3, quiet-arrival requirement

**[W2]** Preserved caret and no jump back to the target are supported; unchanged scroll offset is not.

## Sources

[Baseline artifacts](file://[MASKED-PATH]