# Code Context

**Recommendation: a proofreader’s masthead.** Put the italic Chiri name, current draft title, provider and save state on one ruled line aligned with the writing column. One tiny insertion mark is enough identity. The draft, not the header, remains the main event.

## Files Retrieved

- `design.md:3-31`; `SPEC.md:104-118,150-164,178-230` — locked paper/ink palette, italic wordmark, 70ch measure, 24px gutters, exact copy and accessibility contract. `[MASKED-PATH]` and `[MASKED-PATH]` — app scope: no hero, decorative motion, status dots or tracked-cap labels.
- `src/adapters/inbound/editor/editor-surface.tsx:17-50,62-70,100-113,139-155`; `src/adapters/inbound/editor/copy.ts:20-34`; `src/composition/server.ts:8-15` — live title, save states, validated provider, markup and notices.
- `src/app/globals.css:1-4`; `src/design/tokens.css:3-51,54-80`; `src/design/base.css:3-35,49-52,83-85,94-100`; `src/adapters/inbound/editor/editor-surface.module.css:40-69` — shared shell versus editor-only selectors; mobile dock. `src/app/design/page.tsx:9-17` also uses the global header, but has only two children.
- `src/app/layout.tsx:1-14`; `SPEC.md:56-58`; `package.json:27-28` — current metadata is title `Chiri` only; no existing favicon asset found. Installed Next docs: `node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/01-metadata/app-icons.md:15-26` and `node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-metadata.md:581-598`.
- `e2e/smoke.spec.ts:10-14`; `e2e/first-run.spec.ts:3-9`; `e2e/core-flow.spec.ts:25-33,44-48`; `e2e/accessibility.spec.ts:4-12,23-32`; `tests/design/contrast.test.ts:4-11,22-37` — exact banner heading and demo text, editor hooks, first Tab and live announcement, light/dark contrast pairs.

## Key Code

`<header className={styles.header}>` has four direct children: `<h1>{copy.wordmark}</h1>`, the title span with `caption` and `styles.title`, a provider `span.caption`, and `<span className="state-name" role="status">{copy[\`save.${saveState}\`]}</span>`. Title is the first block’s heading text or `document.untitled`, not a switcher. Provider is `Demo mode`, `claude`, `openrouter`, or **the full misconfiguration notice**. Save is `saved | saving | unavailable | conflict`; the last two are sentences instructing the writer to copy their work. Recovery is a separate status under `main`.

## Architecture

- **Masthead.** Keep the full-bleed 1px bottom rule; inset its contents to the same edges as `body > main`. With the header still in the inherited prose face/size, `padding-inline: max(var(--space-5), calc((100% - var(--measure)) / 2));` gives those edges. Keep the 24px bold italic serif name. Use one short vertical rule before the title, not a printed separator. Let the title take spare width (`min-inline-size: 0`, existing ellipsis). Provider/save: untracked system sans, muted ink on paper; no pills or shadows. Reserve about `7ch` for short save labels so `Saved` → `Saving…` doesn’t push the title. No pulse or spinner for the 300ms debounce.
- **Mark A (preferred).** A manuscript line interrupted at its insertion point, with a proofreader’s caret below the gap. On a 16-unit grid: segments x2–6 and x10–14 at y5; caret from (4,12) through (8,7) to (12,12); 2-unit strokes. It reads as an edit, not a lone disclosure chevron or AI sparkle. Use the same silhouette at 16–20px beside the name and in the tab. One `public/chiri-mark.svg` can supply `metadata.icons.icon` and a CSS mask on the heading’s empty `::before`, inked with `var(--text)`. A standalone favicon doesn’t inherit page tokens: give the asset its own light/dark treatment. No focus stop or second accessible name.
- **Mark B (leaner).** Keep the mast purely typographic and put that proof mark **only** in `src/app/icon.svg`; Next generates the icon link. Pick A or B, not both routes. For either, keep `title: "Chiri"` and `lang="en"`; use the exact sentence at `SPEC.md:58` as the static metadata description. No draft text in the tab or metadata, manifest, social card or new on-screen copy.
- **Compression.** At the existing `max-width: 40rem` breakpoint, use two compact rows in DOM order: wordmark + elastic title, then provider left + save right. Use `--space-1` between rows and retain the 24px gutters (312px usable at 360). Give a null provider or save failure a full-width wrapping line on either layout; only the **title** may ellipsize. No fixed header height. Scope changes to `styles.header` and its children, not bare `.caption`, `.state-name` or a global four-child header grid.
- **Wiring.** Keep the native banner heading named exactly `Chiri`, visible `Demo mode` inside the banner, and the editor first in tab order. Keep the save status mounted; never make the whole header live on every title edit. `data-testid="editor"`, `data-save-state`, `data-session-state`, `data-revision`, textbox role/name and `aria-multiline` belong on the **editor**. Leave `main`’s polite atomic suggestion announcement, keyboard capture, recovery notice, and the bottom dock’s 45dvh scroll allowance alone.

## Start Here

Open `src/adapters/inbound/editor/editor-surface.tsx:139-155`, then `src/adapters/inbound/editor/editor-surface.module.css:62-69`. No changes to save logic, copy, provider selection or tokens are needed.

Read-only at `fm/chiri-dsn-p1` / `7fed06b`. No render, pipeline or tests run. Residual visual checks: a long unbroken title plus both warning sentences at 360px/zoom; 16px favicon in both tab themes. Check actual text bounds, not just horizontal scrolling: `html, body` already clip overflow.
