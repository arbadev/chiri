What this change does: SUB-2 now checks staged session files in a temporary checkout and uses paired tool results to attribute commits. The staging and KANBAN findings are resolved. The original quote and heredoc cases are covered, but two attribution bugs remain.

## Must fix

1. **A recorded hash can disagree with history and still get credit** (`scripts/guide-ai-sessions.mjs:47–52`, `scripts/guide-ai-sessions.mjs:111–115`). A successful `Fix lint` call reported hash B, which was not in the reviewed history. The guide credited the unrelated hash A because it had the same subject. I reproduced this with synthetic inputs. Use literal-subject fallback only when the call has no recognized commit result; a result that disagrees with history must not fall back to a name match.

2. **Repeated subjects discard otherwise exact matches** (`scripts/guide-ai-sessions.mjs:105–115`). Two successful `Fix lint` calls reported distinct hashes that both matched history. The guide omitted both because it discarded duplicate subjects before checking hashes. Match reported hashes and subjects against each history entry first. Require unique subjects only for the literal fallback. Add both cases to the existing attribution fixture.

**Verdict: Fix both attribution cases first.** Repository ignore rules now re-include the original synthetic paths while keeping the private list and nested `.env.local` ignored. The publication instructions verify staged bytes, and ENG-H10 explicitly marks time-based attribution superseded.

**Not checked:** Full tests, real sessions, or the publication rehearsal. No files were edited or staged by this review.