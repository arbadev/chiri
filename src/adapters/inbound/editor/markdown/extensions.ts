import { CodeBlock } from "@tiptap/extension-code-block";
import { isAllowedUri, Link } from "@tiptap/extension-link";
import { BulletList } from "@tiptap/extension-list";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Markdown } from "@tiptap/markdown";
import { isHistoryTransaction } from "@tiptap/pm/history";
import StarterKit from "@tiptap/starter-kit";

export const extensions = [
  StarterKit.configure({ trailingNode: false, bulletList: false, codeBlock: false, paragraph: false, link: false }),
  BulletList.extend({
    renderMarkdown(node, h, ctx) {
      if (ctx.previousNode?.type !== this.name) return this.parent!(node, h, ctx);
      // Distinct markers keep adjacent lists separate on reload, including inside a list or quote.
      const marker = ctx.index % 2 ? "*" : "+";
      return (node.content ?? []).map((item, i) => h.renderChild!(item, i).replace(/^-/, marker)).join("\n");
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
