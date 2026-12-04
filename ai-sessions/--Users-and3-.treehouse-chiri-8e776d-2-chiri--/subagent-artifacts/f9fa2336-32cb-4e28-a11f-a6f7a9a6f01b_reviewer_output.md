## Structured review

**Verdict: one DSN-5 blocker remains at `fec502ac`.** W1 can still send the next keystroke to an old Ask instruction instead of the manuscript. W2–W5 are resolved; W6 belongs to ENG-10.

| Issue | Disposition and evidence |
|---|---|
| **W1 · Go resumes editing** | **Partially fixed.** Direct Go from the prompt and pointer entry from Theme work (`e2e/presence.spec.ts:481–492`). But Tab out of a populated Ask field, click back into the manuscript, click Theme, then Tab from its checked radio to Writers and activate Go by keyboard. The saved origin is still the connected Ask input: only Tab **from an editing field** or pointer-down **on Writers** updates it. Go therefore focuses Ask and the next character goes there. See `src/adapters/inbound/editor/collaboration/presence.tsx:88–99,112–113`; the radio → Writers route is exercised at `e2e/themes.spec.ts:379–383`. This is a source trace, not a browser rerun. |
| **W2 · Unrenderable caret** | **Resolved.** Availability comes from rendered widget IDs, and Go rechecks the mark before scrolling (`collaboration/presence.tsx:18–23,33–39,131–136`). A foreign client still advertising a position but no longer producing a widget gets a named, disabled action (`e2e/presence.spec.ts:521–537`). |
| **W3 · Literal suffix collision** | **Resolved.** The roster reserves every literal name before numbering same-name clients in ID order (`src/adapters/inbound/editor/collaboration/writers.ts:29–37`). The actual-awareness test includes two `Robin` clients and a literal `Robin (1)` and requires three distinct labels (`tests/design/writer-names.test.ts:27–33`). |
| **W4 · Tab to browser chrome** | **Resolved.** Window blur hides the open slip (`collaboration/presence.tsx:105–107`). The browser case checks all three outcomes: slip hidden, document unfocused, Shift+Tab back on the folio (`e2e/presence.spec.ts:446–451`). |
| **W5 · Actual pointer targets** | **Resolved.** The hit area extends downward without enlarging the layout (`src/adapters/inbound/editor/editor-surface.module.css:34–40`). A real mouse click at `y + 33` opens the desktop slip; a touch at `y + 43` opens the phone field and the ensuing rename reaches the peer (`e2e/presence.spec.ts:446–448,290–295`). |
| **W6 · Shared storage** | **ENG-10 dependency, not a DSN-5 regression.** The shared-mode guards at `src/adapters/inbound/editor/editor-surface.tsx:118,517` were already present at the full ticket base. Only local composition supplies a transport (`src/composition/browser.ts:223–231`); `KANBAN.md:944–950` assigns enablement and restart proof to ENG-10. |

**Recorded validation:** The supplied logs show 1,019/1,019 unit tests, 393/393 browser tests, zero scan hits, a successful production build, four separate 20/20 repeats, and 7/7 edge cases. The 24 capture files match the 12 theme/width records. Both redraw receipts report 10 nodes, 10 cursor transactions, and `Words.abcdefghij`. None of these claims requires treating the untested W1 route as covered.

## Inline annotation and revision

> “if starting on Theme or another nonediting control, Go resumes the manuscript.” — `report.md:8`

**[W1]** The Theme case presses Escape **in the prompt** before starting, then **clicks Writers**, replacing the remembered origin (`e2e/presence.spec.ts:488–492`). Keep the prompt mounted and enter Writers from Theme by keyboard. Scope the remembered origin to the current navigation path; assert that the next character changes the manuscript and leaves the instruction unchanged. Preserve the existing prompt → Tab → Go case.

## Sources

[DSN-5 report](file://[MASKED-PATH]