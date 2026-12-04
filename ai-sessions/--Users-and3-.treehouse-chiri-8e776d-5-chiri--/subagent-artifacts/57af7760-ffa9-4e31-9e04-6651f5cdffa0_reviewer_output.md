## Summary

**One blocker: the OpenRouter live-check output is not always safe to paste.** At `80c8b37cdc578cb8e4414ba4f7380ff986754e09`, the actual CLI printed a synthetic credential in the `model=` field on all seven fixture lines under mocked HTTP. No real key or network request was involved.

## Strengths

- `tests/adapters/http/provider-switch.test.ts:7–25` checks all five keyless configurations against the composed route, including exact failure bodies and zero outbound calls. The supplied startup evidence covers the app-start behavior that this test alone cannot prove.
- `src/adapters/outbound/suggestion/claude.ts:11–17,48–59` validates the workspace setting before HTTP and uses one client option for both request paths. The mocked transport tests check the header itself, not just whether a draft arrived.
- The available gate log records **303/303 tests and one passing fake browser smoke**. The report distinguishes these checks from a paid live success.

## Weaknesses

- **[W1] Blocker — credential disclosure.** `src/adapters/outbound/suggestion/openrouter.ts:7–10,56` accepts a nonblank key with trailing whitespace. Fetch removes trailing whitespace from the authorization header, but `scripts/ai-check.ts:13` screens model labels against the *untrimmed* setting. A provider response containing the credential it received inside a model slug therefore passes the check. The existing mocked test uses an unpadded key and misses this case.
- **[W2] Optional — misleading workspace status.** `scripts/ai-check.ts:19–22` reports a whitespace-only workspace ID as `missing`. The adapter correctly treats it as **present but invalid** and rejects the request. This can mislead someone diagnosing a failure with a workspace-scoped key.

## Questions for Authors

None; both findings can be resolved with local mocked tests.

## Verdict

**Fix W1 before landing.** High confidence: the reproduction exercised the reviewed CLI, not just a copy of its regex. No other implementation blocker found.

## Revision Plan

1. Screen model labels against nonempty, trimmed credential values as well as raw values. Add a mocked CLI regression that pads the configured OpenRouter key, constructs the response model from the normalized request header, and checks for `model=unavailable` and no credential in either output stream.
2. For W2, distinguish unset or empty workspace IDs from nonempty invalid values in the presence-only status check. Do not print the value.

## Inline Annotations

> `key && model.includes(key)`

**[W1]** `scripts/ai-check.ts:13`: the comparison uses a different representation from the credential on the wire. The mocked CLI exited 1 with seven fixture lines, `echoedCredentialInModel=true`, and empty stderr. A failed run is precisely the output an operator might paste for diagnosis.

> `process.env[key]?.trim() ? "set" : "missing"`

**[W2]** `scripts/ai-check.ts:21`: for the workspace setting, the adapter distinguishes `""` from `" "`; status currently does not.

## Sources

[CLI](file://[MASKED-PATH]