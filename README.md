# Chiri

Chiri is a Markdown editor that shows an AI co-author’s changes in place before you decide what to keep.

<img src="docs/suggestion.png" width="520" alt="Three edits in the seed-shelf paragraph: clay strikethroughs for deletions, green underlines for insertions, plus the reason and the Accept and Reject buttons.">

## Run it

1. In a fresh clone with Node.js 24 or later, run `npm ci && cp .env.example .env.local`.
2. In your private `.env.local`, set `SUGGESTION_PROVIDER=openrouter` and fill in `OPENROUTER_API_KEY`. Keep `OPENROUTER_MODEL=openai/gpt-6-luna` and `OPENROUTER_EFFORT=none` from the example.
3. Run `npm run dev -- --hostname 127.0.0.1`. Open the printed URL, select “A number of” in the starter note and choose **Ask AI → Improve**.

**No key?** Run `npm ci` and `npm run dev` without creating `.env.local`, or set `SUGGESTION_PROVIDER=fake` if you already copied it. Try the same edit: Demo mode proposes “Several” using fixed rules, not a model.

**Claude instead?** In `.env.local`, set `SUGGESTION_PROVIDER=claude` and fill in `ANTHROPIC_API_KEY`, then start or restart with the loopback command above. It defaults to Haiku 5.5 at low effort. An organization-scoped key also needs `ANTHROPIC_WORKSPACE_ID` ([live checks](docs/live-checks.md)).

## What I built

- **Write in Markdown.** Paste Markdown or format as you type; copy it back as Markdown. Pick a look from the Theme menu.
- **Ask for an edit in place.** Select words, or press **Ctrl/⌘ K** in a block. Give the co-author an idea on an empty line or a change to make on existing text. Read the tracked change and its reason, then **Accept**, **Reject** or type a refinement and press **Enter**. **Ctrl/⌘ Z** undoes an accepted change.
- **Keep more than one draft.** Use the title or **Ctrl/⌘ O** to find, switch or start a document. Each has its own address.
- **Write together.** Open a draft’s address in a private window on the same app and type in both. See the other writer’s name and caret. Only the person who asked sees the suggestion before it’s accepted.
- **Choose the model.** With OpenRouter, uncomment the `OPENROUTER_MODELS` example in your private config and restart. The list replaces the single-model settings. An entry with `@effort` sets its own effort; without it, the request omits reasoning settings. The header remembers the choice in this browser, and the suggestion names the model that answered.

## Trade-offs and what I left out on purpose

I kept the main flow to one proposal in the text: no chat, streaming or word-by-word acceptance. The provider receives the document and is asked to edit a passage. A selection guides the edit; it does not guarantee that nearby words stay unchanged. The demo only knows a few kinds of edits. No accounts, document deletion or history browser.

Markdown is not a byte-for-byte round trip: for example, soft line breaks become spaces, reference links become inline links and table, image and task-list syntax stays plain text. Paste Markdown source, not a rendered page. See [the writing and Markdown walk](docs/user-journey.md) for details.

### Run with Docker

I added live co-editing so two people could write in one draft, and Docker with PostgreSQL so a shared library would survive a restart. All are optional: `npm run dev` needs no second writer, container or database. The extras took time away from the writing flow and added save races, reconnects and undo cases to test.

- **Default: browser storage.** Copy the document’s URL from the address bar to another browser that can reach the same app. Both writers save their own copies, and the app relays live edits. After a server restart or if the relay has forgotten the draft, a guest with no copy waits until a browser with one opens it.
- **Optional: shared storage.** Run `docker compose up --build` (Compose 2.24+), open <http://localhost:3000>, and create or open a draft. Both browsers can open the shared library and see live edits without reloading. PostgreSQL saves the text and its edit history together. It does not import browser drafts. Use `PORT=3100 docker compose up --build` for a different port.

Compose reads `.env.local` if present and publishes only on loopback. Anyone who can reach the app can list, read and edit **every** shared document. Use a trusted server, not a public deployment. `docker compose down` keeps the documents; **`docker compose down -v` deletes them**. In browser mode, anyone with the document link and access to the app can edit that draft.

### Co-editing limits

- The supported case is two writers on one app process; deleting a block or changing its kind while someone types in it can lose those words.
- Changes to a proposal’s passage can disable Accept; Regenerate asks about the current words rather than applying the old edit.
- When one update replaces a block in place, Regenerate can target the replacement; an update that edits the passage and creates a unique copy of the old text can move the marks to that copy.
- In shared storage, you cannot withdraw a sent Accept while its result is unknown, but you can keep writing outside its passage.
- One Undo takes back the confirmed Accept, not the other writer’s inserts; it can revive a letter both writers deleted, and reload resets undo history.
- If only letters were removed and the shared save reply was lost, the store cannot tell who removed them, so the editor does not offer to undo that deletion.
- The editor can ignore a jump to the very start within 200 ms of gaining focus.
- The relay and shared saves cap edit history at 2 MiB, independent of Markdown length; browser copies are subject to browser storage quotas.

See [SPEC §9](SPEC.md#9-real-time-co-editing-card-4) for joining, recovery and the remaining limits. If a save warning remains, copy your words before leaving.

## Checks and code

Run `npx playwright install chromium` once, then `npm run gate` for typechecking, lint, unit and browser tests. These checks use the fake provider. `npm run secret-scan` checks the tracked files.

Database checks are separate. Set `DATABASE_URL` for `npm run test:postgres` (temporary schemas) or `npm run test:postgres:race` (a disposable `chiri_race_test` database, no URL query options, leaves two documents). For `SHARED_BASE_URL=http://127.0.0.1:3100 npm run e2e:shared`, start a disposable Compose stack on that port in demo mode (`SUGGESTION_PROVIDER=fake`); the suite sends requests and creates documents there.

[User journey](docs/user-journey.md) · [Spec and decisions](SPEC.md#14-decision-log) · [Tickets](KANBAN.md)

The editor, storage and model adapters sit outside the document and suggestion rules. The live relay uses Yjs updates over POST and server-sent events in both storage modes.

## Evaluation: cost, latency and quality

`npm run eval` uses the fake with no network. The [16 fixtures](docs/eval/demo-k1.json) cover drafting paragraphs, lists and code, and editing, refining and declining to change text. The checks test scope, facts and Markdown, and that no suggestion saves before Accept. They do not measure human preference.

### OpenRouter live — 2026-12-03

The lead ran the 16 fixtures twice per model, with effort unset. Spend per 1,000 requests includes failed edits; output totals include reasoning tokens. Median latency is the upper middle observation.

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

[Haiku 5.5 / low](docs/eval/claude-haiku-5-5-low-k1-final.json) passed 16/16 in the later writing and editing sample: 11,691 input and 2,385 output tokens, $0.0023616 estimated, 1,860 ms mean. Rescoring the [older nine-case runs](docs/live-checks.md#live-provider-checks) with stronger fact checks gave Opus 9/9 and Haiku 7/9. The [human rubric](docs/eval-rubric.md) is still unscored.

See [live checks](docs/live-checks.md) to repeat a paid fixture. For an OpenRouter batch, use the OpenRouter settings above. Leave `OPENROUTER_MODELS` unset and set the row’s model and effort (empty for unset). Run `npm run eval -- --live --out /tmp/luna-r1.json` twice with different output paths. The app reports model, outcome, latency, usage and cost per provider request, never document text or keys; missing usage is not zero ([SPEC §5.7](SPEC.md#57-cost-and-latency)).

## How I used AI

I approved the plan first. The lead compared editors and proposed Tiptap, then used Firstmate to run tickets in isolated worktrees. Pi and Claude Code workers used small diffs, fresh reviews and repeatable gates. Ponytail kept changes narrow; Hallmark and the taste skill helped with the writing surface and themes. Early tickets used a read-only council. On 3 December I moved the remaining review to an audit of main.

**Archive pending.** [The session README](ai-sessions/README.md) describes collection, masking and verification. This snapshot has the tooling and source list, not the raw transcripts, checksums or generated index.

## Time and history

The first commit (`094d45e`) is from 1 December at 00:14 UTC−5. The OpenRouter adapter and switching test were in git by 08:51 that morning. I continued with polish, multiple documents and co-editing. The work ran past the suggested 4–6 hours; I did not track my own hours.

At `2baad21` on 3 December at 15:53 UTC−5, main had 313 reachable commits. Of the 73 tickets with a Status line, 72 were Done. At that commit, 1,088 unit tests and 403 Chromium tests passed. QA-5 adds two browser tests and closes the last ticket in that count. The main audit’s follow-ups are tracked separately in KANBAN.

## Three risks I’m naming, not fixing

1. **Hardening past the brief.** At `2baad21`, the demo generator had 27 file-touching commits and 245 lines, and the scanner 27 and 303, against 14 and 175 for the OpenRouter adapter.
2. **The hardest code to review is on the writing path.** Suggestion flow, word-level diffs and the editor’s `connect()` carry risks across typing, focus and save boundaries. At `2baad21`, `editor-surface.tsx` is 797 lines and `connect()` is 378. Browser tests cover behavior, not readability.
3. **The raw session archive will make a larger clone.** Masking preserves the transcripts for review, but collection and secret checks still need to pass before publication. This snapshot does not contain the archive.

## What I would do differently with more time

I’d keep the initial build to writing and one OpenRouter edit, then watch a new writer try it without instructions. I’d spend less time growing the demo rules and use saved drafts to judge whether real edits keep the writer’s voice and facts.

For co-editing I’d watch two writers on real devices work through a dropped connection and see whether each can tell what was saved. I’d use what they miss to simplify saving, review and Undo before adding more ways to share.
