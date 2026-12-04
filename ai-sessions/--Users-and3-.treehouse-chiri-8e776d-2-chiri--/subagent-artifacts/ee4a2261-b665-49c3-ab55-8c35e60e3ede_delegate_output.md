No blockers. One non-blocking finding: `docs/live-checks.md:15` tells users copying `.env.example` they can switch OpenRouter models, but doesn’t tell them to revisit `OPENROUTER_EFFORT=none`. A model can support strict structured output without supporting that effort; the adapter requires routing to honor both.

Verified that the model remains required and effort is an optional seven-value enum. Unset effort preserves the exact request body; empty or unknown effort maps to `GeneratorMisconfigured` before HTTP. The dated Luna and Haiku fallback rates match the captured pricing, including the strict token thresholds, and valid reported cost still wins.

The sole fixture change accepts “No spelling corrections were needed.” The recorded draft left the text unchanged and failed only the reason match. Recomputed the pooled results from recorded scores: unset 57/64, `low` 58/64, `none` 58/64, with 166/126/66 mean output tokens. The stated rule selects `none`; it still lost the safety rationale in all four paragraph attempts.

Delivery evidence: 984 unit, 361 browser, 16/16 mock, clean build and secret scan; baseline 971/361/16. No tests or API calls rerun.