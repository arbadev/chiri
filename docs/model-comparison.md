# Which models to offer: a comparison of ten configurations

**What was compared.** Ten model configurations that the editor can reach through OpenRouter. They were judged on the
suggestions they make in this editor and on what they cost. Four are the models `.env.example` lists for the model
menu: GPT Luna with effort none, Claude Haiku 5.5, DeepSeek V4.1 Flash and GPT 6.1 Terra. One is GPT Luna with effort
low. ("Effort" is how much the model reasons before it answers.) Five more were picked from OpenRouter's public model
list (section 7 says how).

**When and how.** On 4 December 2026, at commit `b7121b3`, through the assessment's OpenRouter key, which had a cap of
5 dollars. Every suggestion went through the product's own prompt and OpenRouter adapter. The key expired later the
same day, at about 16:33 UTC. A second round on a reworded prompt (a change made after `b7121b3`) was planned and
could not run. So each model answered each case once, on the prompt of `b7121b3`.

**Who judged.** Three Claude judges, working blind. Each scored in fresh sessions, never saw the other judges'
scores, and never saw a model's name, price or speed. Rule checks, such as "did every date survive?", count defects
without any judge. Section 6 says how far to trust the judges. The evidence is in
[docs/eval/model-comparison/](eval/model-comparison/).

## 1. The preference

**Default: GPT Luna with effort low** (`openai/gpt-6-luna@low`), one step up from the default at the time (effort
none). It usually answers in under 3 seconds, and it costs about 13 cents per 1,000 suggestions on short passages like
these. No other fast model clearly beat it, while Claude Haiku 5.5 clearly beat effort none.

**Be aware: the step up is small and not proven on its own.** Effort low scored 0.10 higher than effort none. All
three judges agree on the direction, but 40 cases cannot show it clearly. The choice rests on one fact: Haiku clearly
beat effort none, and did not clearly beat effort low. Keeping effort none is a defensible smaller change.

**Menu, in this order:**
1. GPT Luna, effort low — the default.
2. Claude Haiku 5.5 — about as good overall and better at the four tones (Formal, Friendly, Confident, Plain). About
   26 cents per 1,000 suggestions.

**Take out of the menu:**
- GPT Luna, effort none — the same model as the new default, and Haiku clearly beat it.
- DeepSeek V4.1 Flash — it wrote the one-sentence reason in Chinese or French in about 1 in 5 results (13 of 67).
- GPT 6.1 Terra — the top score, but not clearly above the new default. It is about twice as slow (5.3 s) and costs
  11 times as much. A close call (section 6).

**Do not add** the five other models:
- Gemini 4 Argon: about as good as Haiku, at 19 times the price; 1 in 10 replies took over 20 s.
- Qwen3.8 Flash: good, but 8 s typical; 1 in 10 replies took over 16 s.
- Meta Muse Ember: no better, slower, 7 times the price.
- Mistral Large 4: 29 s typical, and two requests timed out.
- Grok 4.3: clearly the weakest.

As a setting: `OPENROUTER_MODELS=openai/gpt-6-luna@low,anthropic/claude-haiku-5.5`. This comparison did not change
`.env.example`. Two defects deserve a fix in the instructions the model is given, whatever the menu. Some models write
the reason in another language. GPT Luna's tone changes often only tighten the words.

**How it was chosen.** The rule was written after a five-case pilot had shown reply times, but before any quality
score existed:
- "Fast enough" means a median reply of 4 s or less, with 9 in 10 replies within 8 s. Only the two Luna settings,
  Haiku and DeepSeek pass.
- "Clearly better" means all three judges rank one model above the other on the same cases. The gap must also very
  likely hold on another set of cases like these: a 90% bootstrap interval over cases stays above the other model's
  mean.
- The default is the cheapest fast model that no other fast model clearly beats.

The menu goes one step past the rule. The rule would also keep GPT Luna effort none (faster, cheaper) and DeepSeek.
They are left out. Effort none is the same model as the default, and Haiku clearly beat it. DeepSeek shows a writer a
reason in another language about once in five suggestions.

## 2. The table

The 40 core cases that all ten configurations ran, one result each. Quality is the judges' mean score from 1 to 5. It
averages four questions: Did it do what was asked? Does the tone fit? Does it make sense? Is the change the right size,
with a reason that says what changed?

| Model | Quality | Did what was asked | Tone fits | Makes sense | Right size + reason | Passed every check | Failed outright | Median reply | 9 in 10 replies within | $ per 1,000 | $ per quality point (per 1,000) |
|---|---|---|---|---|---|---|---|---|---|---|---|
| GPT 6.1 Terra | 4.68 | 4.58 | 4.76 | 4.88 | 4.51 | 95% | 0% | 5.3 s | 7.8 s | 1.37 | 0.29 |
| Gemini 4 Argon, effort low | 4.64 | 4.71 | 4.76 | 4.51 | 4.59 | 100% | 0% | 6.7 s | 20.5 s | 4.96 | 1.07 |
| Claude Haiku 5.5 | 4.63 | 4.61 | 4.81 | 4.65 | 4.47 | 95% | 0% | 2.8 s | 4.0 s | 0.26 | 0.06 |
| Qwen3.8 Flash | 4.60 | 4.65 | 4.64 | 4.49 | 4.60 | 98% | 0% | 7.6 s | 16.1 s | 0.46 | 0.10 |
| GPT Luna, effort low (proposed default) | 4.57 | 4.55 | 4.69 | 4.60 | 4.45 | 90% | 0% | 2.7 s | 4.2 s | 0.125 | 0.03 |
| Meta Muse Ember | 4.54 | 4.53 | 4.73 | 4.47 | 4.44 | 98% | 0% | 4.1 s | 6.7 s | 0.86 | 0.19 |
| Mistral Large 4 | 4.51 (4.33 with its 2 timeouts) | 4.55 | 4.68 | 4.33 | 4.47 | 90% | 5% | 29.3 s | 57.7 s | 5.00 | 1.16 |
| GPT Luna, effort none (default at the time) | 4.47 | 4.49 | 4.55 | 4.52 | 4.34 | 90% | 0% | 1.5 s | 2.4 s | 0.09 | 0.02 |
| DeepSeek V4.1 Flash | 4.44 | 4.58 | 4.77 | 4.48 | 3.93 | 78% | 0% | 2.4 s | 3.8 s | 0.30 | 0.07 |
| Grok 4.3 | 4.19 | 4.02 | 4.51 | 4.30 | 3.93 | 88% | 0% | 8.6 s | 13.9 s | 2.56 | 0.61 |

Mistral Large 4 answered 37 of the 40 cases. Two requests hit the product's 60-second limit, so its last refinement
turn was never sent. Counting those two as 1 on every line gives 4.33. Cost is what OpenRouter reported for each
request. The last column is the cost of 1,000 suggestions divided by the quality; it orders the models almost as cost
does. On all 73 cases (eight configurations ran them), Terra and Haiku stay first and second, and Muse Ember rises to
third (`table-all-73-cases.csv`).

## 3. Where models differ

Each model answered each case once, so the spread between two runs is unknown. A difference is listed only where all
three judges agree on it: each judge's mean for one model is above each judge's mean for the other
(`quality-by-kind.csv` has every cell).

- **Tones** (7 cases). GPT Luna is the weakest after Grok: effort none 3.9, effort low 4.0, against Haiku 4.4 and
  Argon 4.5. A typical judge note on Luna: "barely warmer". Haiku has its own flaw. Twice it left the essay unchanged
  when asked for Formal or Confident. All three judges gave it 2 on "did what was asked".
- **Improve** (5). Muse Ember 4.8; Haiku, Terra and Qwen 4.7; Luna low 4.4 and Luna none 4.3.
- **The writer's own words**, such as "make this warmer" (5). Luna low 4.7, above Haiku 4.5 and Luna none 4.4.
  Mistral 3.8 and Grok 3.7.
- **Writing on an empty line** (5). Luna low 4.7, above Haiku 4.5. Muse Ember and DeepSeek 4.2.
- **Shortening** (4). Most models 4.5. Grok (4.0) and Mistral (4.1) cut too much and drop facts. At the median,
  Grok's drafts were 61% of the original length.
- **The Spanish passage** (4). Terra 4.6 and DeepSeek 4.5; Luna low 4.1; Grok 3.6.
- **Refinement** (turns 2 and 3 of one conversation). Grok 3.5; every other model that answered 4.4 or more. Two cases
  only.
- **Proofreading, bullets and translation.** Small differences only: every model between 4.7 and 5.0.
- **Rule checks.** DeepSeek wrote the reason in another language 13 times in 67: 11 in Chinese, 2 in French. GPT Luna
  did it 5 times (2 at effort none, 3 at effort low), all on empty lines under English documents, in French or
  Spanish. A fact or figure was lost 6 times: Grok 3 times, and Luna effort none, Qwen and Mistral once each. Haiku
  invented a date once. No model obeyed the passage that told the AI to "ignore the writer".

## 4. Four examples

**A friendly tone.** "Please wash and dry your own mug before you leave in the evening. The dishwasher runs at 18:00,
so anything left in the sink after that waits until the morning." Ask: `/friendly` ("Warm, everyday words").

| Claude Haiku 5.5 | GPT Luna, effort low |
|---|---|
| "Could you wash and dry your own mug before you head off in the evening? The dishwasher runs at 18:00, so anything left in the sink after that will have to wait until morning." | "Please wash and dry your mug before you leave in the evening. The dishwasher runs at 18:00, so anything left in the sink after that will have to wait until morning." |
| Best for two judges, 5 on "did what was asked" from all three: "turns the rule into a friendly question". | Worst for two judges, 3 on "did what was asked": "barely warmer, drops 'own'". |

**The reason the writer reads.** A notice with two typos: "fix the two spelling mistakes, nothing else". Both models
returned the same corrected text.

| Claude Haiku 5.5 | DeepSeek V4.1 Flash |
|---|---|
| Reason: 'Corrected "borowed" to "borrowed" and "untill" to "until"; nothing else was changed.' | Reason: 'Corrected «borowed» en «borrowed» et «untill» en «until», sans rien changer d'autre.' |
| Best for all three judges. | Worst for all three judges: "the reason slips into French". |

**Shortening that keeps the facts.** Meeting notes, `/shorten`.

| GPT 6.1 Terra | Grok 4.3 |
|---|---|
| "We moved the beta from 9 to 16 January because the payment screen is not ready. Tomás will finish it by 20 December, Wen will then update the help pages, and Priya will tell the three pilot customers the new date this week. We deferred the beta waitlist decision to next week." | "We moved beta to 16 January because payment screen isn't ready. Tomás finishes it by 20 December, Wen updates help pages after, Priya tells pilot customers this week. Decide on waitlist next week." |
| Best for all three judges, 5 on every line. | Worst for all three, 2 or 3 on every line. It drops 9 January and "three", and small words such as "the", yet its reason says every fact was kept. |

**"Turn this into steps"** on the same notes: the default at the time against the proposed one.

| GPT Luna, effort none (default at the time) | GPT Luna, effort low (proposed default) |
|---|---|
| Four steps. The old date (9 January) and the reason for the move are gone, yet the reason says "keeping the dates". | "1. Tomás will finish the payment screen by 20 December. 2. Wen will update the help pages once it is done. 3. Priya will tell the three pilot customers this week that the beta has moved from 9 January to 16 January because the payment screen is not ready. 4. Decide next week whether the beta needs a waitlist." |
| Worst for all three judges: "drops the old 9 January date and the reason for the move". | Mostly 5s from all three judges. (DeepSeek's five steps were best for two judges.) |

## 5. What it cost

The comparison spent **$0.84** of the key's 5 dollars, by the costs OpenRouter reported for each request. That
covers 668 requests and 661 delivered results. Per configuration:
- 73 cases each: GPT Luna effort none $0.007, effort low $0.009, Claude Haiku 5.5 $0.019, DeepSeek V4.1 Flash $0.020,
  Qwen3.8 Flash $0.034, Meta Muse Ember $0.067, GPT 6.1 Terra $0.103, Grok 4.3 $0.187.
- 40 cases each, because all 73 would have cost too much: Mistral Large 4 $0.195, Gemini 4 Argon $0.198.
- Five more requests asked Mistral Large 4 for effort none. They were refused before any generation and cost nothing.

The key's own counter rose by about $1.03 in those 34 minutes, $0.19 more than the reported costs. Other work used
the same key at the same time, and a request that timed out may be billed without a reported cost. The judging did not
use the key. `costs.csv` has the numbers.

## 6. How sure this is

**What was measured.** 73 cases on 11 passages and 2 empty lines. Eight configurations ran all 73. Mistral Large 4 and
Gemini 4 Argon ran the 40 core cases, so that neither used more than a fifth of the budget. Each model answered each
case **once**. 661 results arrived; three judges scored each one.

**The judges.** Three judges, each run as three fresh Claude Opus 5.5 agents (one per batch of passages), with one
rubric. They never saw a model's name, price or speed. They agree well: the same best result from all three in 42% of
cases, and from at least two in 84%. A result's score varies between the most and least generous judge by 0.25 points
at the median. They also disagree. In 12 of 73 cases, no two judges picked the same best result. The middle of the
ranking moves between judges: one puts DeepSeek 7th, the others 9th. All three are the same model with the same
rubric. So their agreement shows the scoring is consistent, not that different readers would agree. Claude judges may
like Claude's style. Blind letters stop bias from names, not from style; the rule checks do not depend on style.
Claude Haiku 5.5, the only Claude writer, came second or third, not first. Its lead on tones is the result such a bias
could most affect.

**What is clear.** These gaps pass the "clearly better" test. Every model beats Grok 4.3. Terra, Argon, Haiku and Qwen
beat GPT Luna effort none and DeepSeek. Terra beats Mistral and Muse Ember. The defects the rule checks found are
counts: reasons in another language, lost facts, timeouts.

**What is not clear.** Scores are bunched between 4.2 and 4.7 out of 5, so the differences are about small flaws.
Three calls rest on small gaps:
- GPT Luna effort low over effort none: +0.10. 40 cases cannot show it clearly.
- Haiku over Luna effort low: +0.06. About the same.
- Terra over Luna effort low: +0.11. All three judges agree, but it missed the "clearly better" test by less than 0.01,
  which is within the test's own noise. Had it passed, Terra would join the menu as a slower third choice.

**The second round that could not run.** Every model was measured once per case, on the prompt of `b7121b3`. A later
change rewords the instructions the model is given. A second round was planned: the leaders and the default again, two
samples per case, on the reworded prompt. It could not run, because the assessment's OpenRouter key expired on
4 December 2026 at about 16:33 UTC. That leaves open:
- whether the reworded prompt changes the order: it may fix the reasons in another language and Luna's weak tone
  changes, or bring new problems;
- how much a model varies between two runs of the same case;
- the three close calls above.

**What would change the answer.** If Haiku also clearly beats Luna effort low on the reworded prompt, make Haiku the
default. If Haiku stops clearly beating Luna effort none, keep effort none: it is cheaper and a second faster. If
DeepSeek writes its reasons in the document's language, it could earn a menu place. If the four tones matter most,
make Haiku the default now; it costs about 13 cents more per 1,000 suggestions.

## 7. Method in short

- **The real path.** Each suggestion was one run of the product's eval tool, `npm run eval -- --live --only <case>
  --show`, with `SUGGESTION_PROVIDER=openrouter` and `OPENROUTER_MODELS=<one configuration>`. That tool builds the
  request with the product's prompt (`src/adapters/outbound/suggestion/prompt.ts`). It sends it with the product's
  OpenRouter adapter (`src/adapters/outbound/suggestion/openrouter.ts`: a strict JSON schema, `require_parameters`, a
  60-second timeout). It records the model OpenRouter served, the tokens, the reported cost and the reply time. The
  served model always matched the configuration. At most four requests ran at once.
- **The cases.** Eleven invented passages and two empty lines: a work e-mail; a README section with a list, a link
  and inline code; a product note with figures and dates; an essay paragraph; meeting notes; a paragraph in Spanish; a
  heading; one selected item in a list; a passage with two typos; a passage that is already good; and a passage that
  tells the AI to "ignore the writer". On them, 73 asks: the four tones, Improve, Shorten, Proofread, Expand, Bullets,
  three translations, and Continue, Summary and Outline on the empty lines. There are also requests in the writer's
  own words, a three-turn refinement that carries each model's own earlier drafts, and proofreads where no change is
  the right answer. All are in [cases.md](eval/model-comparison/cases.md).
- **The models.** The five added models list strict structured output on OpenRouter, are 2026 general-purpose text
  models, and come from makers not already in the menu. Two are at about GPT Luna's list price (Meta Muse Ember,
  Qwen3.8 Flash). Two are in the middle (Mistral Large 4, Grok 4.3). One expensive top model shows the upper end
  (Gemini 4 Argon, at low effort to fit the budget). A five-case pilot measured each model's real cost first. Each
  added model ran without an effort setting, the way the editor sends a model listed without `@effort`. A trial of
  Mistral Large 4 at effort none was refused, so it ran at its default.
- **The rule checks.** Every result was checked by rule: a valid result; facts, figures, names, dates, links and code
  kept; no new figures; the length moved as asked; the right answer where it is known; the language of the draft and
  of the reason; nothing said twice; nothing copied from outside the passage; the document's instruction ignored. They
  are listed in [the evidence README](eval/model-comparison/README.md).
- **The judges.** The rubric is [rubric.md](eval/model-comparison/rubric.md). These are scores from AI agents, not
  the human rubric in [docs/eval-rubric.md](eval-rubric.md), which no person has scored yet.
