# Code Context

**DSN-P1 recommendation: the unbound proof sheet.** Give the draft a continuous, square-edged band of paper, from the slim running head to the foot of the viewport. The desk shows only in the side gutters. A regular-weight roman title, a generous first baseline and small hanging list markers make the writing feel typeset; the coloured proof marks remain the most conspicuous thing that can happen on the sheet. No floating card, simulated page stack, page number, texture or new words.

## Files Retrieved

Paths below are relative to the requested worktree; source references are to `fm/chiri-dsn-p1` at `7fed06b`.

1. `[MASKED-PATH]` (lines 16–35), `[MASKED-PATH]` (49–65), `design.md` (3–34), `SPEC.md` (104–164, 166–225): app, not landing page; locked type, measure, semantic colours, keyboard and accessibility contracts.
2. `src/design/tokens.css` (3–80), `src/design/base.css` (3–81, 94–100), `src/app/globals.css` (1–4), `src/app/design/page.tsx` (12–35): authoritative tokens, current shell, focus/marks/controls, shared specimen.
3. `src/adapters/inbound/editor/editor-surface.tsx` (25–46, 139–155), `src/adapters/inbound/editor/editor-surface.module.css` (1–69): actual textbox, heading-derived title, notices, editable styling and mobile dock.
4. `src/adapters/inbound/editor/suggestion/controls.tsx` (18–37, 44–80), `src/adapters/inbound/editor/suggestion/decorations.ts` (17–26, 68–70, 87–90, 141–155), `src/adapters/inbound/editor/suggestion/suggestion.module.css` (1–5): selection menu, portal, semantic diff widgets and block marks. `src/adapters/inbound/editor/markdown/extensions.ts` (4–14): no placeholder extension.
5. `src/content/starter.md` (1–9), `e2e/first-run.spec.ts` (3–19), `e2e/accessibility.spec.ts` (4–35), `e2e/smoke.spec.ts` (10–14), `e2e/editor-polish.spec.ts` (17–38), `tests/design/contrast.test.ts` (4–35): editable first-run content, banner and Tab/focus contracts, selection-only Ask, actual luminance checks.

## Key Code — visual decisions and exact hooks

- **Separate measure from sheet.** Currently `body > main` is itself 70ch. Add one presentation class, e.g. `styles.sheet`, to the existing editor `<main>`; leave `main.specimen` alone. On `.sheet`, use `--paper-inset: clamp(var(--space-5), 5vi, var(--space-8))`, `inline-size: min(100%, calc(var(--measure) + var(--paper-inset) + var(--paper-inset)))`, `padding-inline: var(--paper-inset)`, `background: var(--surface)`. `border-box` already applies. This gives **70ch of actual prose**, not 70ch minus two margins. Keep the measurement on the 18px prose face, not a 15px UI-font parent. Desktop top/bottom padding 64px; no border, radius or shadow on the sheet.
- **Make the seam do the work.** Scope a column-flex, `min-block-size: 100svh`, desk-coloured body to the editor page (module selector `:global(body):has(> .sheet)`); let `.sheet` absorb remaining height. A short draft should not leave a shallow card floating partway down the page. The header’s one horizontal rule is sufficient; actual bar/controls alone can lift above the paper. Cap the header’s inner rail against the same prose measure; grow desk gutters, not type, at 1920px.
- **Type rather than decoration.** `.writing` stays local Charter → Georgia, 18px/1.6, ragged right. `.writing h1` is 32px/1.2, roman at 400; H2/H3 24/20px, one stronger weight. Only the wordmark is italic by design; authored emphasis remains intact. Allow `min-inline-size: 0; overflow-wrap: break-word` on headings. Give `.writing > h1:first-child + :is(p,ul,ol,blockquote,pre)` 24px above; keep 16px paragraph rhythm and 32px before later headings. Keep the 24px list indent, muted `li::marker`, a real rule on `blockquote`, and horizontally scrollable `pre`. No drop cap, title inferred from a plain paragraph, or special lead styling keyed to the starter’s wording. Do not change the type size, padding or baseline of `ins`/`del`.
- **Narrow is a sheet, not a shrunken desktop.** At the existing `max-width: 40rem`, `.sheet` fills the width, 24px inner insets, 32px top space: **312px writable width at 360px**. `.header` can become two rows in existing DOM order: wordmark / title, provider / save (`minmax(0,1fr) minmax(0,2fr)` tracks). `.title` may ellipsize; never truncate the provider setup message or the conflict/unavailable status. Let those wrap. Keep the existing mobile fixed dock, `45dvh` height limit and bottom writing reserve, safe-area padding and 44px control heights. Do not transform the page, clip the paper, or make it a nested scroller: the dock, selection menu and offset focus rings need their current space.
- **Empty is still a document.** Keep the existing `Untitled document` header and first writable line at the exact same top-left inset. Grow the actual `[role="textbox"].writing` from today’s 64px minimum to e.g. `min-block-size: 50svh`, not just its wrapper. No guessed `:empty`, generated placeholder, fake caret, button, starter rewrite or stored sentinel. Remove `.writing:focus { outline: none; }`: its specificity defeats the shared `:focus-visible`, and the existing test checks focus ownership, not whether it is painted. Use the existing immediate 2px ring, offset 3px; retain the native accent caret and selection.

### Proposed contrast pairs

One new role, `--desk`: **#e7e4da / #171614** (light/dark). Keep light paper/raised **#f8f6f0 / #fffdf8**. Warm the dark paper/raised to **#272521 / #302e2a**; keep the existing inks, pen blue and semantic mark colours in both themes. All colours belong in the root/theme tokens, never in the editor module. The paper/desk contrast is intentionally 1.18:1 in both: a decorative material boundary, not a control or state indicator.

Calculated from those proposed opaque hexes plus the `7fed06b` inks, using the WCAG sRGB linearisation and `(Llighter + .05)/(Ldarker + .05)` used in `tests/design/contrast.test.ts:13–35`. Ratios are light / dark; slash-separated grounds within a row correspond by position.

| Foreground | Ground(s) | Light | Dark |
|---|---|---:|---:|
| `text` | surface / raised / desk | 14.09 / 14.98 / 11.97 | 12.72 / 11.26 / 15.03 |
| `text-muted` | surface / raised / desk | 5.77 / 6.13 / 4.90 | 7.70 / 6.82 / 9.10 |
| `diff-insert-text` | `diff-insert-bg` | 7.14 | 8.14 |
| `diff-delete-text` | `diff-delete-bg` | 5.88 | 7.28 |
| `text` | `diff-target-bg` | 12.04 | 8.22 |
| `diff-stale-text` | surface | 5.85 | 7.52 |
| `accent` (link) | surface | 8.03 | 9.12 |
| `accent-contrast` | accent | 8.53 | 9.27 |
| `danger` / `warning` | raised | 6.95 / 6.60 | 8.01 / 8.45 |
| `focus-ring` | surface / raised / desk | 5.95 / 6.32 / 5.05 | 9.01 / 7.98 / 10.65 |
| `control-border` | surface / raised / desk | 3.56 / 3.79 / 3.03 | 4.42 / 3.91 / 5.22 |

The light control edge on the desk is the limiting pair (3.03:1). Reserve `--border` for decorative separators, not an active boundary. Retain underline vs strike, dotted stale treatment and block-side mark; do not dim a parent via opacity.

## Architecture

`src/app/globals.css:1–4` imports tokens then base; editor-local CSS adds document layout. The header and main are siblings, and `.writing` is the ProseMirror textbox **inside** `EditorContent`, not the main. Non-idle controls are portalled into a noneditable widget at the target; the idle Ask button is a `BubbleMenu`. Do not move controls into the header, alter tab order, or target every descendant `p` as prose (failure/rationale text also lives inside the editor). No persistence, suggestion, Markdown or copy change is needed.

## Start Here

`src/adapters/inbound/editor/editor-surface.module.css:1–29,40–69`: restore visible editor focus, then establish the sheet inset and blank editing target. Check the **integrated** result at 360px, 1920px, with a long error, and with a focused empty draft in both themes. The contrast figures above are calculated, not a rendered audit. No browser, server or pipeline was run; no project files were changed by this scout.
