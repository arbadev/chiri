import { CodeBlock } from "@tiptap/extension-code-block";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";

// A literal fence in a code example must not close its enclosing Markdown block on reload.
const safeCodeBlock = CodeBlock.extend({
  renderMarkdown(node) {
    const text = (node.content ?? []).map(child => child.text ?? "").join("");
    let length = 3;
    for (const [run] of text.matchAll(/`{3,}/g)) length = Math.max(length, run.length + 1);
    const fence = "`".repeat(length);
    return `${fence}${node.attrs?.language ?? ""}\n${text}\n${fence}`;
  },
});

export const extensions = [
  StarterKit.configure({ codeBlock: false, trailingNode: false, link: { markdownLinks: true, openOnClick: false } }),
  safeCodeBlock, Markdown,
];
