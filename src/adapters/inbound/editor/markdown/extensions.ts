import { Extension, type JSONContent } from "@tiptap/core";
import { CodeBlock } from "@tiptap/extension-code-block";
import { isAllowedUri, Link } from "@tiptap/extension-link";
import { BulletList, OrderedList } from "@tiptap/extension-list";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Markdown } from "@tiptap/markdown";
import { isHistoryTransaction } from "@tiptap/pm/history";
import StarterKit from "@tiptap/starter-kit";

// Only neighbours affect the bullet, never the index of an unrelated paragraph elsewhere in the document.
const bulletMarkers = new WeakMap<JSONContent, string>();

export const extensions = [
  StarterKit.configure({ trailingNode: false, bulletList: false, orderedList: false, codeBlock: false, paragraph: false, link: false }),
  ...["table", "image"].map(name => Extension.create({
    name: `literal_${name}`, markdownTokenName: name,
    parseMarkdown(token, h) {
      const text = h.createTextNode(token.raw!.trimEnd());
      return name === "table" ? h.createNode("paragraph", {}, [text]) : text;
    },
  })),
  BulletList.extend({
    renderMarkdown(node, h, ctx) {
      const star = ctx.previousNode?.type === this.name && bulletMarkers.get(ctx.previousNode) !== "*";
      bulletMarkers.set(node, star ? "*" : "-");
      return star ? (node.content ?? []).map((item, i) => h.renderChild!(item, i).replace(/^-/, "*")).join("\n") : this.parent!(node, h, ctx);
    },
  }),
  OrderedList.extend({
    renderMarkdown(node, h, ctx) {
      // An unused Markdown reference definition separates ordered lists without adding a visible block.
      return (ctx.previousNode?.type === this.name ? "[//]: #\n\n" : "") + this.parent!(node, h, ctx);
    },
  }),
  CodeBlock.extend({
    parseMarkdown(token, h) {
      return this.parent!(token.raw ? { ...token, raw: token.raw.trimStart() } : token, h);
    },
    renderMarkdown(node, h) {
      const language: string = node.attrs?.language ?? "", code = h.renderChildren(node.content ?? []);
      const tilde = language.includes("`");
      let fence = tilde ? "~~~" : "```";
      for (const [run] of code.matchAll(tilde ? /~{3,}/g : /`{3,}/g)) if (run.length >= fence.length) fence = run + run[0];
      return `${fence}${tilde && language.startsWith("~") ? " " : ""}${language}\n${code}\n${fence}`;
    },
  }),
  Paragraph.extend({
    parseMarkdown(token, h) {
      if (token.tokens?.length === 1 && token.tokens[0]!.type === "image") return h.createNode("paragraph", {}, h.parseInline(token.tokens));
      return this.parent!(token, h);
    },
    renderMarkdown(node, h, ctx) {
      return this.parent!(node, h, ctx).replace(/^( {0,3})(#{1,6})(?=\s|$)/gm, "$1\\$2");
    },
  }),
  Link.extend({
    dispatchTransaction({ transaction, next }) {
      // Restoring stored Markdown or replaying history isn't new typing.
      if (isHistoryTransaction(transaction) || transaction.getMeta("addToHistory") === false) transaction.setMeta("preventAutolink", true);
      next(transaction);
    },
    parseMarkdown(token, h) {
      return isAllowedUri(token.href) ? this.parent!(token, h) : h.parseInline(token.tokens ?? []);
    },
  }).configure({
    markdownLinks: true, openOnClick: false,
    shouldAutoLink: text => /^(?:https?|ftp):\/\/[a-z\d-]/i.test(text) || /^www\.[A-Za-z\d-]/.test(text)
      || /^(?:mailto:)?[\w.+-]+@[\w-]+(?:\.[\w-]*[a-z\d])+$/i.test(text),
  }),
  Markdown,
];
