import { decodeHtmlEntities, Extension, getSchema, InputRule, type Extensions, type JSONContent, type MarkdownToken } from "@tiptap/core";
import { Code } from "@tiptap/extension-code";
import { CodeBlock } from "@tiptap/extension-code-block";
import { Heading } from "@tiptap/extension-heading";
import { isAllowedUri, Link } from "@tiptap/extension-link";
import { BulletList, ListItem, OrderedList } from "@tiptap/extension-list";
import { Paragraph } from "@tiptap/extension-paragraph";
import { Markdown, MarkdownManager } from "@tiptap/markdown";
import { isHistoryTransaction } from "@tiptap/pm/history";
import StarterKit from "@tiptap/starter-kit";

import {
  bareAddress, escapeBlockStarts, fencesPastItemText, listIndent, listItemToken, proseInline, proseToken, splitCodeSpans, unmodeledHtml, withoutAutolinks,
} from "./prose";

// Only neighbours affect the bullet, never the index of an unrelated paragraph elsewhere in the document.
const bulletMarkers = new WeakMap<JSONContent, string>();
const tableLexer = new MarkdownManager().instance;
const orderedTokenizer = OrderedList.config.markdownTokenizer!;
// A backslash escape, or an entity Tiptap decodes in text.
const markdownTextEscape = /\\([!-/:-@[-`{-~])|&(?:#\d{1,7}|#[xX][\da-fA-F]{1,6}|lt|gt|quot|amp);/g;
// Link text unescapes `\[` and `\]`, so a stored literal image reads back as an image: give it the text it was stored as.
const imageInLink = (token: MarkdownToken): MarkdownToken => token.type === "image"
  ? { ...token, raw: token.raw!.replace(markdownTextEscape, (match, char?: string) => char ?? decodeHtmlEntities(match)) }
  : token.tokens ? { ...token, tokens: token.tokens.map(imageInLink) } : token;

const kit = StarterKit.configure({
  trailingNode: false, bulletList: false, orderedList: false, listItem: false, code: false, codeBlock: false, paragraph: false, heading: false, link: false,
});
export const extensions = [
  kit,
  // The editor promises both keys; StarterKit binds history only to the platform's Mod.
  Extension.create({
    name: "historyKeys",
    addKeyboardShortcuts() {
      const undo = () => this.editor.commands.undo(), redo = () => this.editor.commands.redo();
      return { "Ctrl-z": undo, "Meta-z": undo, "Shift-Ctrl-z": redo, "Shift-Meta-z": redo };
    },
  }),
  // After the starter kit's marks, code is innermost and can share its text with bold, italic, strikethrough or a link.
  Code.extend({
    excludes: "",
    renderMarkdown(node, h, ctx) {
      // A code piece split by splitCodeSpans picks its own fence and padding, not those of the whole run.
      const text: unknown = node.attrs?.text;
      return this.parent!(node, h, typeof text === "string" ? { ...ctx, meta: { ...ctx.meta, markText: text.trim() } } : ctx);
    },
  }),
  ...["table", "image"].map(name => Extension.create({
    name: `literal_${name}`, markdownTokenName: name,
    parseMarkdown(token, h) {
      const text = h.createTextNode(token.raw!.trimEnd());
      return name === "table" ? h.createNode("paragraph", {}, [text]) : text;
    },
  })),
  Extension.create({
    name: "literalHtml", markdownTokenName: "html",
    markdownTokenizer: {
      name: "literalDetails", level: "block", start: () => -1,
      tokenize(source, _tokens, lexer) {
        // Marked's ordinary HTML block ends on a blank line, not the closing details tag.
        const raw = /^ {0,3}<details(?=[\s>])[\s\S]*?<\/details\s*>/i.exec(source)?.[0];
        if (raw) return { type: "html", block: true, raw, text: raw };
        const escaped = /^(?:&#32;)? {0,3}&lt;(?:!--[\s\S]*?--&gt;|details(?=[\s/&])[\s\S]*?&lt;\/details\s*&gt;)(?=[ \t]*(?:\n|$))/i.exec(source)?.[0];
        if (escaped && bareAddress.test(escaped)) {
          // Re-lex normally, including writer-applied marks, but not automatic links inside literal HTML.
          return { type: "html", raw: escaped, escaped: true, tokens: lexer.blockTokens(escaped.replace("&lt;", "&#60;")) };
        }
      },
    },
    parseMarkdown(token, h) {
      if (token.escaped) return h.parseBlockChildren!(token.tokens!.map(withoutAutolinks));
      const raw = token.raw!.replace(/\n+$/, "");
      if (!unmodeledHtml(raw)) {
        // Preserve literal tags inside a modeled block without losing its own formatting.
        const escaped = h.tokenizeInline!(raw).map(t => proseToken(t).raw).join("");
        return escaped === raw ? [] : h.parseChildren([{ ...token, raw: escaped, text: escaped }]);
      }
      return raw.split("\n\n").map(paragraph => h.createNode("paragraph", {}, paragraph.split("\n").flatMap((line, i) => [
        ...(i ? [h.createNode("hardBreak")] : []), ...(line ? [h.createTextNode(line)] : []),
      ])));
    },
  }),
  Extension.create({
    name: "escapedHtml",
    markdownTokenizer: {
      name: "escapedHtml", level: "inline", start: "&lt;",
      tokenize(source, _tokens, lexer) {
        // Re-lex the tag without automatic links; explicit marks inside its attributes still belong to the writer.
        const raw = /^&lt;(?:!--[^\n]*?--&gt;|\/?[a-z][\w:-]*(?=[\s/&]|$)(?:"[^"\n]*"|'[^'\n]*'|(?!&gt;)[^'"\n])*?&gt;)/i.exec(source)?.[0];
        if (raw && bareAddress.test(raw)) return { type: "escapedHtml", raw, tokens: lexer.inlineTokens(raw.replace("&lt;", "&#60;")) };
      },
    },
    parseMarkdown(token, h) { return h.parseInline(token.tokens!.map(withoutAutolinks)); },
  }),
  ListItem.extend({
    parseMarkdown(token, h) { return this.parent!(listItemToken(token), { ...h, parseInline: tokens => h.parseInline(proseInline(tokens)) }); },
  }),
  Heading.extend({
    parseMarkdown(token, h) { return this.parent!(proseToken(token), h); },
    // An ATX heading ends at the first physical newline. shortcut: Tiptap 3.35.1 writes a heading's trailing run of # bare,
    // which CommonMark reads after a space or tab as the closing sequence; escape its first # until Tiptap does.
    renderMarkdown(node, h, ctx) { return this.parent!(splitCodeSpans(node), h, ctx).replaceAll("  \n", "<br>").replace(/([ \t])(#+[ \t]*)$/, "$1\\$2"); },
  }),
  BulletList.extend({
    renderMarkdown(node, h, ctx) {
      const star = ctx.previousNode?.type === this.name && bulletMarkers.get(ctx.previousNode) !== "*";
      bulletMarkers.set(node, star ? "*" : "-");
      return star ? (node.content ?? []).map((item, i) => h.renderChild!(item, i).replace(/^-/, "*")).join("\n") : this.parent!(node, h, ctx);
    },
  }),
  OrderedList.extend({
    markdownTokenizer: {
      ...orderedTokenizer,
      tokenize(src, tokens, lexer) {
        // Find the list's lines without lexing them, then tokenize those lines with the item indentation corrected.
        const raw = orderedTokenizer.tokenize(src, tokens, { inlineTokens: () => [], blockTokens: () => [] })?.raw;
        const list = raw && orderedTokenizer.tokenize(listIndent(raw), tokens, lexer);
        return list ? { ...fencesPastItemText(list), raw } : undefined;
      },
    },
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
      const previous = ctx.previousNode?.type, only = node.content?.length === 1 ? node.content[0] : undefined;
      let markdown = this.parent!(splitCodeSpans(node), h, ctx);
      if (!only?.marks?.length && only?.text?.includes("\n")) {
        // A paste at the table's edge can leave one multiline text node that is no longer a table.
        const [table] = tableLexer.lexer(only.text);
        if (table?.type === "table" && table.raw.trimEnd() === only.text) return only.text;
        markdown = markdown.replaceAll("\n", "&#10;");
      }
      return escapeBlockStarts(markdown, previous === "bulletList" || previous === "orderedList");
    },
  }),
  Link.extend({
    dispatchTransaction({ transaction, next }) {
      // Restoring stored Markdown or replaying history isn't new typing.
      if (isHistoryTransaction(transaction) || transaction.getMeta("addToHistory") === false) transaction.setMeta("preventAutolink", true);
      next(transaction);
    },
    // shortcut: Tiptap 3.35.1's typed-link rule reads only a bare address, which cannot hold a space. A typed
    // `[text](<address>)` goes through that rule with a stand-in address, so its image, escape and code-span checks still
    // apply, and the link gets the real address. Like that rule it reads the typed text, so formatting typed inside the
    // address has already lost its markers; a title after `<address>` stays text. Drop this when Tiptap reads `<…>`; a
    // rule that finds by pattern rather than by function is left as Tiptap made it.
    addInputRules() {
      return this.parent!().map(rule => {
        const bare = rule.find;
        if (typeof bare !== "function") return rule;
        return new InputRule({ handler: rule.handler, undoable: rule.undoable, find: text => {
          const angle = /\(<((?:\\.|[^\n<>\\])+)>\)$/.exec(text);
          if (!angle) return bare(text);
          const match = bare(`${text.slice(0, angle.index)}(x)`), href = angle[1]!.replace(/\\([!-/:-@[-`{-~])/g, "$1");
          return match && isAllowedUri(href) ? { ...match, text: text.slice(match.index), data: { ...match.data, href } } : null;
        } });
      });
    },
    parseMarkdown(token, h) {
      return isAllowedUri(token.href) ? this.parent!(imageInLink(token), h) : h.parseInline(token.tokens ?? []);
    },
    // shortcut: Tiptap 3.35.1 writes every address bare, and CommonMark ends a bare address at a space. An address with a
    // space or tab goes between angle brackets with \ < > escaped, which keeps its exact text, until Tiptap does this.
    renderMarkdown(node, h, ctx) {
      const href: string = node.attrs?.href ?? "";
      return this.parent!(/[ \t]/.test(href) ? { ...node, attrs: { ...node.attrs, href: `<${href.replace(/[\\<>]/g, "\\$&")}>` } } : node, h, ctx);
    },
  }).configure({
    markdownLinks: true, openOnClick: false,
    shouldAutoLink: text => /^(?:https?|ftp):\/\/[a-z\d-]/i.test(text) || /^www\.[A-Za-z\d-]/.test(text)
      || /^(?:mailto:)?[\w.+-]+@[\w-]+(?:\.[\w-]*[a-z\d])+$/i.test(text),
  }),
  Markdown,
];

export const collaborationExtensions = (binding: Extensions) => [kit.configure({ undoRedo: false }), ...extensions.slice(1), ...binding];
// Opening and migration use exactly the editor's schema and Markdown rules, without constructing an editor.
export const manuscriptSchema = getSchema(extensions);
export const manuscriptMarkdown = new MarkdownManager({ extensions });
