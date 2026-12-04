## Summary

**Six actionable findings at `1a34eb7`.** The most immediate is that **Go to** can scroll to the right writer but leave keyboard focus on Theme, so the next keystroke never reaches the manuscript. One finding concerns ENG-10 readiness rather than a regression in the currently enabled storage mode.

## Strengths

The final logs support **1019 unit tests, 393 Chromium tests, zero scan hits, a successful build, and four isolated 20/20 runs**. The H14 receipts show the same 10 caret insertions and 10 cursor transactions before and after. The sampled 360px captures show the flag touching the pen and the name field fitting the viewport. I found no objection to the approved Theme test change.

## Weaknesses and inline annotations

| Finding | Exact code and user impact | Minimal fix |
|---|---|---|
| **[W1] Go can return focus to a non-editing control** | `src/adapters/inbound/editor/collaboration/presence.tsx:87–91,110–111`: `else (back?.isConnected ? back : opener.current)?.focus({ preventScroll: true });`. Close Theme with Escape, then click the writers folio and choose a peer. The saved origin is the Theme button; the page scrolls, but typing does not resume in the manuscript. The passing Go test starts from the manuscript or prompt. | For **Go**, restore a still-connected editing field if that was the origin; otherwise focus `editor.view`. Keep name submission’s focus policy separate. |
| **[W2] An enabled Go action can do nothing** | `src/adapters/inbound/editor/collaboration/writers.ts:27` uses `caret: !!cursor`; `src/adapters/inbound/editor/collaboration/presence.tsx:129–134` then does `if (!mark) return;`. An advertised cursor does not guarantee a rendered widget: the installed y-cursor plugin skips unresolved relative positions and can clear its decorations after a structural edit. The row still offers **Go to** instead of explaining that the caret is unavailable. | Determine availability from the rendered widget IDs. Refresh when that ID set changes, without dispatching an editor transaction or announcing cursor movement. |
| **[W3] Different writers can receive identical printed labels** | `src/adapters/inbound/editor/collaboration/writers.ts:31–35`: ``list[j]!.label += ` (${j - i + 1})` ``. With names `Robin`, `Robin`, and literal `Robin (1)`, two peers end up labelled `Robin (1)`. Their client IDs still differ, but the roster offers indistinguishable action names. | Reserve literal names before assigning suffixes; skip suffixes already reserved or assigned. Test uniqueness across the **final labels**, not just within each equal-name group. |
| **[W4] Writers can stay open when focus leaves for browser chrome** | `src/adapters/inbound/editor/collaboration/presence.tsx:119–120`: `if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))`. Tabbing out of the last control to browser chrome has no in-page `relatedTarget`, so this does not dismiss the slip. Unlike the existing masthead menu, Writers has no window-blur handler. | Apply the existing `window.blur` dismissal from `src/adapters/inbound/editor/menu.tsx`. Check Tab from **Set name** into chrome and Shift+Tab back. |
| **[W5] The folio’s touch target is too short** | `src/adapters/inbound/editor/editor-surface.module.css:34–39`: `min-height: 0` and `inset: -3px 0`. The 13px text at 1.4 line height gives about **24px** of hit height including the expansion, versus the **34px fine / 44px coarse** targets in `design.md:44`. The held second phone line is not itself clickable. | Extend the hit area into reserved folio space using `--control-height`, without overlapping the title or increasing the masthead height. Check the hit area’s edge, not just its centre. |
| **[W6] A live binding still does not suffice for shared-storage presentation** | `src/adapters/inbound/editor/editor-surface.tsx:118,517`: `if (!shared) dataset.collab = …` and `const live = !shared && binding !== null;`. Supplying a binding in shared mode would still suppress the folio and announcements, and CSS would hide the marks. This is a **criterion 9 dependency**, not a claim that PostgreSQL collaboration is currently enabled. | Key the presentation and its `data-collab` state to the binding and connection, not storage mode. Leave binding creation, join and save behavior to ENG-10. |

## Verdict and revision plan

**Revise the interaction and identity paths before sign-off.** Address W1–W3 first with the specific counterexamples above. W4–W6 are localized presentation fixes; none requires changing the relay or save logic. Confidence is high in the source findings; the edge cases were traced, not independently executed. The authorized report also still marks the two-pass council memo as pending.

## Sources

- [Authorized acceptance report](file://[MASKED-PATH]
- [Installed y-cursor widget construction and invalidation](file:///Users/and3/.treehouse/chiri-8e776d/2/chiri/node_modules/@tiptap/y-tiptap/src/lib/plugins/yCursorPlugin.ts)