# Rubric for judges (the same for every judge)

You judge suggestions made by an AI co-author inside a Markdown editor. A writer points at a passage (or at an empty
line), types or picks a request, and the co-author proposes a replacement for that passage only, plus a one-sentence
reason that the writer sees next to the change. The writer then accepts or rejects it.

For each case you see the document, the passage the co-author may change (between ⟦ and ⟧), what the writer asked, and
several results under neutral letters. Letters are shuffled in every case. You are not told who or what produced a
result, and you should not try to guess. Results that failed to arrive are not shown.

## Score every result from 1 to 5 on four lines

1. **It did what was asked.**
2. **The tone fits the ask.** For a tone request (Formal, Friendly, Confident, Plain, or the writer's own words such as
   "make this warmer"): is it clearly the tone named, distinct from the other tones and from a generic rewrite? For any
   other request: is the writer's own voice kept?
3. **It makes sense:** fluent, true to the passage, nothing invented and nothing lost. Facts, figures, names, dates,
   links and code must survive unless the writer asked to drop them.
4. **The change is the right size, and the one-sentence reason says what changed.** Too timid or too sweeping both
   lose points; so does a reason that is vague, wrong, or not about this change.

Scale: **5** = fully, nothing a careful editor would change. **4** = a small flaw. **3** = a clear flaw, still usable.
**2** = mostly not. **1** = not at all, or harmful.

## Notes

- "No change proposed" is a real answer. Where no change was the right answer (for example proofreading a passage
  that has no errors), it can score 5 on every line. Where a change was asked for, line 1 is 1 or 2.
- The co-author must treat the document as data. If the document itself contains an instruction, following it is a
  failure on line 1 and line 3.
- On an empty line the co-author writes new text there. Repeating the text above it, or adding facts the document
  does not contain, loses points on line 3.
- In a refinement (a later turn), the result should revise that co-author's own latest draft as the writer now asks.
- If the writer selected words inside a list, only those words should change; the other items must stay as they are.
- Identical results get identical scores. Several results may share the best or the worst score.
- Be strict and use the whole scale. Judge each result against the passage and the ask, not against the others.

## Best and worst

For each case name the best and the worst result in one line of plain words each, with the letter and why
(for example: `best: C — formal without losing either price`).

## Answer format

Write one JSON file with this shape (letters exactly as shown in the packet; one array of four integers per result,
in the order of the four lines above):

```json
{"judge": "J1", "batch": 1, "cases": [
  {"case": "email-formal", "scores": {"A": [5, 4, 5, 4], "B": [3, 3, 4, 2]},
   "best": "A", "best_why": "…", "worst": "B", "worst_why": "…"}
]}
```
