# Chiri

Chiri is a Markdown editor with an AI co-author. I can compare two wordings of a passage or ask for another draft before changing a word.

![Three edits in the seed-shelf paragraph: clay strikethroughs for deletions, green underlines for insertions, plus the reason and the Accept and Reject buttons.](docs/suggestion.png)

## Run it

1. From the repository root, with Node.js 24 and npm, run `npm ci`.
2. Run `npm run dev` and open its **localhost** URL. “Demo mode” uses repeatable editing rules, not a model or a key.
3. In the starter note, select “A number of” in the paragraph about the seed shelf. Choose **Ask AI**, then **Improve**. Compare “A number of” with “Several” before accepting.

For a real suggestion, set one row privately in `.env.local` at the repository root and restart. The model receives the whole document but proposes a replacement only for the target.

| Provider | Settings |
| --- | --- |
| Claude | `SUGGESTION_PROVIDER=claude`, `ANTHROPIC_API_KEY=your-key-here` |
| OpenRouter | `SUGGESTION_PROVIDER=openrouter`, `OPENROUTER_API_KEY=your-key-here`, `OPENROUTER_MODEL=anthropic/claude-sonnet-5.5` |

An organization-scoped Claude key also needs `ANTHROPIC_WORKSPACE_ID`; leave it unset for a workspace-scoped key. See [live checks](docs/live-checks.md) for model options, paid checks and the recorded fixture results.

Stop the dev server with **Ctrl C**. Run `npx playwright install chromium` once, then `npm run gate` for typechecking, lint, unit and browser tests without a paid call.

## What I built

1. Markdown pasted from VS Code’s Markdown mode or as plain text becomes editable headings, lists and prose. Copy a few words and get just the selection. Whole blocks and documents copy as Markdown; text selected inside a code block copies without fences. The draft saves in this browser, and the **Theme** menu offers five looks: System, Paper, Slate, Newsprint and Lamplight.
2. Select words and choose **Ask AI** for an edit to just those words, or press **Ctrl/⌘ K** to target the block containing the cursor (the whole list or quote if you’re in one). Type an instruction or pick a quick action. Read the tracked change and its reason in place. The preview isn’t saved.
3. **Accept** replaces the touched blocks in one undoable edit. **Reject** keeps the original. **Refine** requests another version for the same passage.

[The user journey](docs/user-journey.md) walks the whole flow step by step, and a browser test follows it.

Dependencies point inward: **app → composition → adapters → application → domain**.

- Tiptap and the HTTP route are the entry points. `SuggestionGenerator` has demo, Claude and OpenRouter adapters.
- `DocumentRepository` uses local storage in the browser, or memory if storage can’t open.
- `CollaborationTransport` is planned, not shipped. I kept the [rules](SPEC.md#42-domain-model) independent of the editor, storage and provider.

## Trade-offs and what I left out on purpose

One complete, in-text proposal lets the writer decide or refine a near miss: no chat, streaming or word-by-word acceptance. Tiptap shows formatting without a preview pane or paid extensions. A local draft needs no accounts or hosted database. I kept revision checks, not a history browser. See the [decision log](SPEC.md#14-decision-log).

- **Writing and Markdown.** One writer. Two tabs check for conflicting saves; they don’t merge edits. A soft line end within a paragraph becomes a space. Task-list markers, unsupported HTML, tables and images stay visible as text. Text copied from a rendered page or a preformatted view doesn’t arrive as Markdown source: a table’s cells run together, images are dropped and a preformatted block becomes one code block, so paste the Markdown source itself. In prose, `<` and `>` are saved and copied as `&lt;` and `&gt;`. Recognized bare URLs and email addresses save as explicit links. Type a link whose address has spaces as `[text](<address>)`; paste it as Markdown instead when it has a title, or formatting marks such as `*`, `_` or `~~` around a word in the address, which typing applies first.
- **Suggestions.** A pending proposal survives edits elsewhere, but any change to the paragraph, list or quote it touches makes it stale; regenerate it before accepting. If a selected word repeats in its paragraph, select a few more words; with a real model, you can also say which occurrence you mean. In paragraphs or code blocks over about 2,500 characters, far-apart edits can look like one whole-block replacement. Very long lists take longer to diff. A reply that arrives while you type elsewhere leaves the page where it is; if its passage is out of sight, Ctrl/⌘ K brings its bar into view.
- **Demo mode.** A selection picks the sentence to edit, so the changed words can sit beside the ones you selected; a real model is asked to change only the selected words. “Shorter” on a single sentence and “more formal” use fixed phrases written for the starter. On other text the demo may have no suggestion. A lowercase sentence start can read as part of the previous sentence.
- **Running it.** The dev server’s network address shows the header but no editor; use `npm run build && npm start` to try another device. Saving needs a secure context such as `localhost`; otherwise the draft lasts only for this session.

## What I would do differently with more time

Suggestions already survive edits outside their passage; I’d also carry one across a small fix inside it, so a typo there doesn’t cost another model call. [Card 3](SPEC.md#8-later-multiple-documents-card-3) adds creating, listing and opening documents backed by PostgreSQL. For [card 4](SPEC.md#9-later-real-time-co-editing-card-4), I’d test two writers typing at the same position before trusting a sync library with anyone’s draft.

## Checked against a real model

On 2026-12-01, all 16 regular fixtures passed on the final Claude provider code with `claude-opus-5-5` (9,401 input tokens, 9,605 output, 103 seconds). In the browser, one selected sentence took about 8 seconds and a whole paragraph about 18. One small fixture took 9.2 s on Opus, 7.3 s on Sonnet and 7.1 s on Haiku.

The OpenRouter check with the assessment’s key has not been run yet.

## Evaluation: cost, latency and quality

Every suggestion request that reaches a provider, the demo’s rules included, writes one JSON line in the server log: provider, model, whether it edits a selection or the whole document, a first ask or a refinement, the outcome, latency, input and output tokens, and the estimated cost in US dollars. A count or price the provider didn’t report reads `unavailable`, never 0. The line never holds document text, instructions or keys ([SPEC §5.7](SPEC.md#57-cost-and-latency)).

Nine synthetic cases check that an edit follows its instruction, keeps every listed name, date and number, and keeps headings, lists, links and code. Every output also goes through hard checks: applying it changes only its passage, nothing is stored before **Accept**, and an edited passage refuses the old suggestion. A case fails on any of these, whatever it cost. A valid response alone is not a pass.

```sh
npm run eval                                       # mock: the demo’s rules, no network, no key
SUGGESTION_PROVIDER=claude npm run eval -- --live  # paid: one request per case
```

**Mock, demo rules (sample size 9):** all 9 pass every check. Tokens and cost are unavailable by design, because no model is called.

**Live, Claude at low effort (sample size 9 per model), 2026-12-01:** Opus 5.5, the default, against Haiku 5.5, whose listed price is 40 times lower. The results files are in [docs/eval](docs/eval/), made with the two commands in [live checks](docs/live-checks.md) step 4. Quality means every instruction, fact and Markdown check and every hard check. Cost is estimated from the price table.

| Case | Quality, Opus 5.5 | Tokens in / out | Cost (USD) | Latency | Quality, Haiku 5.5 | Tokens in / out | Cost (USD) | Latency |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| document-setup | Pass | 621 / 141 | 0.005304 | 2,478 ms | Pass | 621 / 144 | 0.0001341 | 1,779 ms |
| document-trip | Pass | 685 / 197 | 0.00668 | 2,790 ms | Pass | 685 / 204 | 0.0001705 | 1,945 ms |
| facts-dense | Pass | 644 / 146 | 0.005496 | 2,121 ms | Pass | 644 / 145 | 0.0001369 | 1,704 ms |
| heading-section | Pass | 626 / 118 | 0.004864 | 1,937 ms | Pass | 626 / 122 | 0.0001236 | 1,848 ms |
| refine-shorter | Pass | 706 / 94 | 0.004704 | 1,655 ms | Pass | 706 / 96 | 0.0001186 | 1,594 ms |
| refine-steps | Pass | 728 / 121 | 0.005332 | 2,286 ms | Pass | 728 / 120 | 0.0001328 | 1,614 ms |
| selection-list-links | Pass | 664 / 157 | 0.005796 | 2,443 ms | Pass | 664 / 167 | 0.0001499 | 1,780 ms |
| selection-paragraph | Pass | 670 / 123 | 0.00514 | 2,193 ms | Pass | 670 / 109 | 0.0001215 | 1,684 ms |
| selection-sentence | Pass | 734 / 122 | 0.005376 | 2,072 ms | Pass | 734 / 127 | 0.0001369 | 1,719 ms |
| **Total, 9 calls each** | **9 of 9** | 6,078 / 1,219 | 0.048692 | mean 2,219 ms | **9 of 9** | 6,078 / 1,234 | 0.0012248 | mean 1,741 ms |

On these nine synthetic cases both models pass every automated check, so the checks don’t separate them. Haiku cost about 1/40 as much and answered about half a second faster per call on average. Its drafts aren’t identical to Opus’s: its clean-up paragraph, for one, leaves out the reason “to keep the day safe”. Which model writes better is for the [human rubric](docs/eval-rubric.md), and it isn’t scored yet. Latency varies from run to run: the recorded Opus run above averaged about six seconds a call, and nine calls support a mean, not a percentile.

In production, the number to watch is cost per accepted edit: all generation and refinement spend, including discarded attempts, divided by accepted edits. Acceptance, rejection and refinement rates are tracked separately, and acceptance shows usefulness, not correctness. The server records give the spend; accepts, rejects and refinements happen in the browser and aren’t reported yet ([SPEC §5.9](SPEC.md#59-measuring-usefulness-in-production)).

## How I used AI

I set the four-card roadmap, three ports and Effect boundaries. Claude Code compared editors, proposed Tiptap and drafted [SPEC.md](SPEC.md) and [KANBAN.md](KANBAN.md). I approved the plan before implementation.

Claude Code wrote ticket briefs; Pi teams on GPT-6.2 Astra worked in parallel, engineers with ponytail and designers with hallmark. Tickets called for docs before library code, passing checks without keys, a fresh review and two council passes. Design work added visual and accessibility checks. Claude Code checked clean copies and walked visible changes in the browser before merging.

Claude Opus 5.5 and Claude Fable independently audited the first build. Two waves of tickets addressed their findings. The same validators found more on a second pass; a third wave fixed paste, demo and layout problems.

The raw session files are in `ai-sessions.tar.gz`, attached to this repository's GitHub release; [ai-sessions/](ai-sessions/) explains how they were collected, masked and can be verified, and its guide lists my own messages.
