What this change does: AI-F1 asks the co-author to shorten without dropping facts and to explain each edit on one line. It adds four evaluation cases. I reproduced **13/13 on the fake and 13/13 on the saved Opus sample** without a provider call. Those scores are accurate, but the grader also passes several demonstrably wrong drafts.

### Must fix — blocking

1. **A spelling-only request still changes wording** (`src/adapters/outbound/suggestion/fake.ts:107–111`). On `We utilize 4 folders.`, “Improve spelling only. Keep the wording if there are no errors.” returns `We use 4 folders.` The demo recognizes the first word and ignores the restriction. Match complete supported instruction forms and abstain on unsupported qualifiers; add this case beside the existing spelling fixture. The user’s document is not changed automatically, but the proposed edit is explicitly what they asked not to receive.

2. **The two new demo substitutions can produce broken sentences** (`src/adapters/outbound/suggestion/fake.ts:18–23,147–150`). I reproduced `We quit stalling and sent the form on Friday.` → `We please sent the form on Friday.` under Fix tone, and `Board members who cannot attend should send comments.` → `Board absent members should send comments.` under Improve. Restrict the new phrases to the sentence or list-item contexts where their replacements fit; otherwise leave them alone. Both examples should be regression tests.

3. **The latest-turn fixture passes a cancelled route** (`tests/fixtures/ai/eval/refine-chain.json:8–15`). `Take the trolley to North Gate Monday or South Gate Tuesday.` passes instruction, facts and Markdown. The writer moved the trip to South Gate on Tuesday **instead**; the grader accepts both because it only checks that the new details appear. For this fixture, reject `North Gate` and `Monday` in the replacement, and test a draft that contains both routes.

4. **The spelling-reason check gives wrong results in both directions** (`tests/fixtures/ai/eval/spelling-only.json:10`; `tests/fixtures/ai/check-draft.ts:112`). With the original returned unchanged, `Changed the spelling to the correct form.` passes because it contains `correct`; `All words are spelled properly.` fails. A future run can therefore reward a false explanation or reject an honest one. Replace the isolated keywords with signals for *no errors* or *no edit*, retain the demo’s explicit abstention, and test both sentences.

### Should fix — nonblocking for this sample

5. **Two books can exchange destinations and still pass** (`tests/fixtures/ai/check-draft.ts:138–143`; `tests/fixtures/ai/eval/selection-list-links.json:27`). I swapped the Tide Atlas and Harbour Lights URLs in the saved draft. All three dimensions stayed green, although clicking either title would open the wrong book. Check each expected title and URL together using the already-parsed links. The actual archived draft has the right pairs.

**Limits, not regressions:** The saved `refine-steps` changes “You are able to install Node.js 24 now” to “Install Node.js 24 now” (`tests/fixtures/ai/eval/refine-steps.json:13`; `docs/eval/claude-opus-5-5-low-f1.json:258–259`). Ability becomes a direction. The old Opus sample did the same; this belongs in the qualitative note, not in a claim that the deterministic score changed. The documented demo limits on sentence selection and dropping later prose also remain.

I found no new defect in target application, stale-edit handling, provider refusal, the full-response deadline, or credential checks on raw and normalized reasons. The named gate log confirms **812 unit / 271 browser** passes. The zero secret-scan count is Firstmate’s evidence, not a scan I reran.

**Verdict: fix 1–4 first.** Replay the existing archive after the fixes; these findings do not require another paid call. No files changed or staged.