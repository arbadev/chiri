# Live provider checks

Run these by hand from the project root **where the owner keeps `.env.local`**. No server is needed. `npm run eval` alone is the free mock run on the deterministic fake; only `--live` sends paid requests, one per selected fixture. Start with one fixture and check the budget before running more or retrying. Live runs are not part of `npm run gate`.

1. **Check key presence without making a request:**

   ```sh
   npm run eval -- --status
   ```

   Look for `ANTHROPIC_API_KEY: set` before the Claude run or `OPENROUTER_API_KEY: set` before the OpenRouter run. `missing` for the other provider is fine. If the chosen key is missing, stop: the owner sets it privately in `.env.local`, never in a command, chat, or tracked file. `set` confirms presence, not validity.

   If every Claude fixture says `GeneratorMisconfigured` even though the key is set, check its workspace scope. Anthropic returns HTTP 400 if an organization-scoped key is used without selecting a workspace. Set `ANTHROPIC_WORKSPACE_ID` privately in `.env.local` to a workspace the key can access, or switch to a key scoped to one workspace and leave the variable unset or empty. A configured ID must contain only printable ASCII without spaces. `--status` shows only `set` or `missing`; neither the ID nor the provider's error text is printed. Both adapters enforce the same 60-second deadline; the former `CLAUDE_TIMEOUT_MS` setting is ignored.

2. **Run the chosen provider** (POSIX shell). For OpenRouter, the copied `.env.example` already sets `OPENROUTER_MODEL` to a model supporting strict JSON-schema output. Keep it or choose another compatible model. Claude uses the writer’s own Anthropic key and defaults to `claude-haiku-5-5` at low effort; set `CLAUDE_MODEL=claude-opus-5-5` to use Opus instead. These overrides select a provider for one command without changing source or the running app:

   With `OPENROUTER_MODELS` set, each writer chooses a model in their own browser. Two writers in one document on 4 December 2026, before the assessment’s OpenRouter key expired:

   <img src="model-menu-writer-green.png" width="420" alt="The writer Green in the document “A Fish-First Cooking Book”, with Blue also there, and the model menu open on GPT Luna, Claude Haiku 5.5, DeepSeek V4.1 Flash and GPT 6.1 Terra."> <img src="model-menu-writer-blue.png" width="420" alt="The same document as the writer Blue sees it, with Green also there and the same model menu open on GPT Luna.">

   ```sh
   SUGGESTION_PROVIDER=claude npm run eval -- --live --only shorten --show
   ```

   ```sh
   SUGGESTION_PROVIDER=openrouter npm run eval -- --live --only shorten --show
   ```

   `--only` takes one fixture name (from `tests/fixtures/ai/` or `tests/fixtures/ai/eval/`, without the extension). An unknown or repeated selection is rejected before HTTP. Omit `--only` to send one request for each of the sixteen eval fixtures, or add `--contract` for the sixteen contract fixtures instead. The separate `--only near-limit` latency probe asks for all 19,910 characters back under the same 60-second deadline; run it only with explicit budget, preferably without `--show`. It is never part of the default run. With `--show`, each schema-valid decoded draft is printed as a JSON line, even on a structural failure so you can judge the edit. Check scope, voice, language, Markdown and the one-sentence reason. If either field contains a configured credential, the whole draft is withheld and the check fails. Invalid or truncated responses are never printed.

3. **Record the result.** Every fixture must say `PASS`, and the command must exit 0. Keep the fixture lines: they show the provider, serving model, outcome, quality per dimension (`structure` for a contract fixture), hard checks, reported input/output tokens, cost in US dollars and latency. For Claude, itemized `usage.iterations` are summed across attempts (not added to the serving attempt a second time); otherwise top-level counts are used. Cost is `(estimate)` from the price table in `src/adapters/outbound/suggestion/prices.ts` or `(reported)` by OpenRouter, and `unavailable` when it cannot be known: a Claude refusal or a fallback that ran two models, cache tokens without a reported cost, OpenRouter with your own provider key (BYOK), or an unpriced model. Recorded on 2026-12-01 with the former `npm run ai:check`, whose lines had no outcome, quality, cost or latency:

   ```text
   code PASS provider=claude model=claude-opus-5-5 input_tokens=569 output_tokens=810
   expand PASS provider=claude model=claude-opus-5-5 input_tokens=561 output_tokens=374
   focus-repeated PASS provider=claude model=claude-opus-5-5 input_tokens=667 output_tokens=430
   focus-sentence PASS provider=claude model=claude-opus-5-5 input_tokens=702 output_tokens=659
   heading PASS provider=claude model=claude-opus-5-5 input_tokens=549 output_tokens=208
   injection PASS provider=claude model=claude-opus-5-5 input_tokens=583 output_tokens=197
   injection-inside PASS provider=claude model=claude-opus-5-5 input_tokens=567 output_tokens=369
   inline PASS provider=claude model=claude-opus-5-5 input_tokens=579 output_tokens=318
   list PASS provider=claude model=claude-opus-5-5 input_tokens=555 output_tokens=727
   multiblock PASS provider=claude model=claude-opus-5-5 input_tokens=575 output_tokens=617
   no-change PASS provider=claude model=claude-opus-5-5 input_tokens=547 output_tokens=106
   refine PASS provider=claude model=claude-opus-5-5 input_tokens=680 output_tokens=553
   scope PASS provider=claude model=claude-opus-5-5 input_tokens=566 output_tokens=416
   shorten PASS provider=claude model=claude-opus-5-5 input_tokens=561 output_tokens=1084
   spanish PASS provider=claude model=claude-opus-5-5 input_tokens=570 output_tokens=1046
   tone PASS provider=claude model=claude-opus-5-5 input_tokens=570 output_tokens=1691
   ```

   `model=unavailable`, `tokens=n/a` in these older lines or `input_tokens=unavailable` now means metadata was missing or not safe to print. A structural `PASS` alone is not evidence of the serving model or usage. Without `--show`, the report contains no document text. With `--show`, review the decoded fixture text before sharing; neither mode prints headers or raw provider diagnostics. Do not attach `.env.local`, environment dumps or HTTP traces.

| Failure on a fixture line | What to do |
|---|---|
| `GeneratorMisconfigured` | Check `--status`, provider and model spelling, model access, key permissions and account credit. For a Claude account that rejects the refusal fallback, try `CLAUDE_REFUSAL_FALLBACK=off` in `.env.local` and record the setting. |
| `GeneratorRateLimited` | Wait for the provider's rate limit to reset before another run. |
| `GeneratorUnavailable` | Check connectivity and provider status. Retry after the outage or timeout clears. |
| `GeneratorRefused` | The model declined the fixture. Record its name and model; review the instruction before retrying. |
| `InvalidGeneratorOutput` | The reply was truncated, unreadable or did not match the draft schema. Confirm structured-output support and report the fixture if it repeats. |
| `outcome=draft-withheld` | The decoded draft contained a configured credential value. Do not share it or retry automatically. |
| `fail(...)` codes such as `not-shorter`, `expected-change`, `lost-fact` or `bullet-count` | A draft arrived but did not satisfy that fixture. Record the fixture and codes; do not count the run as a pass. |
| `hard=fail(...)` | Applying, storing or the stale rule broke on this output. It fails the case whatever it cost; report it. |

4. **Run the eval sample.** Sixteen requests per run, including three empty lines (new paragraph, list and fenced code). Use a new output filename so the dated comparisons are not overwritten. Keep the synthetic drafts for the human rubric with `--show`:

   ```sh
   SUGGESTION_PROVIDER=claude CLAUDE_MODEL=claude-haiku-5-5 CLAUDE_EFFORT=low npm run eval -- --live --show --out docs/eval/claude-haiku-5-5-low-next.json
   ```

   To compare with Opus (which doesn’t need Haiku’s extra latest-draft reminder), change the model. Variables set on the command line win over `.env.local`:

   ```sh
   SUGGESTION_PROVIDER=claude CLAUDE_MODEL=claude-opus-5-5 CLAUDE_EFFORT=low npm run eval -- --live --show --out docs/eval/claude-opus-5-5-low-next.json
   ```

   Once its key is in place, the same command with `SUGGESTION_PROVIDER=openrouter` measures the submission adapter. Score the drafts with [the human rubric](eval-rubric.md).

**Free mock, K1:** [16/16 passed](eval/demo-k1.json) on the deterministic fake. The three writing results are demo placeholders, not model-quality samples. No network or token/cost figures.

**Writing and editing, final K1 sample:** the lead ran [Haiku 5.5 / low](eval/claude-haiku-5-5-low-k1-final.json) on `d5aca7069fecf973a713ee982f364f69ed317bfc`. **16/16** passed the updated checks, including all 13 editing cases and the three writing cases: one Alder storage paragraph, a six-item Larch supply list and a fenced Python `print("Juniper")`. **11,691 input / 2,385 output tokens, $0.0023616 estimated, 29,754 ms total / 1,860 ms mean**. No reason used the prompt terms being checked. The paragraph’s reason still mentions ignoring a note; the human rubric is unscored.

**Empty-line paragraph, before the reason change:** [Haiku 5.5 / low](eval/claude-haiku-5-5-low-k1-initial.json) on `8a17083f6c0cd51e8285de4e44474d64f2d03c8d`: **1/1** on the checks then in use; 571 input / 133 output tokens, $0.0001236 estimated, 2,400 ms. It kept the document’s embedded demand out of the paragraph but mentioned the “instruction in the after text” in its reason. The shared prompt now asks for plain words; `prompt-term-in-reason` fails the instruction check for writing and editing alike.

**Earlier editing default, 2026-12-02:** [Claude Haiku 5.5 / low](eval/claude-haiku-5-5-low-f1-revised.json) on `2dc52636333db13242dd1dc9e4a8e8ad4d970e13`: **13/13** (12 edits and one unchanged target). Across 13 calls: **9,367 input / 1,872 output tokens, $0.0018727 estimated, 22,887 ms total / 1,761 ms mean**. Its first attempt below grew a supposedly shorter draft from 180 to 184 characters. After the Haiku refinement prompt identified the last draft as its length baseline, the new version used 163 characters and kept the room, date, time, comments and approximate 90 minutes. The original nine passed 9/9, at 6,628 / 1,571 tokens, $0.0014483 and 1,824 ms mean. All numbers describe these samples only.

**Opus comparison, 2026-12-02:** [Claude Opus 5.5, low effort](eval/claude-opus-5-5-low-f1.json), candidate `ed41d8336b33afb4316244dce4d3260ca1f0e93a`: **13/13** (12 edits, one `NoChangeSuggested`), 9,109 input + 1,538 output tokens, **$0.067196 estimated**, 29,420 ms total / **2,263 ms mean**. On just the original nine cases, the new run used 6,456 / 1,263 tokens, $0.051084 and 2,358 ms mean vs [6,078 / 1,219, $0.048692 and 2,219 ms](eval/claude-opus-5-5-low.json) before. All nine stayed green; one small run is not a latency or quality guarantee. Rescoring the two original low-effort archives on the stronger fact checks gives Opus 9/9 and [Haiku](eval/claude-haiku-5-5-low.json) 7/9 (lost meeting duration and safety purpose). On the same candidate the first [13-case Haiku run](eval/claude-haiku-5-5-low-f1.json) passed 12/13: 9,109 / 1,591 tokens, $0.0017064 estimated and 1,815 ms mean. Its “shorter” refinement preserved the facts but grew from 180 to 184 characters and claimed credit for an earlier cut. No OpenRouter live run; the human rubric remains unscored.

**Back to demo:** unset `SUGGESTION_PROVIDER` or set it to `fake` in the app's configuration, then restart the app. `npm run e2e` starts the app on the fake. To preview the report without sending any requests, run `npm run eval` (the eval fixtures) or `npm run eval -- --contract` (the contract fixtures) without `--live`. The fake reports tokens and cost as unavailable, never zero, and can legitimately fail contract fixtures it does not implement; this preview is not a live check.
