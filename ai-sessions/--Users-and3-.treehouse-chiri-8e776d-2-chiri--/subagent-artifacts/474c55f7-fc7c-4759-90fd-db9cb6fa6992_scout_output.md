# Code Context

Verified checkout: `fm/chiri-eng-k1`, HEAD `e027026`. Read-only inspection.

## Files Retrieved / Key Code

| Path and lines | Finding |
|---|---|
| `src/adapters/inbound/editor/markdown/blocks.ts:12–48`; `src/adapters/inbound/editor/markdown/extensions.ts:138–153`; `node_modules/@tiptap/extension-paragraph/src/paragraph.ts:77–89,100–121` | Canonical Markdown renders each block **with sibling context**, then joins with `"\n\n"`. The first empty paragraph in a run renders `""`; each subsequent one renders `"&nbsp;"` (six UTF-16 units). The separator belongs to neither block. `blockRange` independently rejects both zero-width Markdown ranges and selections containing only empty paragraphs. |
| `src/adapters/inbound/editor/editor-surface.tsx:179–192` | A fresh blank sheet opens as an empty H1, not a paragraph. A named new sheet opens with its caret in an empty paragraph **after** the H1. Decide these cases separately. |
| `src/domain/model.ts:14–19,31`; `src/domain/request.ts:6–17`; `src/application/request-suggestion.ts:12–20`; `src/adapters/outbound/suggestion/prompt.ts:9–17` | `TextRange` requires `from < to`. The application derives `original` by slicing actual Markdown; the prompt sends before/target/after. Removing only the editor rejection cannot support the common `""` case; allowing only marker-backed targets would expose storage syntax as target text. |
| `src/adapters/inbound/editor/suggestion/flow.ts:34–50,94–99,129–158,175–199,202–246` | Ask, flush, carry and Accept all resolve a target. The update listener also treats a lone block serializing to nothing **in isolation** as gone. That would dismiss an intentionally empty target on unrelated typing, even if it has a marker in sibling context. |
| `src/adapters/inbound/editor/suggestion/decorations.ts:196–245`; `src/domain/document.ts:5–29` | Keep the nonempty **editor-node span**, even for a zero-byte Markdown target. It anchors overlay mapping and detects deletion. Same-markup text insertion already draws `<ins>` without `<del>`; changing block type can decorate the old empty block as deleted. Empty-string equality alone cannot identify which blank paragraph survived. |

## Architecture / safe seams

- **Outside-scope bytes matter.** Accept replaces the selected editor nodes, performs existing list joins, serializes the whole result and re-cuts the saved splice (`src/adapters/inbound/editor/suggestion/flow.ts:43–51,202–219`). For example, replacing the first of two empty paragraphs with `X` turns `"\n\n&nbsp;"` into `"X\n\n"`: the second paragraph survives, but its marker disappears. Preserve this distinction between unchanged neighboring *content* and identical neighboring *bytes*. Existing round-trip evidence: `e2e/markdown-io.spec.ts:281–304`.
- **Narrow option:** distinguish a collapsed caret on one eligible top-level blank from an empty selection result. Carry that editor-node identity through flush and stale checks. If real byte offsets must remain truthful, use an explicit insertion-target exception at the request boundary; keep ordinary edit ranges strict. Any blanket `from <= to` change also admits arbitrary insertion points in existing text. The current written contract is explicitly nonempty (`SPEC.md:343,443,484`).
- **Not equivalent:** borrowing a separator or adjacent prose to satisfy `from < to` misstates the target, and cannot work on a byte-empty sheet. Changing how empty paragraphs are persisted would change round trips for existing documents. Neither is necessary for the diff renderer.

## Existing assertions to distinguish

- Direct conflicts for empty-paragraph prompting: `tests/adapters/editor/round-trip.test.ts:123–132`; `e2e/editor-polish.spec.ts:242–263` (trailing paragraph on phone); `e2e/user-journey.spec.ts:318–332` and `docs/user-journey.md:32` (J3.7).
- Split rather than discard `e2e/markdown-io.spec.ts:306–317`: caret on one marker-backed paragraph and select-all across several blanks are different actions. Keep rejection of a boundary-only selection or a partial selection containing only a rule (`e2e/selection-focus.spec.ts:86–114`).
- `e2e/editor-polish.spec.ts:231–240` covers the blank **sheet**. Its present no-request assertion need change only if empty H1s are included. Preserve the no-write title-line behavior.
- `tests/domain/document.test.ts:14–17` and `tests/domain/request.test.ts:25–26` explicitly reject equality. If insertion is a separate target kind, these remain valid for ordinary edits.

## Start Here

`src/adapters/inbound/editor/markdown/blocks.ts:14–48`: it exposes the key mismatch—a real, selectable editor block may have no Markdown bytes. Resolve the insertion contract before touching serialization or diff rendering.