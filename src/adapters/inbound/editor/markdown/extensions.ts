import { decodeHtmlEntities, encodeHtmlEntities, Extension, type JSONContent } from "@tiptap/core";
import { CodeBlock } from "@tiptap/extension-code-block";
import { Heading } from "@tiptap/extension-heading";
import { isAllowedUri, Link } from "@tiptap/extension-link";
import { BulletList, ListItem, OrderedList } from "@tiptap/extension-list";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Markdown } from "@tiptap/markdown";
import { isHistoryTransaction } from "@tiptap/pm/history";
import StarterKit from "@tiptap/starter-kit";

import { escapeBlockStarts, listItemToken, proseToken, unmodeledHtml } from "./prose";

// Only neighbours affect the bullet, never the index of an unrelated paragraph elsewhere in the document.
const bulletMarkers = new WeakMap<JSONContent, string>();

export const extensions = [
  StarterKit.configure({ trailingNode: false, bulletList: false, orderedList: false, listItem: false, codeBlock: false, paragraph: false, heading: false, link: false }),
  ...["table", "image"].map(name => Extension.create({
    name: `literal_${name}`, markdownTokenName: name,
    parseMarkdown(token, h) {
      const text = h.createTextNode(token.raw!.trimEnd());
      return name === "table" ? h.createNode("paragraph", {}, [text]) : text;
    },
  })),
  Extension.create({
    name: "literalHtml", markdownTokenName: "html",
    parseMarkdown(token, h) {
      const raw = token.raw!.replace(/\n+$/, "");
      if (!unmodeledHtml(raw)) {
        // Preserve literal tags inside a modeled block without losing its own formatting.
        const escaped = h.tokenizeInline!(raw).map(t => proseToken(t).raw).join("");
        return escaped === raw ? [] : h.parseChildren([{ ...token, raw: escaped, text: escaped }]);
      }
      return raw.split("\n\n").map(paragraph => h.createNode("paragraph", {}, paragraph.split("\n").flatMap((line, i) => {
        const literal = encodeHtmlEntities(line).replace(/([\\`*_[\]~])/g, "\\$1");
        return [...(i ? [h.createNode("hardBreak")] : []), ...h.parseInline(h.tokenizeInline!(literal))];
      })));
    },
  }),
  Extension.create({
    name: "escapedHtml",
    markdownTokenizer: {
      name: "escapedHtml", level: "inline", start: "&lt;",
      tokenize(source) {
        // Read an escaped tag as a unit so a URL in its attributes doesn't become a link on reload.
        const raw = /^&lt;(?:!--[^\n]*?--&gt;|\/?[a-z][\w:-]*(?=[\s/&]|$)(?:"[^"\n]*"|'[^'\n]*'|(?!&gt;)[^'"\n])*?&gt;)/i.exec(source)?.[0];
        if (raw && /:\/\/|www\.|@/i.test(raw) && !/[`*_[\]~]/.test(raw.replace(/\\./g, ""))) return { type: "escapedHtml", raw };
      },
    },
    parseMarkdown(token, h) {
      return h.createTextNode(decodeHtmlEntities(token.raw!.replace(/\\([\\`*_[\]~])/g, "$1")));
    },
  }),
  ListItem.extend({
    parseMarkdown(token, h) { return this.parent!(listItemToken(token), h); },
  }),
  Heading.extend({
    parseMarkdown(token, h) { return this.parent!(proseToken(token), h); },
  }),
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
      return this.parent!(proseToken(token), h);
    },
    renderMarkdown(node, h, ctx) {
      const previous = ctx.previousNode?.type;
      return escapeBlockStarts(this.parent!(node, h, ctx), previous === "bulletList" || previous === "orderedList");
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
