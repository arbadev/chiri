import { Slice, type Node } from "@tiptap/pm/model";
import { Transform } from "@tiptap/pm/transform";
import type { EditorProps } from "@tiptap/pm/view";
import type { Editor } from "@tiptap/react";
import { canonicalMarkdown } from "./blocks";

// Paste reads Markdown, and copy writes it: the editor view props, moved unchanged out of the editor surface.
export function clipboardProps(editor: Editor): EditorProps {
  const manager = editor.markdown!;
  return {
    handlePaste(view, event) {
      const data = event.clipboardData, text = data?.getData("text/plain");
      const fence = editor.isActive("codeBlock"), { empty, $from } = view.state.selection;
      // At a code span's edge, or on the line after one, code is only the mark that typing would continue.
      const coded = (node: Node | null) => !!node && !!editor.schema.marks.code!.isInSet(node.marks);
      if (text && (fence || (empty ? coded($from.nodeBefore) && coded($from.nodeAfter) : editor.isActive("code")))) {
        view.dispatch(view.state.tr.insertText(text.replace(/\r\n?|\n/g, fence ? "\n" : " ")).setMeta("preventAutolink", true).scrollIntoView());
        return true;
      }
      const html = data?.getData("text/html"), vscode = data?.getData("vscode-editor-data");
      let mode: unknown;
      if (vscode) {
        try { mode = JSON.parse(vscode)?.mode; } catch { /* Treat malformed metadata like a missing mode. */ }
      }
      const invalidMode = !!vscode && typeof mode !== "string", prose = mode === "markdown" || mode === "plaintext";
      if (typeof mode === "string" && mode && !prose) return false; // CodeBlock needs only the source text and language.
      if (html && !prose) {
        const doc = document.implementation.createHTMLDocument();
        doc.documentElement.innerHTML = html;
        // Only styling wrappers? Use the source text. Never pass malformed metadata to CodeBlock.
        if (!text || doc.body.querySelector(":not(div, span, br)")) return invalidMode ? view.pasteHTML(html) : false;
      }
      if (!text) return invalidMode;
      const plainFallback = () => html || invalidMode || prose ? view.pasteText(text) : false;
      let parsed: Node;
      try { parsed = editor.schema.nodeFromJSON(manager.parse(text)); parsed.check(); }
      catch { return plainFallback(); }
      const inline = parsed.childCount === 1 && parsed.firstChild!.type === editor.schema.nodes.paragraph;
      const only = inline && parsed.firstChild!.childCount === 1 ? parsed.firstChild!.firstChild : null;
      if (!view.state.selection.empty && only?.text === text && only.marks.some(mark => mark.type.name === "link")) return plainFallback();
      const slice = inline ? Slice.maxOpen(parsed.content) : new Slice(parsed.content, 0, 0);
      // Already parsed: Tiptap's external paste rules would interpret escaped markup a second time.
      view.dispatch(view.state.tr.replaceSelection(slice).setMeta("paste", true).setMeta("preventAutolink", true).scrollIntoView());
      return true;
    },
    clipboardTextSerializer(slice, view) {
      const { $from, $to, to, empty } = view.state.selection;
      if (!empty && $from.sameParent($to) && $from.parent.isTextblock) {
        const block = $from.parent, start = $from.parentOffset, end = $to.parentOffset;
        if (block.type.spec.code) return block.textBetween(start, end);
        if (start > 0 || end < block.content.size) {
          const content = block.content.cut(start, end), only = content.childCount === 1 ? content.firstChild! : null;
          // Part of a table kept as text copies as that text, with its line ends.
          if (only?.isText && !only.marks.length && only.text!.includes("\n")) return only.text!;
          return manager.renderNodeToMarkdown({ type: "paragraph", content: content.toJSON() });
        }
      }
      // Set numbering on the intact tree: an open slice may omit a list item's required first paragraph.
      const copy = new Transform(view.state.doc);
      let root = 0;
      for (let depth = 1; depth <= slice.openStart; depth++) {
        const node = $from.node(depth), index = $from.index(depth);
        if (node.type.name === "orderedList" && index) copy.setNodeAttribute($from.before(depth), "start", node.attrs.start + index);
        if (node.type.name === "listItem" && index && to <= $from.end(depth)) root = depth;
      }
      const pos = copy.doc.resolve($from.pos), offset = pos.start(root);
      const content = root || copy.docChanged ? pos.node(root).content.cut(pos.pos - offset, to - offset) : slice.content;
      return canonicalMarkdown(editor.schema.topNodeType.create(null, content), manager);
    },
  };
}
