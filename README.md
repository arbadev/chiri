# Chiri

Chiri is a Markdown editor with an AI co-author. You can compare two wordings of a passage or ask for another draft before changing a word.

![Three edits in the seed-shelf paragraph: clay strikethroughs for deletions, green underlines for insertions, plus the reason and the Accept and Reject buttons.](docs/suggestion.png)

## Run it

1. From the repository root, with Node.js 24 and npm, run `npm ci`.
2. Run `npm run dev` and open its **localhost** URL. “Demo mode” uses repeatable editing rules, not a model or a key.
3. In the starter note, select “A number of” in the paragraph about the seed shelf. Choose **Ask AI**, then **Improve**. Compare “A number of” with “Several” before accepting.

In demo mode, the instruction `noop` shows the no-change state, and `fail:GeneratorRateLimited` or another of the five failure names in [journey stage 7](docs/user-journey.md#7-when-it-cannot-help) shows that failure.

For the [single-model walkthrough](docs/user-journey.md#11-a-real-model), set one row privately in `.env.local` and restart. These rows keep the provider badge. An organization-scoped Claude key also needs `ANTHROPIC_WORKSPACE_ID` ([live checks](docs/live-checks.md)).

| Provider | Settings |
| --- | --- |
| Claude | `SUGGESTION_PROVIDER=claude` and your own `ANTHROPIC_API_KEY`. Defaults to Haiku 5.5 at low effort; set `CLAUDE_MODEL=claude-opus-5-5` to use Opus instead. |
| OpenRouter | `SUGGESTION_PROVIDER=openrouter`, your own `OPENROUTER_API_KEY`, and `OPENROUTER_MODEL=openai/gpt-6-luna` (optional `OPENROUTER_EFFORT`). Leave `OPENROUTER_MODELS` unset. |

To offer a model menu **instead of the single-model badge**, uncomment the measured `OPENROUTER_MODELS` example in `.env.example` **in your private copy**, then restart. It lists `provider/model` identifiers separated by commas, default first. Append `@none`, `@low` or another supported effort to an entry; an entry without `@effort` sends none of the reasoning settings. Only this list is offered, never the OpenRouter catalogue. The masthead remembers your choice in this browser for the next request; the pending change names the model that answered. Claude and Demo each offer one model, with no menu.

Stop the dev server (Ctrl C), run `npx playwright install chromium` once, then `npm run gate` (about 90 seconds on my machine) for typechecking, lint, unit and browser tests without a paid call.

### Run with Docker

**To share documents between browser profiles**, run `docker compose up --build` from the repository root (Compose 2.24+). Open <http://localhost:3000>, create a document, then open its `/d/<id>` address in the other browser. Both read the same PostgreSQL document. Reload to see a later save; if two writers save from the same revision, one wins and the other keeps their text to copy. This is not live co-editing.

The app waits for the private database and creates its table on startup. `docker compose down` keeps documents in the named volume; **`docker compose down -v` deletes them**. The fixed database credentials in `compose.yaml` are for this local stack only. The database port is not published; the app binds to loopback. Anyone who can reach the app can list, read and edit all its documents: use a trusted tunnel to reach the same server from another device, not a public deployment without access control. For another app port use `PORT=3100 docker compose up --build`.

Provider choice is independent: Compose uses `.env.local` if present and the fake otherwise. Without server `DATABASE_URL`, `npm run dev`, `npm run build && npm start`, and the standalone image keep browser storage. Existing browser documents are not uploaded. To run the standalone demo without a database:

```sh
docker build -t chiri .
docker run --rm -p 127.0.0.1:3000:3000 chiri
```

For a real model, put the provider and key settings from the table above in your private `.env.local`, then run `docker run --rm --env-file .env.local -p 127.0.0.1:3000:3000 chiri`. Docker reads the file at runtime; it is not copied into the image. To change the app port, set `-e PORT=3100` and publish `127.0.0.1:3100:3100` instead.

Shared checks (outside the setup-free gate): `npm run test:postgres` uses `DATABASE_URL` and a fresh temporary schema per test. `npm run test:postgres:race` uses two actual database sessions; point `DATABASE_URL` at a disposable database named `chiri_race_test`, with no URL query options (the check leaves one document there). `SHARED_BASE_URL=http://127.0.0.1:3100 npm run e2e:shared` runs the two-browser proof against a running disposable Compose stack on that port; it creates documents.

## What I built

1. Markdown pasted from VS Code or as plain text becomes headings, lists and prose, and copies back as Markdown; a Theme menu offers five looks.
2. Select words and choose **Ask AI**, or press **Ctrl/⌘ K** for the block holding the cursor. On an empty line, type an idea to draft new Markdown there, including lists and fenced code. On existing text, type an instruction or pick a quick action. Read the tracked change and its reason in place. The model sees the whole document but edits only that passage; the preview isn’t saved.
3. **Accept** replaces the touched blocks in one edit; **Ctrl/⌘ Z** takes it back and **Ctrl/⌘ Shift Z** restores it. **Reject** keeps the original. To refine instead, type a follow-up in the bar and press **Enter**.
4. Each document saves at its own address (in this browser by default, on the server with Compose), and its title in the header opens the others (**Ctrl/⌘ O**): find one by name, go back to the one you came from, or start a new one, named or blank ([journey stage 13](docs/user-journey.md#13-finding-and-making-documents)). Every way out asks before dropping unsaved edits (**Stay** keeps your place and the tab’s history; [stage 12](docs/user-journey.md#12-documents-by-address)).

Dependencies point inward, so the [rules](SPEC.md#42-domain-model) don’t depend on the editor, storage or provider: **app → composition → adapters → application → domain**. `SuggestionGenerator` has demo, Claude and OpenRouter adapters; `DocumentRepository` uses local storage (memory when unavailable), or HTTP to PostgreSQL in shared mode; `CollaborationTransport` is planned, not shipped.

## Where to look

| For | Read |
| --- | --- |
| The app | `README.md`, `src/`, `tests/`, `e2e/` and [the user journey](docs/user-journey.md) |
| The process record | `SPEC.md`, `KANBAN.md`, `design.md`, `AGENTS.md`, `CLAUDE.md`, `.pi/` |
| Submission tooling and the eval | `scripts/`, `ai-sessions/` |

SPEC.md and KANBAN.md are the agents’ brief; you don’t need them to judge the app.

## Trade-offs and what I left out on purpose

One whole proposal in the text lets the writer decide or refine a near miss: no chat, streaming or word-by-word acceptance. Tiptap shows formatting without a preview pane or paid extensions, a local draft needs no accounts or database, documents are found from a slip under the title rather than a page of their own and can’t be deleted, and I kept revision checks, not a history browser ([decision log](SPEC.md#14-decision-log)).

- **Writing and Markdown.** One writer: two tabs detect conflicting saves but don’t merge them. A soft line break becomes a space. Task-list markers, footnotes, unsupported HTML, tables, images and most named entities, such as `&nbsp;`, stay visible as text. Paste Markdown source: from a rendered page, table cells run together and images drop, and a preformatted view becomes one code block. `<` and `>` in prose save and copy as `&lt;` and `&gt;`. Bare URLs and email addresses become explicit links; reference-style links and one-word footnotes become inline links, and unused definitions, such as a `[//]: #` comment, are dropped. Type a link whose address has spaces as `[text](<address>)`, but paste it as Markdown if it has a title or formatting marks in the address.
- **Rare shapes that don’t reload exactly:** bold, italics or strikethrough on code with a letter beside it, formatting on part of a code span, a code span’s leading or trailing space, an empty bullet, a lone `<br>`, a URL inside an HTML block and some code in numbered steps.
- **Suggestions.** A pending proposal survives edits elsewhere, but goes stale when the paragraph, list or quote it touches changes. If a selected word repeats in its paragraph, select more words. Past about 2,500 characters in one paragraph or code block, far-apart edits can show as one whole-block replacement, and very long lists diff slowly. A reply that arrives while you type elsewhere doesn’t scroll the page; Ctrl/⌘ K takes you to it.
- **Demo mode.** A selection picks the sentence to edit, so changes can sit beside the selected words; a real model is asked to change only those. “Shorter” can drop later sentences and “more formal” uses a few fixed phrases. Text or requests the demo doesn’t recognise may get no suggestion.
- **Running it.** The dev server’s network address shows no editor, so try another device with `npm run build && npm start`; without a secure context such as `localhost`, the draft lasts until you reload or close the tab.

## Evaluation: cost, latency and quality

Each request that reaches a provider logs one JSON line with its model, outcome, latency, tokens and estimated cost; anything unreported reads `unavailable`, never 0, and no line holds document text or keys ([SPEC §5.7](SPEC.md#57-cost-and-latency)).

Sixteen synthetic cases check new writing on an empty line (a paragraph, a list and fenced code) as well as whether an edit follows its instruction and keeps its facts and Markdown, including a heading, one list item, a two-turn refinement and a spelling request that needs no edit; hard checks confirm that only the passage changes, nothing is stored before **Accept**, and an edited passage refuses the old suggestion. A valid response alone is not a pass.

```sh
npm run eval                                       # mock: the demo’s rules, no network, no key
SUGGESTION_PROVIDER=claude npm run eval -- --live  # paid: one request per case
```

**Mock, demo rules:** [16/16 pass](docs/eval/demo-k1.json); the three insertions are labelled placeholders built from the idea. Tokens and cost are unavailable. This is a test of the demo, not a model quality result.

**Live, Haiku 5.5 / low:** [16/16 passed](docs/eval/claude-haiku-5-5-low-k1-final.json), including an Alder storage paragraph, a Larch supply list and a Python block that prints `Juniper`. Across 16 calls: **11,691 input / 2,385 output tokens, $0.0023616 estimated, 1,860 ms mean**. The paragraph’s reason still mentions ignoring a note; passing the checks isn’t a human voice score.

**Initial empty-line sample:** [Haiku 5.5 / low](docs/eval/claude-haiku-5-5-low-k1-initial.json) wrote a paragraph on the requested subject. It passed the original checks (1/1, 571 input / 133 output tokens, $0.0001236 estimated, 2,400 ms), but its reason mentioned the prompt. The eval now flags that wording.

**Earlier editing default, 2026-12-02:** [Haiku 5.5 at low effort](docs/eval/claude-haiku-5-5-low-f1-revised.json) passed **13/13** (12 edits, one correct no-change), using **9,367 input / 1,872 output tokens**, **$0.0018727 estimated**, **1,761 ms mean**. On its [first run](docs/eval/claude-haiku-5-5-low-f1.json), “shorter” made a 180-character draft *longer* (184). Told to compare with that latest draft, Haiku returned 163 characters and kept the room, date, time, duration and advance comments. A passing edit still needs a reader: in the library case it turned “a large number of readers” into “readers”, which could broaden who can borrow books.

**Live comparison, 2026-12-02:** [Opus 5.5 at low effort](docs/eval/claude-opus-5-5-low-f1.json) passed **13/13**, including all nine original cases. Across 13 calls: 9,109 input / 1,538 output tokens, **$0.067196 estimated**, **2,263 ms mean**. It kept the meeting’s duration and the volunteers’ safety reason, softened only the selected list item and returned the correctly spelled passage untouched.

**Archived comparison, Claude at low effort (sample size 9 per model), 2026-12-01:** Opus 5.5 against Haiku 5.5 at a list price 40 times lower; cost is estimated from the price table ([results files](docs/eval/)).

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

Both passed the checks then in use. Rescoring those same drafts on the stronger fact checks, before the check on prompt terms in reasons, gave **Opus 9/9, Haiku 7/9**: Haiku dropped the meeting’s duration and the reason “to keep the day safe”. Haiku cost about 1/40 as much on those nine. Use the Opus override for comparison; neither sample proves which voice a writer will prefer. The [human rubric](docs/eval-rubric.md) is unscored; these nine calls do not establish tail latency. The owner deferred the OpenRouter live check on 1 December.

In production I’d watch cost per accepted edit (all generation and refinement spend, discarded attempts included, over accepted edits), with acceptance, rejection and refinement rates apart; acceptance shows usefulness, not correctness. Accepts happen in the browser and aren’t reported yet ([SPEC §5.9](SPEC.md#59-measuring-usefulness-in-production)).

### OpenRouter live — 2026-12-03

The lead ran the deferred check: GPT Luna returned a passing suggestion with token usage through the existing OpenRouter adapter. The lead then ran the 16 eval fixtures twice per model with effort unset. Cost is OpenRouter's reported spend per 1,000 requests, including failed edits. Output totals include reasoning tokens. Median latency is the upper middle observation.

| Model | Passed / 32 | USD / 1,000 | Mean input / output tokens | Median latency |
| --- | ---: | ---: | ---: | ---: |
| `anthropic/claude-haiku-5.5` | 30 | $0.204 | 715 / 266 | 2.1 s |
| `openai/gpt-6.1-terra` | 29 | $1.032 | 371 / 132 | 5.8 s |
| `deepseek/deepseek-v4.1-flash` | 28 | $0.195 | 394 / 244 | 1.9 s |
| `anthropic/claude-sonnet-5.5` | 27 | $2.756 | 715 / 133 | 2.1 s |
| `openai/gpt-6-luna` | 26 | $0.120 | 371 / 165 | 3.4 s |
| `mistralai/mistral-small-2603` | 16 | $0.078 | 362 / 68 | 1.2 s |

Haiku passed four more cases than Luna here; Luna used about half the input tokens and cost less, but its median response was slower.

The lead compared three Luna settings over two 32-request batches each. For unset, the first batch is the Luna row above. For `low` and `none`, the second batch was run after allowing one correct no-change phrase in the `spelling-only` check. The table pools the results as originally scored; older batches used the narrower phrase check.

| Luna effort | Passed / 64 (batch counts) | USD / 1,000 | Mean input / output tokens | Median latency |
| --- | ---: | ---: | ---: | ---: |
| Unset | 57 (26 + 31) | $0.120 | 371 / 166 | 3.1 s |
| `low` | 58 (30 + 28) | $0.100 | 371 / 126 | 2.8 s |
| `none` | 58 (29 + 29) | $0.070 | 371 / 66 | 1.2 s |

Among settings within one pass of the best, choose the fewest output tokens, then the lower median latency. `none` tied for most passes and used 60% fewer output tokens than unset, so `.env.example` uses it for GPT Luna. It dropped the reason “to keep the day safe” in all four `selection-paragraph` attempts. There is no effort default in code.

To repeat a 32-request batch, keep your key in `.env.local`, leave `OPENROUTER_MODELS` unset, use the row's model, and run the paid eval twice with separate `--out` files. For an unset run, leave `OPENROUTER_EFFORT` empty or remove the line in `.env.local`, and clear any non-empty shell value; for a set run, pass the row's value to each command.

```sh
SUGGESTION_PROVIDER=openrouter OPENROUTER_MODEL=openai/gpt-6-luna npm run eval -- --live --out /tmp/luna-r1.json
```

A batch of 32 requests shows fixture passes and usage on this workload, not production acceptance, human quality or tail latency; the same unset request shape passed 26 and 31 times in two batches, so a small pass gap is not a reliable ranking.

## How I used AI

**Names.**

- **Pi**: an open-source terminal coding agent ([earendil-works/pi](https://github.com/earendil-works/pi)), here on OpenAI’s GPT-6.2 Astra.
- **ponytail**: a skill for the smallest complete change ([DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail)).
- **hallmark**: a design skill that set `design.md` and audited each screen ([Nutlope/hallmark](https://github.com/Nutlope/hallmark)).
- **The taste skill**: an audit-first design skill, used for the themes ([leonxlnx/taste-skill](https://github.com/leonxlnx/taste-skill)).
- **The council**: three read-only advisors ([profiles](.pi/agents/)), engineer, experience and skeptic, two or three of whom check each ticket in two passes.
- **Firstmate**: the orchestrator that launched the workers in isolated worktrees and merged their branches.
- **The worktree pool**: one disposable checkout per worker (`.treehouse` in the session paths).

**What I decided.**

- **30 November, planning:** four cards (the editor, OpenRouter, many documents, co-editing), three ports, Effect at the boundaries, Claude before OpenRouter ([decision log](SPEC.md#14-decision-log)), and “never log” the key. I approved the plan before implementation.
- **The same night:** Pi teams with ponytail and hallmark, and a ticket merges only after clean checks, review and council.
- **1 December, morning:** polish and harden, with Claude Opus 5.5 and Claude Fable to “validate the results”.
- **Late afternoon:** Claude Code at maximum effort for the rest; a user journey that a browser test follows.
- **Evening, after my first try:** an Ask button that says what it does, a taste-skill pass with themes, and cards 3 and 4.
- **Evening:** I deferred the OpenRouter check and delegated the open calls; my lead agent (a Claude Code session) narrowed the stale rule, set the archive’s masks and worded the time statement.
- **Later:** a second polishing round on Claude Opus 5.5 (“keep the seniority bar high”) that measures cost, latency and quality.

**What the agents did.** The lead compared editors, proposed Tiptap and drafted the spec and board; through Firstmate it briefed each ticket, re-ran its gate on a clean copy, walked visible changes and merged. Pi teams built cards 1 and 2 and the first fixes; Claude Code workers did the rest; Claude validators checked the product between waves of tickets.

**How to check.** The raw session files are committed under [`ai-sessions/`](ai-sessions/). [GUIDE.md](ai-sessions/GUIDE.md), generated at publication, indexes the files, points to my messages by line number and lists commits matched to recorded commands. [The session README](ai-sessions/README.md) explains checksum verification; [KANBAN.md](KANBAN.md) holds the tickets.

## Time and history

Planning began on 30 November at 22:22 local time (UTC−5), and the first commit is at 00:14 on 1 December. With several agent teams in parallel, cards 1 and 2 were merged by about 10:00, already past the 4 to 6 hours the assignment suggests; the rest was deliberate, as I asked for two polishing rounds and opened cards 3 and 4. My own hours were not tracked; the session index points to the original messages, which record their times.

When this section was written, the history held 175 commits, the latest at 23:46. Teams were rebased onto main, so author dates are not in order; main is never rewritten, because the sessions refer to its hashes (a branch’s hashes from before its rebase or amend are not in it).

## Three risks I’m naming, not fixing

1. **Hardening past the brief.** The demo generator took 21 commits (220 lines) and the secret scanner 26 (303), against 10 (158) for the OpenRouter adapter, the provider the assignment gives a key for.
2. **The interactive core is the least reviewable code:** `suggestion/flow.ts`, `words()` in `suggestion/decorations.ts` and `connect()` in `editor-surface.tsx`, under `src/adapters/inbound/editor/`. Card 3 grew that file from 273 lines to 559 with the documents menu; a header comment explains how it switches documents, and paste and copy moved to `markdown/clipboard.ts`; `connect()` is 213 lines, down from 262. Browser tests guard its behaviour, not its readability; I’d simplify it first.
3. **The session files make the clone large:** about 1.6 GB on disk, including helper and validator transcripts. Their bytes change only to mask credentials, home paths outside this project, account identifiers and a private list of names, including my account’s email and connected services ([ai-sessions/README.md](ai-sessions/README.md)).

## What I would do differently with more time

Reviews earned their cost on what a writer touches, but hardened past need wherever a finding was cheap to test (risk 1). Those are what I’d cut first: the demo to a few rules that otherwise answer “no change”, the scanner to the key formats and private details these sessions hold.
