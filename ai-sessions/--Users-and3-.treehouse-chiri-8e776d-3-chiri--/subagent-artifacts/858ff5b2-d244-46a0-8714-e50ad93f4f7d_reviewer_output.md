## Structured review

**Yes. Two ENG-4 blockers remain at `a9d5f40`.** The Web Locks serialize competing saves and first-open pointer creation. The new code-block delimiter exceeds the longest literal backtick run. The recorded gate passed **162/162 and 1/1**; the e2e is a page-load smoke test.

## Inline annotations

- **[W1] Hidden conflict loses the draft before the writer sees the warning.** Open A and B at the same revision. Save an edit in A. Type different text in B and immediately switch back to A, before B’s debounce expires. After a second, reload B from its background tab’s context menu, then select B. Hiding B checkpoints its text, but the failed save executes `if (conflict) stash(null);` (`src/adapters/inbound/editor/editor-surface.tsx:83`). The `!conflict` guard at line 105 prevents another checkpoint on page exit. B reopens with A’s text only. Preserve the conflicting checkpoint until explicit discard; verify this combined sequence, not just overlap and reload separately.
- **[W2] Saved literal text can become formatting on reload.** In a plain paragraph, type `x# Budget`, then delete only the `x`. The paragraph visibly says `# Budget`. Wait for **Saved** and reload: it becomes a heading reading `Budget`. `const markdown = manager.serialize(node.toJSON());` (`src/adapters/inbound/editor/markdown/blocks.ts:17`) emits the literal leading `#` unescaped; the pinned `MarkdownManager.ts:1212–1214` escapes inline delimiters but not `#`. Reload parses it as Markdown (`editor-surface.tsx:55`). Add an editor-tree-originated round trip for literal block prefixes.

**Sources:** Local source, gate log, report, and supplied overlap/hidden/reload traces only. Neither combined reproduction was executed.