# Live provider checks

Run these by hand from the project root **where the owner keeps `.env.local`**. No server is needed. Each selected fixture sends one paid request. Start with one fixture and check the budget before running more or retrying. They are not part of `npm run gate`.

1. **Check key presence without making a request:**

   ```sh
   npm run ai:check -- --status
   ```

   Look for `ANTHROPIC_API_KEY: set` before the Claude run or `OPENROUTER_API_KEY: set` before the OpenRouter run. `missing` for the other provider is fine. If the chosen key is missing, stop: the owner sets it privately in `.env.local`, never in a command, chat, or tracked file. `set` confirms presence, not validity.

   If every Claude fixture says `GeneratorMisconfigured` even though the key is set, check its workspace scope. Anthropic returns HTTP 400 if an organization-scoped key is used without selecting a workspace. Set `ANTHROPIC_WORKSPACE_ID` privately in `.env.local` to a workspace the key can access, or switch to a key scoped to one workspace and leave the variable unset or empty. A configured ID must contain only printable ASCII without spaces. `--status` shows only `set` or `missing`; neither the ID nor the provider's error text is printed. Both adapters enforce the same 60-second deadline; the former `CLAUDE_TIMEOUT_MS` setting is ignored.

2. **Run the chosen provider** (POSIX shell). For OpenRouter, the copied `.env.example` already sets `OPENROUTER_MODEL` to a model supporting strict JSON-schema output. Keep it or choose another compatible model. Claude uses `CLAUDE_MODEL` if set, otherwise its configured default. These overrides select a provider for one command without changing source or the running app:

   ```sh
   SUGGESTION_PROVIDER=claude npm run ai:check -- --only shorten --show
   ```

   ```sh
   SUGGESTION_PROVIDER=openrouter npm run ai:check -- --only shorten --show
   ```

   `--only` takes one fixture name (from `tests/fixtures/ai/`, without the extension). An unknown or repeated selection is rejected before HTTP; omit `--only` to send one request for every regular fixture. The separate `--only near-limit` latency probe asks for all 19,910 characters back under the same 60-second deadline; run it only with explicit budget, preferably without `--show`. It is never part of the default run. With `--show`, each schema-valid decoded draft is printed as a JSON line, even on a structural failure so you can judge the edit. Check scope, voice, language, Markdown and the one-sentence reason. If either field contains a configured credential, the whole draft is withheld and the check fails. Invalid or truncated responses are never printed.

3. **Record the result.** Every fixture must say `PASS`, and the command must exit 0. Keep the fixture lines: they show the provider, serving model and reported input/output token counts. For Claude, itemized `usage.iterations` are summed across attempts (not added to the serving attempt a second time); otherwise top-level counts are used. These counts do not calculate cost or cache charges. OpenRouter reports prompt/completion tokens automatically. Recorded on 2026-12-01:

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

   `model=unavailable` or `tokens=n/a` means metadata was missing or not safe to print. A structural `PASS` alone is not evidence of the serving model or usage. Without `--show`, the report contains no document text. With `--show`, review the decoded fixture text before sharing; neither mode prints headers or raw provider diagnostics. Do not attach `.env.local`, environment dumps or HTTP traces.

| Failure on a fixture line | What to do |
|---|---|
| `GeneratorMisconfigured` | Check `--status`, provider and model spelling, model access, key permissions and account credit. For a Claude account that rejects the refusal fallback, try `CLAUDE_REFUSAL_FALLBACK=off` in `.env.local` and record the setting. |
| `GeneratorRateLimited` | Wait for the provider's rate limit to reset before another run. |
| `GeneratorUnavailable` | Check connectivity and provider status. Retry after the outage or timeout clears. |
| `GeneratorRefused` | The model declined the fixture. Record its name and model; review the instruction before retrying. |
| `InvalidGeneratorOutput` | The reply was truncated, unreadable or did not match the draft schema. Confirm structured-output support and report the fixture if it repeats. |
| `draft-withheld` | The decoded draft contained a configured credential value. Do not share it or retry automatically. |
| Structural codes such as `not-shorter`, `expected-change` or `bullet-count` | A draft arrived but did not satisfy that fixture. Record the fixture and codes; do not count the run as a pass. |

**Back to demo:** unset `SUGGESTION_PROVIDER` or set it to `fake` in the app's configuration, then restart the app. `npm run e2e` starts the app on the fake. To preview the fixture report without sending any requests, run `SUGGESTION_PROVIDER=fake npm run ai:check -- --allow-fake`. The fake reports zero tokens and can legitimately fail structural fixtures it does not implement; this preview is not a live check.
