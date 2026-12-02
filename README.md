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

1. Markdown pasted from VS Code’s Markdown mode or as plain text becomes editable headings, lists and prose. Copy a few words and get just the selection. Whole blocks and documents copy as Markdown; text selected inside a code block copies without fences. The draft saves in this browser.
2. Select words and choose **Ask AI** for an edit to just those words, or press **Ctrl/⌘ K** to target the block containing the cursor (the whole list or quote if you’re in one). Type an instruction or pick a quick action. Read the tracked change and its reason in place. The preview isn’t saved.
3. **Accept** replaces the touched blocks in one undoable edit. **Reject** keeps the original. **Refine** requests another version for the same passage.

[The user journey](docs/user-journey.md) walks the whole flow step by step, and a browser test follows it.

Dependencies point inward: **app → composition → adapters → application → domain**.

- Tiptap and the HTTP route are the entry points. `SuggestionGenerator` has demo, Claude and OpenRouter adapters.
- `DocumentRepository` uses local storage in the browser, or memory if storage can’t open.
- `CollaborationTransport` is planned, not shipped. I kept the [rules](SPEC.md#42-domain-model) independent of the editor, storage and provider.

## Trade-offs and what I left out on purpose

One complete, in-text proposal lets the writer decide or refine a near miss: no chat, streaming or word-by-word acceptance. Tiptap shows formatting without a preview pane or paid extensions. A local draft needs no accounts or hosted database. I kept revision checks, not a history browser. See the [decision log](SPEC.md#14-decision-log).

- **Writing and Markdown.** One writer. Two tabs check for conflicting saves; they don’t merge edits. A soft line end within a paragraph becomes a space. Task-list markers, unsupported HTML, tables and images stay visible as text. Text copied from a rendered page or a preformatted view doesn’t arrive as Markdown source: a table’s cells run together, images are dropped and a preformatted block becomes one code block, so paste the Markdown source itself. In prose, `<` and `>` are saved and copied as `&lt;` and `&gt;`. Recognized bare URLs and email addresses save as explicit links.
- **Suggestions.** A pending proposal survives edits elsewhere, but any change to the paragraph, list or quote it touches makes it stale; regenerate it before accepting. If a selected word repeats in its paragraph, select a few more words; with a real model, you can also say which occurrence you mean. In paragraphs or code blocks over about 2,500 characters, far-apart edits can look like one whole-block replacement. Very long lists take longer to diff.
- **Demo mode.** A selection picks the sentence to edit, so the changed words can sit beside the ones you selected; a real model is asked to change only the selected words. “Shorter” on a single sentence and “more formal” use fixed phrases written for the starter. On other text the demo may have no suggestion. A lowercase sentence start can read as part of the previous sentence.
- **Running it.** The dev server’s network address shows the header but no editor; use `npm run build && npm start` to try another device. Saving needs a secure context such as `localhost`; otherwise the draft lasts only for this session.

## What I would do differently with more time

Suggestions already survive edits outside their passage; I’d also carry one across a small fix inside it, so a typo there doesn’t cost another model call. [Card 3](SPEC.md#8-later-multiple-documents-card-3) adds creating, listing and opening documents backed by PostgreSQL. For [card 4](SPEC.md#9-later-real-time-co-editing-card-4), I’d test two writers typing at the same position before trusting a sync library with anyone’s draft.

## Checked against a real model

On 2026-12-01, all 16 regular fixtures passed on the final Claude provider code with `claude-opus-5-5` (9,401 input tokens, 9,605 output, 103 seconds). In the browser, one selected sentence took about 8 seconds and a whole paragraph about 18. One small fixture took 9.2 s on Opus, 7.3 s on Sonnet and 7.1 s on Haiku.

The OpenRouter check with the assessment’s key has not been run yet.

## How I used AI

I set the four-card roadmap, three ports and Effect boundaries. Claude Code compared editors, proposed Tiptap and drafted [SPEC.md](SPEC.md) and [KANBAN.md](KANBAN.md). I approved the plan before implementation.

Claude Code wrote ticket briefs; Pi teams on GPT-6.2 Astra worked in parallel, engineers with ponytail and designers with hallmark. Tickets called for docs before library code, passing checks without keys, a fresh review and two council passes. Design work added visual and accessibility checks. Claude Code checked clean copies and walked visible changes in the browser before merging.

Claude Opus 5.5 and Claude Fable independently audited the first build. Two waves of tickets addressed their findings. The same validators found more on a second pass; a third wave fixed paste, demo and layout problems.

The raw session files are in `ai-sessions.tar.gz`, attached to this repository's GitHub release; [ai-sessions/](ai-sessions/) explains how they were collected, masked and can be verified, and its guide lists my own messages.
