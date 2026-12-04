# Code Context

**Smallest viable change:** Widen the sheet’s desktop inset symmetrically, using one sheet-local value for both inline padding and the sheet-width calculation. This preserves the centered **57ch** column and avoids changing the masthead or phone layout. Then anchor Ask AI at `text.right + gap` only when its measured width fits inside the sheet’s right border, with room for the focus ring. Otherwise keep the existing above-selection, below-if-masthead fallback. The current 64px inset leaves only ~55px after the 8px gap and 1px border, before reserving room for focus; this is not an anchor-only fix if the printed hint must fit.

## Files Retrieved

| Path and lines | What matters |
|---|---|
| `src/adapters/inbound/editor/suggestion/controls.tsx:40–57,70–95` | `askAnchor(editor: Editor, button: HTMLElement)` uses ProseMirror `coordsAtPos(from)` / `coordsAtPos(to, -1)` and returns a virtual point. Current horizontal math prefers the desk. One stable `BubbleMenu`, `pluginKey="selection-ask"`, positions that point with `bottom-start`; offset, flip and shift are off. |
| `src/adapters/inbound/editor/editor-surface.module.css:3–7,48–62,147–195`; `src/design/tokens.css:18–31,122–125`; `src/design/base.css:3–19,33–38,64–84` | Sticky masthead, centered border-box sheet, 57ch measure, button sizing and 5px focus-outline extent. At ≤40rem, sheet is edge-to-edge and the action bar is a fixed dock. Leave those phone rules alone. |
| `src/adapters/inbound/editor/suggestion/suggestion.module.css:1–4`; `src/adapters/inbound/editor/copy.ts:5–13` | Ask gets the raised shadow; printed `Ctrl/⌘ K` is already hidden for coarse pointers. |
| `src/adapters/inbound/editor/editor-surface.tsx:90–98,327–342`; `src/adapters/inbound/editor/suggestion/controls.tsx:22–38,75–92`; `src/adapters/inbound/editor/suggestion/flow.ts:34–41,151–165` | Capture-phase shortcuts, document/Tab order, museum-free anchor data flow: selection → menu → `flow.ask()`. The shortcut works at a caret; the floating button requires a nonempty targetable selection. |

## Key code and tests

- Keep the **same button and menu**. `onShow` resets the wrapper to `tabIndex = -1` after plugin rebuilds; `shouldShow` counts focus inside the menu; `onMouseDown` prevents losing the selection. Preserve exact name **Ask AI**, native tooltip, `aria-keyshortcuts="Control+K Meta+K"`, and `aria-hidden` on `<kbd>`. Keep the blocked-save Ctrl+K default prevention: native macOS Control K can delete text.
- `e2e/editor-polish.spec.ts:73–120` already checks glyph overlap, center-line alignment and hit-testing for five starter selections. Replace `offSheet: true` with containment **between the editor’s right edge and the sheet’s right border**, and run at **1280, 1512 and 1728**. Assert the 57ch column’s bounds do not shift. Keep `:19–71,122–144,740–784` for caret shortcut, Strict Mode Cancel/Reject, name and hint, plugin-rebuild Tab order, and phone fallback/coarse hint. Add a narrow fine-pointer above-selection case and, if the menu stays open through resizing, check both resize directions; static viewport cases won’t catch stale positioning.
- `docs/user-journey.md:26,120–125` ↔ `e2e/user-journey.spec.ts:209–229,1018+,1124+,1154+`: J3.1 must change with its walk—the test explicitly asserts off-sheet placement. J10.4 dock and J10.9 keyboard walk should stay true. Nearby regressions: `e2e/save-states.spec.ts:17–22`, `e2e/phone-dock.spec.ts:69–114`, `e2e/accessibility.spec.ts:4+`, and `tests/design/contrast.test.ts:50+`.

## Architecture and guardrails

- Prefer keeping the hint visible across the requested desktop widths via the wider gutter. A narrower label-only variant is optional: hide only `<kbd>` if genuinely needed, and avoid toggling it in the placement callback based on the width it just changed. Otherwise use the existing vertical fallback. Near the sticky masthead, level alignment must yield to reachability; include a hit-test, not just rectangle math.
- **Pinned APIs to document before use:** Tiptap React **3.35.1** `BubbleMenu` virtual reference, positioning options, lifecycle and resize/update behavior (Context7 `/ueberdosis/tiptap-docs`); ProseMirror View **1.44.0** `coordsAtPos(pos, side)` if changing line geometry; Playwright **1.65.1** `setViewportSize`, `Locator.evaluate`, `expect.poll`, and touch/keyboard APIs for tests. Floating UI DOM **1.8.0** is transitive; look it up only if changing its behavior. React **19.3.1** only if hook behavior changes. Pins: `package.json:27–37`, `package-lock.json:470–472,6522–6524`; lookup/report rule: `SPEC.md:651–663`.
- No checked-in DSN-P5 card found. Completed DSN-P4 explicitly calls for off-sheet desktop placement (`KANBAN.md:677–682`). The new request supersedes that geometry; don’t silently rewrite historical acceptance. `KANBAN.md:67–81` requires owned-path exceptions to be recorded and J3.1 prose/test changed together. `design.md:35–43` also describes both the old 64px margin cap and off-sheet placement. If widening it, document the desktop exception to the existing spacing rule rather than modifying global tokens.

## Start Here

Open `src/adapters/inbound/editor/editor-surface.module.css:48–55` and `src/adapters/inbound/editor/suggestion/controls.tsx:40–57` together. That is the geometry change; the action-bar and suggestion-flow code need not change.

Read-only inspection only. Exact gutter size, browser resize behavior, and focus-ring clearance remain unverified.