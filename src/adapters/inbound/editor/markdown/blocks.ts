import type { MarkdownManager } from "@tiptap/markdown";
import type { Node } from "@tiptap/pm/model";
import type { TextRange } from "../../../../domain/model";

interface MarkdownBlock extends TextRange {
  markdown: string;
  editorFrom: number;
  editorTo: number;
  node: Node;
}

const separator = "\n\n";

export function markdownBlocks(doc: Node, manager: MarkdownManager): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  const parent = doc.toJSON();
  let from = 0;
  doc.forEach((node, editorFrom, index) => {
    const markdown = manager.renderNodeToMarkdown(parent.content[index], parent, index);
    const to = from + markdown.length;
    blocks.push({ markdown, from, to, editorFrom, editorTo: editorFrom + node.nodeSize, node });
    from = to + separator.length;
  });
  return blocks;
}

export function canonicalMarkdown(doc: Node, manager: MarkdownManager): string {
  return markdownBlocks(doc, manager).map(block => block.markdown).join(separator);
}

export function blockRange(blocks: readonly MarkdownBlock[], selection: { from: number; to: number }): TextRange | null {
  const { from, to } = selection;
  // Selections are half-open; a cursor on a boundary belongs to the following block, except at EOF.
  let first = blocks.find(block => block.editorTo > from) ?? blocks.at(-1);
  let last = from === to ? first : blocks.findLast(block => block.editorFrom < to);
  if (first && last && first !== last) {
    // Text selections can land inside the empty opening/closing tokens of nested blocks.
    if (from > first.editorFrom && !first.node.textBetween(from - first.editorFrom - 1, first.node.content.size, "", "\uFFFC")) {
      first = blocks[blocks.indexOf(first) + 1];
    }
    if (to < last.editorTo && !last.node.textBetween(0, to - last.editorFrom - 1, "", "\uFFFC")) {
      last = blocks[blocks.indexOf(last) - 1];
    }
  }
  if (!first || !last || first.from >= last.to) return null;
  // Empty paragraphs can have nonempty storage markers, but aren't suggestion targets.
  const selected = blocks.slice(blocks.indexOf(first), blocks.indexOf(last) + 1);
  return selected.some(({ node }) => node.type.name !== "paragraph" || node.childCount) ? { from: first.from, to: last.to } : null;
}
