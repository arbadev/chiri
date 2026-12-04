# Chiri

Chiri is a Markdown editor that shows an AI co-author’s changes in place before you decide what to keep.

<img src="docs/suggestion.png" width="520" alt="Three edits in the seed-shelf paragraph: clay strikethroughs for deletions, green underlines for insertions, plus the reason and the Accept and Reject buttons.">

## Videos

Two videos explain how the product works: [part 1 of 2](https://www.loom.com/share/4759f57b2f7549d3ac71093b5e7bddf2) and [part 2 of 2](https://www.loom.com/share/41d064064bb24cf3a307c0880bdcd2ea).

## Run it

1. In a fresh clone with Node.js 24 or later, run `npm ci && cp .env.example .env.local`.
2. In your private `.env.local`, set `SUGGESTION_PROVIDER=openrouter` and fill in `OPENROUTER_API_KEY`. Keep `OPENROUTER_MODEL=openai/gpt-6-luna` and `OPENROUTER_EFFORT=none` from the example.
3. Run `npm run dev -- --hostname 127.0.0.1`. Open the printed URL, select “A number of” in the paragraph under the starter note's instructions and choose **Ask AI → Improve**.

**No key?** Run `npm ci` and `npm run dev` without creating `.env.local`, or set `SUGGESTION_PROVIDER=fake` if you already copied it. Try the same edit: Demo mode proposes “Several” using fixed rules, not a model.

**Claude instead?** In `.env.local`, set `SUGGESTION_PROVIDER=claude` and fill in `ANTHROPIC_API_KEY`, then start or restart with the loopback command above. It defaults to Haiku 5.5 at low effort. An organization-scoped key also needs `ANTHROPIC_WORKSPACE_ID` ([live checks](docs/live-checks.md)).

## What I built

- **Write in Markdown.** Paste Markdown or format as you type; copy it back as Markdown. Pick a look from the Theme menu.
- **Ask for an edit in place.** Select words, or press **Ctrl/⌘ K** in a block. Give the co-author an idea on an empty line or a change to make on existing text. Read the tracked change and its reason, then **Accept**, **Reject** or type a refinement and press **Enter**. **Ctrl/⌘ Z** undoes an accepted change in the same editor session.
- **Give a command.** Type `/` on an empty line, over selected words or in Ask AI's field to list commands such as Shorten, Proofread or Translate; the tones Formal, Friendly, Confident and Plain are under **Tone**. A command sends a tested instruction, and your own words can follow its name.
- **Keep more than one draft.** Use the title or **Ctrl/⌘ O** to find, switch or start a document. Each has its own address.
- **Write together.** Open a draft’s address in a private window on the same app and type in both. See the other writer’s name and caret. Only the person who asked sees the suggestion before it’s accepted.
- **Choose the model.** With OpenRouter, uncomment the `OPENROUTER_MODELS` example in your private config and restart. The list replaces the single-model settings. An entry with `@effort` sets its own effort; without it, the request omits reasoning settings. The header remembers the choice in this browser, and the suggestion names the model that answered.

<img src="docs/model-menu.png" width="520" alt="The editor with the document “A Fish-First Cooking Book” open and the model menu showing four models: GPT Luna, checked and noted as low cost in our tests, then Claude Haiku 5.5, DeepSeek V4.1 Flash and GPT 6.1 Terra.">

The assessment’s OpenRouter key was used so that a writer can switch the co-author between models: GPT Luna, Claude Haiku 5.5, DeepSeek V4.1 Flash and GPT 6.1 Terra; this picture was taken on 4 December 2026, before that key expired. The provider is a setting, `SUGGESTION_PROVIDER`, so the same app runs on OpenRouter, on the Claude adapter or on the demo co-author; with an OpenRouter key of your own and the `OPENROUTER_MODELS` example uncommented, the menu appears as shown.

## Trade-offs and what I left out on purpose

I kept the main flow to one proposal in the text: no chat, streaming or word-by-word acceptance. The provider receives the document and is asked to edit a passage. A selection guides the edit; it does not guarantee that nearby words stay unchanged. The demo only knows a few kinds of edits. No accounts, document deletion or history browser. Anyone who can reach the server can use its AI key, and plain `npm run dev` listens on every network interface; the key commands above add `--hostname 127.0.0.1` to keep it local.

The document’s accessible value still contains a suggestion’s reason and control labels, because the review bar is drawn inside the editor; lifting it out is a larger change, not done.

Markdown is not a byte-for-byte round trip: for example, soft line breaks become spaces, reference links become inline links and table, image and task-list syntax stays plain text. Paste Markdown source, not a rendered page. See [the writing and Markdown walk](docs/user-journey.md) for details.

### Run with Docker

I added live co-editing so two people could write in one draft, and Docker with PostgreSQL so a shared library would survive a restart. All are optional: `npm run dev` needs no second writer, container or database. The extras took time away from the writing flow and added save races, reconnects and undo cases to test.

- **Default: browser storage.** Copy the document’s URL from the address bar to another browser that can reach the same app. Both writers save their own copies, and the app relays live edits. After a server restart or if the relay has forgotten the draft, a guest with no copy waits until a browser with one opens it.
- **Optional: shared storage.** Run `docker compose up --build` (Compose 2.24+), open <http://localhost:3000>, and create or open a draft. Both browsers can open the shared library and see live edits without reloading. PostgreSQL saves the text and its edit history together. It does not import browser drafts. Use `PORT=3100 docker compose up --build` for a different port.

Compose reads `.env.local` if present and publishes only on loopback. Use a trusted server, not a public deployment. `docker compose down` keeps the documents; **`docker compose down -v` deletes them**. In browser mode, anyone with the document link and access to the app can edit that draft.

### Co-editing limits

- Shared storage has no accounts. As the invitation says, anyone who can reach the server can open and edit **every** shared document. A new document must start at revision 0 and each save must name the next one, so no request can push a document so high that no later save fits; a document an earlier version let that happen to can only be repaired in the database.
- Deleted words stay readable on the server until it restarts, even in a document only you have open, to anyone with its address: every open document’s edits pass through the live relay, which keeps them in memory.
- A hidden or covered window stays in the other writers’ headers while its browser holds at most four Chiri pages. With more, or where the browser has no Web Locks (plain HTTP at a network address), a hidden page leaves until it is shown again, as it also does if its connection drops while hidden. A writer whose network dies without closing the connection stays listed until the server notices, which can take minutes.
- The supported case is two writers on one app process; deleting a block or changing its kind while someone types in it can lose those words.
- In browser storage, if a copy left by a closed tab cannot merge, its backup stays in that browser. The app does not show it.
- Accept rechecks the stored passage even if a peer edit has not arrived live. Changes neither received nor saved cannot be checked. If the passage changed but is still identifiable, Accept is disabled and Regenerate asks about the current words.
- When one update replaces a block in place, Regenerate can target the replacement; an update that edits the passage and creates a unique copy of the old text can move the marks to that copy.
- In shared storage, you cannot withdraw a sent Accept while the store’s answer is unknown, but you can keep writing outside its passage.
- Undo works on a confirmed Accept only in the same editor session, not after reloading or reopening. It keeps the other writer’s inserts but can revive a letter both writers deleted.
- If only letters were removed and the shared save reply was lost, the store cannot tell who removed them, so the editor does not offer to undo that deletion.
- The editor can ignore a jump to the very start within 200 ms of gaining focus.
- Writers whose carets sit at one spot share one name flag with “+N”; flags a letter or two apart can still overlap.
- The relay and shared saves cap edit history at 2 MiB, independent of Markdown length; browser copies are subject to browser storage quotas.

See [SPEC §9](SPEC.md#9-real-time-co-editing-card-4) for joining, recovery and the remaining limits. If a save warning remains, copy your words before leaving.

## Checks and code

Run `npx playwright install chromium` once, then `npm run gate` for typechecking, lint, unit and browser tests. These checks use the fake provider. `npm run secret-scan` checks the tracked files.

Database checks are separate. Set `DATABASE_URL` for `npm run test:postgres` (temporary schemas) or `npm run test:postgres:race` (a disposable `chiri_race_test` database, no URL query options, leaves two documents). For `SHARED_BASE_URL=http://127.0.0.1:3100 npm run e2e:shared`, start a disposable Compose stack on that port in demo mode (`SUGGESTION_PROVIDER=fake`); the suite sends requests and creates documents there.

[User journey](docs/user-journey.md) · [Spec and decisions](SPEC.md#14-decision-log) · [Tickets](KANBAN.md)

The editor, storage and model adapters sit outside the document and suggestion rules. The live relay uses Yjs updates over POST and server-sent events in both storage modes.

## Evaluation: cost, latency and quality

`npm run eval` uses the fake with no network. The [16 fixtures](docs/eval/demo-k1.json) cover drafting paragraphs, lists and code, and editing, refining and declining to change text; 14 more give each command a case and keep one command in the note's text, unfollowed. The fake answers the 4 that use Improve, Shorten or Formal and names the other 10 for `--live`. `--live --writing` runs a [writing set](tests/fixtures/ai/writing/) of twelve passages a reviewer would try: 174 requests, refinement chains included. The checks test scope, facts and Markdown, that tones read differently, and that no suggestion saves before Accept. They do not measure human preference.

The [model comparison](docs/model-comparison.md) judged ten model configurations blind on 4 December, with costs. It would make GPT Luna at effort `low` the default, beside Claude Haiku 5.5. The app keeps GPT Luna at effort `none`, with the four-model list as its example: the comparison's preference was not applied, because the assessment's key expired before it could be tested again on the final wording.

### Writing set on GPT Luna — 2026-12-04

AI-7 ran the writing set three times on `openai/gpt-6-luna`, effort `none` (the `.env.example` setting), before and after rewriting the prompt. The assessment’s OpenRouter key expired on 4 December 2026 at about 16:33 UTC, and every figure in this section was measured before then. Because of it, three things were not measured: the rules, taller and trip passages beyond their Improve and tones, the old prompt on Haiku, DeepSeek and Terra, and a walk through the editor on a real model. The table compares the nine passages measured in full; the tone row covers all ten text passages, three from tone-only runs.

| Nine passages, three samples | Before | After |
| --- | ---: | ---: |
| Requests passing every check | 69% | 90% |
| No change, when nothing should change | 59% | 100% |
| Facts, links, code and Markdown kept | 94% | 97% |
| Same verdict in all three samples | 80% | 90% |
| Passages of ten where the tones read differently | 1, 2, 1 | 6, 7, 7 |

[Recorded drafts](docs/eval/luna-none-writing-final.json) let the tests recheck the tone and no-change rows; the other figures come from the run logs, kept outside the repository. Tones never differ on a heading, Plain can match Improve on text already plain, and Improve still reworded the already-good note in two of three samples. The eval suite passed 28 of 30 before (today's checks) and 30 and 29 after. Median latency stayed 1.2 s; the longer prompt costs $0.106 per 1,000 requests, up from $0.086. On the new prompt, Haiku 5.5 passed 28, DeepSeek V4.1 Flash 29 and GPT 6.1 Terra 29 of the 30.

### OpenRouter live — 2026-12-03

In these historical results recorded at `9794c6a`, the lead ran the 16 fixtures twice per model, with effort unset. Spend per 1,000 requests includes failed edits; output totals include reasoning tokens. Median latency is the upper middle observation.

| Model | Passed / 32 | USD / 1,000 | Mean input / output tokens | Median latency |
| --- | ---: | ---: | ---: | ---: |
| `anthropic/claude-haiku-5.5` | 30 | $0.204 | 715 / 266 | 2.1 s |
| `openai/gpt-6.1-terra` | 29 | $1.032 | 371 / 132 | 5.8 s |
| `deepseek/deepseek-v4.1-flash` | 28 | $0.195 | 394 / 244 | 1.9 s |
| `anthropic/claude-sonnet-5.5` | 27 | $2.756 | 715 / 133 | 2.1 s |
| `openai/gpt-6-luna` | 26 | $0.120 | 371 / 165 | 3.4 s |
| `mistralai/mistral-small-2603` | 16 | $0.078 | 362 / 68 | 1.2 s |

The lead also ran two 32-request batches per Luna effort setting. For `low` and `none`, the second batch accepted one more valid no-change phrase in the spelling check. These are the original scores, not a rescored comparison.

| Luna effort | Passed / 64 (batch counts) | USD / 1,000 | Mean input / output tokens | Median latency |
| --- | ---: | ---: | ---: | ---: |
| Unset | 57 (26 + 31) | $0.120 | 371 / 166 | 3.1 s |
| `low` | 58 (30 + 28) | $0.100 | 371 / 126 | 2.8 s |
| `none` | 58 (29 + 29) | $0.070 | 371 / 66 | 1.2 s |

I kept `none` in `.env.example`: it tied for most passes and used fewer output tokens. It still dropped “to keep the day safe” in all four attempts at one fixture. OpenRouter has no effort default in Chiri’s code; Claude defaults to `low`. A small pass gap is not a reliable ranking: the two unset Luna batches passed 26 and 31 cases.

### Claude and repeat runs

[Haiku 5.5 / low](docs/eval/claude-haiku-5-5-low-k1-final.json) passed 16/16 in the writing and editing sample on `d5aca70`: 11,691 input and 2,385 output tokens, $0.0023616 estimated, 1,860 ms mean. Rescoring the [older nine-case runs](docs/live-checks.md#live-provider-checks) with stronger fact checks gave Opus 9/9 and Haiku 7/9. The [human rubric](docs/eval-rubric.md) is still unscored.

See [live checks](docs/live-checks.md) to repeat a paid fixture. For an OpenRouter batch, use the OpenRouter settings above. Leave `OPENROUTER_MODELS` unset and set the row’s model and effort (empty for unset). Run `npm run eval -- --live --out /tmp/luna-r1.json` twice with different output paths. The app reports model, outcome, latency, usage and cost per provider request, never document text or keys; missing usage is not zero ([SPEC §5.7](SPEC.md#57-cost-and-latency)).

## How I used AI

I approved the plan first. The lead compared editors and proposed Tiptap, then used Firstmate to run tickets in isolated worktrees. Pi and Claude Code workers used small diffs, fresh reviews and repeatable gates. Ponytail kept changes narrow; Hallmark and the taste skill helped with the writing surface and themes. Early tickets used a read-only council.

On 3 December I moved the review to main; the interface and engineering audits at `2baad21` found 13 issues each. The worst was Accept writing an out-of-date suggestion over the other writer’s stored words; ENG-12 to ENG-14 and DSN-7 fixed that and the other issues we took up; DSN-9 then took up the five interface findings left open, with two limits noted above. Still unfixed in engineering: tests that don’t independently parse exported Markdown, removed models still offered in long-open tabs, repeated serialization for empty-line drafts, a second download on shared open, two parses per browser-library record, reveal and scroll mixed with Accept, and about 45 removable lines of fallback and encoding code identified in the audit.

The published repository includes the [raw AI sessions](ai-sessions/), unchanged except for masking credentials and private details, with a [generated index](ai-sessions/GUIDE.md) and [checksums](ai-sessions/CHECKSUMS.txt). To skip that folder on a host that supports partial clone, replace `<repository-URL>` and run:

```sh
git clone --filter=blob:none --sparse "<repository-URL>" chiri
git -C chiri sparse-checkout set --no-cone '/*' '!/ai-sessions/'
```

## Time and history

The first commit (`094d45e`) is from 1 December at 00:14 UTC−5. The OpenRouter adapter and switching test were in git by 08:51 that morning. I continued with polish, multiple documents and co-editing. The work ran past the suggested 4–6 hours; I did not track my own hours.

At `bbd099a`, the last product commit, main had 324 reachable commits. Of the 77 tickets with a Status line at that commit, 73 were marked Done and the four landed audit fixes still said To do; this closing pass marks them and QA-6 Done, so all 78 are Done. At that commit 1,105 unit tests and 437 Chromium tests passed. The separate shared-storage suite at `bbd099a` has 45 tests and five opt-in stop-and-start cases.

## Three risks I’m naming, not fixing

1. **Hardening past the brief.** At `bbd099a`, the demo generator had 27 file-touching commits and 245 lines, and the scanner 27 and 303, against 14 and 175 for the OpenRouter adapter.
2. **The hardest code to review is on the writing path.** At `bbd099a`, the 850-line editor surface includes a 409-line `connect()`. Suggestion flow and word-level diffs add two more hard reads: `connectSuggestion()` is 380 lines and `words()` is 72. Browser tests cover behavior, not readability.
3. **The raw session archive makes a full clone roughly 700 MB to download.** The lead measured the Git-compressed size on 3 December 2026, before the last sessions.

## What I would do differently with more time

I’d start with writing and one OpenRouter edit, then watch a new writer try it without instructions. I’d spend less time on demo rules and use saved drafts to see whether real edits keep the writer’s voice and facts. For co-editing I’d watch two writers on real devices lose a connection, then simplify saving, review and Undo around what they couldn’t tell.

### What I’d build with more time

1. Document templates. Start from a blank document or choose a template for a project brief, meeting notes, or an SOP. Each template is regular Markdown users can edit freely.
2. Projects and books. Group related documents into folders so users can keep specs, notes, and drafts together. Add custom ordering so a collection can also work as a book with chapters.
3. Export. Download the original Markdown or a formatted PDF. Export only the current document, not pending AI suggestions, so users can share a copy without granting access to the original.
4. Accounts and sharing. Add sign-in and sessions, with three roles per document: editors can edit and apply AI suggestions, commenters can leave feedback without changing the text, and viewers can only read. Enforce those permissions on the server.
5. Markdown extensions. Start with a curated set: Mermaid diagrams, math notation, and code highlighting. Make sure they render consistently in preview and PDF before supporting third-party plugins.

I’d ship templates and Markdown export first. They make the editor more useful right away without requiring accounts or changing the AI review flow.
