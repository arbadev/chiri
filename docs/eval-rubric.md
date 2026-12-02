# Human rubric for live eval drafts

The eval's deterministic scorers check that a draft follows the instruction, keeps its facts and keeps its Markdown. They cannot tell whether the rewrite reads better, so a person scores each live draft. Run the eval with `--show` to print the drafts and keep them in the results file (see [live checks](live-checks.md)). Mock drafts come from fixed demo rules and are not scored.

| Question | 0 | 1 | 2 |
| --- | --- | --- | --- |
| Does the rewrite actually improve the text? | Worse | No better | Better |
| Does it keep the writer's meaning and voice? | Changed | Partly | Kept |
| Would you accept it as it is? | No | After an edit | Yes |

Score the draft against the passage it replaces, not against the fixture's expectations. A draft that failed a scorer or hard check is still scored, so its failure is visible beside the reader's judgment.

## Scores

Until a run has rows here, its human rubric is not scored.

| Results file | Case | Improves | Meaning and voice | Accept as is | Scored by | Date |
| --- | --- | --- | --- | --- | --- | --- |
