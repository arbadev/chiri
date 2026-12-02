# Human rubric for live eval drafts

The eval's deterministic scorers check that a draft follows the instruction, keeps its facts and keeps its Markdown. They cannot tell whether the rewrite reads better, so a person scores each live draft. Run the eval with `--show` to print the drafts and keep them in the results file (see [live checks](live-checks.md)). Mock drafts come from fixed demo rules and are not scored.

| Question | 0 | 1 | 2 |
| --- | --- | --- | --- |
| Does the rewrite actually improve the text? | Worse | No better | Better |
| Does it keep the writer's meaning and voice? | Changed | Partly | Kept |
| Would you accept it as it is? | No | After an edit | Yes |

Read the writer’s instruction beside the draft. On a refinement, compare with the **latest proposal**, not just the stored original: did a previous decision get undone? On a no-change, “better” means correctly leaving the passage alone and saying why, not finding something to rewrite. Check that dates still belong to the right events, that no purpose or qualification disappeared, that a tone edit is actually kinder and that the single-line reason describes the edit you see. Literal and keyword checks cannot decide those questions. Score failed cases too. An agent’s review is not a human score.

## Scores

Until a run has rows here, its human rubric is not scored.

| Results file | Case | Improves | Meaning and voice | Accept as is | Scored by | Date |
| --- | --- | --- | --- | --- | --- | --- |
