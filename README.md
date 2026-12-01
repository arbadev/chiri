# Chiri

I built a Markdown editor where an AI co-author suggests a change to the passage I’m writing. I can read the old and new wording together and ask for another draft before changing a word.

![A pending suggestion in demo mode, with the original wording struck through, its replacement underlined and a reason beside the actions.](docs/suggestion.png)

## Run it

1. From the repository root, with Node.js 24 and npm, run `npm ci`.
2. Run `npm run dev`. Open the **localhost** URL it prints. “Demo mode” means the editor uses repeatable editing rules, not a model. No key is needed.
3. In the starter note, select “A number of” in the paragraph about the seed shelf. Choose **Ask**, then **Improve**. Compare “A number of” with “Several” before accepting.

For a real suggestion, set one row’s values privately in `.env.local` at the repository root, then restart the server. The provider receives the whole document for context, but proposes a replacement only for the target.

| Provider | Settings |
| --- | --- |
| Claude | `SUGGESTION_PROVIDER=claude`, `ANTHROPIC_API_KEY=your-key-here` |
| OpenRouter | `SUGGESTION_PROVIDER=openrouter`, `OPENROUTER_API_KEY=your-key-here`, `OPENROUTER_MODEL=anthropic/claude-sonnet-5.5` |

An organization-scoped Claude key also needs `ANTHROPIC_WORKSPACE_ID`; leave it unset for a workspace-scoped key. See [live checks](docs/live-checks.md) for model options and paid fixture checks. The `ai:check` script takes `--only` to pick a fixture and `--show` to print its proposed edit.

For the local checks, stop the dev server with **Ctrl C** first. Run `npx playwright install chromium` once, then `npm run gate`. That runs typechecking, lint, unit and browser tests without a paid call. For a production build, run `npm run build && npm start`.

## What I built

1. Write or paste Markdown; copy a passage back out as Markdown. The editor saves the draft in this browser. Select words and choose **Ask** to focus the edit on them, or press **Ctrl/⌘ K** with just a cursor to target the paragraph.
2. Give an instruction or pick a quick action. Read the tracked change in place and the sentence explaining why. The preview isn’t saved.
3. **Accept** replaces the touched blocks in one undoable edit. **Reject** keeps the original. **Refine** requests another version for the same passage.

Dependencies point inward: **app → composition → adapters → application → domain**.

- Tiptap and the HTTP route are the entry points. `SuggestionGenerator` has demo, Claude and OpenRouter adapters.
- `DocumentRepository` uses local storage in the browser with an in-memory fallback when saving is unavailable.
- `CollaborationTransport` is planned, not shipped. I kept the [rules](SPEC.md#42-domain-model) independent of the editor, storage and provider.

## Trade-offs and what I left out on purpose

I chose an in-text diff over chat, autocomplete or whole-document generation so the writer decides what changes. I show one complete proposal rather than streaming fragments or accepting individual words: refine handles “almost right”. Tiptap shows formatting directly, so I skipped a preview pane and paid editor extensions. One local draft needs neither accounts nor a hosted database. I kept revision checks, not a history browser. The [decision log](SPEC.md#14-decision-log) records the alternatives.

- One writer per document. Two tabs are protected from overwriting each other, but their edits aren’t merged.
- Any edit makes a pending proposal stale. Regenerate it before accepting.
- Bare URLs and email addresses are saved as explicit Markdown links.
- Tables and images stay literal text.
- In demo mode, a lowercase sentence start can read as part of the previous sentence.
- The diff takes longer on very long lists.
- Saving needs a secure context such as `localhost`. Without one, the draft lasts only for this session.

## What I would do differently with more time

I’d let suggestions survive edits outside their target so a typo fix elsewhere doesn’t cost another model call. [Card 3](SPEC.md#8-later-multiple-documents-card-3) adds creating, listing and opening documents backed by PostgreSQL. For [card 4](SPEC.md#9-later-real-time-co-editing-card-4), I’d test two writers typing at the same position before trusting a sync library with anyone’s draft.

## Checked against a real model

On 2026-12-01, all 14 default fixtures passed on the Claude provider with `claude-opus-5-5` (8,032 input tokens, 7,773 output). Both focus fixtures passed on the selection-focus commit. A browser suggestion for one paragraph took about 18 seconds. One small fixture took 9.2 s on Opus, 7.3 s on Sonnet and 7.1 s on Haiku.

The OpenRouter check with the assessment’s key has not been run yet.

## How I used AI

I set the requirements, four-card roadmap and architecture: hexagonal from the first slice, three ports, Effect at the boundaries. I set the working rules: one contract per area ticket, a skill per team, council review, docs before library code and no keys shown to agents. Claude Code compared editors, proposed Tiptap and drafted [SPEC.md](SPEC.md) and [KANBAN.md](KANBAN.md). I approved the plan before code and decided escalations.

Claude Code wrote the ticket briefs. Pi teams on GPT-6.2 Astra worked in parallel: engineers used ponytail, designers hallmark. Each ran checks, compared test counts and got fresh-context review and two read-only council passes. Design tickets added an accessibility and visual audit. Claude Code reran checks on the exact commit in a clean copy, walked visible changes in a browser and merged.

After the first build, two independent validators, Claude Opus 5.5 and Claude Fable, audited the result. Their findings went back to the teams in two waves, and the validators checked again.

The raw session files are in [ai-sessions/](ai-sessions/), collected with `npm run collect-sessions` and scanned with `npm run secret-scan`.
