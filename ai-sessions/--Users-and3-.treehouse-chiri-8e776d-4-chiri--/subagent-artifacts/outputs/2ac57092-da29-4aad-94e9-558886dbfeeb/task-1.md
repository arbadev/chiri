# Code Context

## Files Retrieved
Paths are relative to `/Users/and3/.treehouse/chiri-8e776d/4/chiri`. `package.json:22-32` pins Tiptap 3.35.1, React 19.3.1, Next 16.4.6 and Playwright 1.65.1.

- `src/adapters/inbound/editor/suggestion/controls.tsx:18-79` — sole shortcut dispatcher, idle BubbleMenu and active bar portal. `src/adapters/inbound/editor/editor-surface.tsx:26-41,50-67,179-194` — flow availability, header outside `<main>`, existing notices and polite region.
- `src/adapters/inbound/editor/suggestion/flow.ts:25-38,48-62,88-106,133-143` — target, ask, close, accept. `src/adapters/inbound/editor/suggestion/session.ts:7-26` — synchronous state/abort. `src/adapters/inbound/editor/suggestion/decorations.ts:178-189` — keyed widget hosting the bar.
- Installed menu: `node_modules/@tiptap/react/src/menus/BubbleMenu.tsx:34-39,85-123,129-159`; `node_modules/@tiptap/react/src/menus/useMenuElementProps.ts:74-92,253-270` (`hidden` forwarded); `node_modules/@tiptap/extension-bubble-menu/src/bubble-menu-plugin.ts:459-484,525-537,585-638,647-658` (focus, update, attach/remove, keyed visibility commands).
- Installed Next docs: `node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/devIndicators.md:22-29`; `node_modules/next/dist/docs/01-app/03-api-reference/05-config/01-next-config-js/reactStrictMode.md:8-14`. Product contract: `SPEC.md:66-77,166-176,219-226`.

## Key Code

- **One menu per connected flow.** Keep the BubbleMenu in one stable React position alongside the conditional bar portal, not behind the idle early return. Gate `shouldShow` on `flow.current()._tag === "idle"` **before** selection serialization; retain focused, nonempty selection and mousedown prevention. Hide the host while active. The prompt submit is *also* named Ask; keep only one accessible Ask, or omit the launcher child while active if literal DOM uniqueness is required.
- **Why a mount change needs a regression:** wrapper cleanup unregisters the plugin and schedules host removal on the next animation frame. The plugin skips unchanged document/selection transactions; merely changing `shouldShow` does not run it. A hidden host can be unhidden but a detached host cannot. Check close/reopen with the same selection, including Esc when the editor already has focus. If explicit resync is needed, a stable `pluginKey` accepts `hide`, `show` and `updatePosition` (position again after a forced show). This is installed-source evidence, not a reproduced Strict Mode failure.
- **Keep development errors.** In `next.config.ts:1-3`, add only `devIndicators: false`. The installed docs explicitly preserve compile/runtime errors; leave App Router Strict Mode on. No overlay CSS or console filtering.

## Architecture

- Replace the `<main>`-only command capture with one document capture listener owned and cleaned up by `EditorSurface`; do not leave both handlers. Use native `event.isComposing`, live `flow.current()`, and prevent default only when handled. Esc calls `close()` once; mod+Enter calls `accept()` only for pending. Preserve ordinary Enter and editor-scoped Tab/Shift+Tab; a page-wide Tab trap is not required. Esc during a refinement can legitimately restore the preceding diff (`src/domain/session.ts:42-76`).
- Mod+K: idle → existing `selectionTarget` (selection or cursor block); active → focus the existing prompt/refine input, otherwise first enabled Cancel/Regenerate/Retry, without submitting or resetting text. Reuse the Tab selector. Today `ask()` silently returns on an empty block and `flow` may be permanently null after storage failure. Give visible, polite feedback for no target, loading, conflict or unavailable; use existing save reasons in `src/adapters/inbound/editor/copy.ts:27-36`. Reuse the mounted announcement/notice pattern; clear obsolete hints on success, and do not replace the pending rationale or failure alert. No domain, persistence or provider changes needed.

## Start Here

Open `src/adapters/inbound/editor/suggestion/controls.tsx:18-37`. Extend `e2e/editor-polish.spec.ts:17-39` with selection → **one** launcher → Ask → Esc → same selection → one launcher, plus outside-`main` Esc/mod+Enter, active mod+K focus, and empty-target explanation. Assert exact counts without `.first()`; capture console/page errors across the cycle (`e2e/smoke.spec.ts:3-15` checks load only).

Regression anchors: `e2e/first-run.spec.ts:3-19` (strict Ask locator); `e2e/accessibility.spec.ts:4-32` (first Tab, single polite region, focus return); `e2e/suggestion-flow.spec.ts:29-58,144-154` (one undo, failed retry focus); `e2e/save-states.spec.ts:11-17,82-129` (no Ask/request when blocked); `e2e/engineering-hardening.spec.ts:142-167` (≤1 serialization typing in an active target); `tests/adapters/editor/round-trip.test.ts:61-78` (edge and empty targets).

Read the full project and Ponytail instructions. No source edits, git operations, server or tests; browser timing and repeated screen-reader announcements remain unverified.
