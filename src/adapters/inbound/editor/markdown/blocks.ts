import type { MarkdownManager } from "@tiptap/markdown";
import type { Node } from "@tiptap/pm/model";
import type { TextRange } from "../../../../domain/model";

interface MarkdownBlock extends TextRange {
  markdown: string;
  editorFrom: number;
  editorTo: number;
}

const separator = "\n\n";

export function markdownBlocks(doc: Node, manager: MarkdownManager): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let from = 0;
  doc.forEach((node, editorFrom) => {
    const markdown = manager.serialize(node.toJSON());
    const to = from + markdown.length;
    blocks.push({ markdown, from, to, editorFrom, editorTo: editorFrom + node.nodeSize });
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
  const first = blocks.find(block => block.editorTo > from) ?? blocks.at(-1);
  const last = from === to ? first : blocks.findLast(block => block.editorFrom < to);
  return first && last && first.from < last.to ? { from: first.from, to: last.to } : null;
}
