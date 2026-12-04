## Summary
**Accept — W1 is closed** at `8c301574`, directly atop `7697bf9d`. In `presence.tsx:95–109`, Tab records the editing field, but a subsequent pointerdown clears that origin before Theme receives focus. Go then returns focus to the manuscript (`presence.tsx:88–92,133–137`).

## Strengths
`e2e/presence.spec.ts:499–505` exercises the exact mixed-input path. Without refocusing after Go, it types `+` at the saved insertion point and checks that the mounted Ask is unchanged. The keyboard-only control still returns `?` to Ask (`:487–494`).

## Weaknesses / Questions
None within scope.

## Verdict / Revision Plan
No revision needed. Model → Theme → Writers remains intact (`editor-surface.tsx:558–572`). The W1 case passed 20/20 (`logs/final-repeat-461.log:25`); all 11 integration cases passed, including all four model cases (`logs/edges-final.log:4–16`).

## Inline Annotations
> `await expect(instruction).toHaveValue("Keep this");`

**[W1 closed]** At `e2e/presence.spec.ts:505`, this checks the old destination as well as the new one.

## Sources
Supplied source, diff and logs only. No checks rerun.