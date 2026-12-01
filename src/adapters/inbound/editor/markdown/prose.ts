import { encodeHtmlEntities, type MarkdownToken } from "@tiptap/core";
import { detectMarkerType, ORDERED_LIST_MARKER_PATTERN } from "@tiptap/extension-list";

export const bareAddress = /:\/\/|www\.|@/i;
export function withoutAutolinks(token: MarkdownToken): MarkdownToken {
  if (token.type === "link" && !token.raw!.startsWith("[") && !token.raw!.startsWith("<")) return { type: "text", text: token.raw!.replace(/\\([\\`*_[\]~])/g, "$1") };
  return token.tokens ? { ...token, tokens: token.tokens.map(withoutAutolinks) } : token;
}

// These tags have nodes or marks in the editor's StarterKit schema.
const modeledTag = /^<\/?(?:a|b|blockquote|br|code|del|em|h[1-6]|hr|i|li|ol|p|pre|s|span|strike|strong|u|ul)(?=[\s/>])/i;
export const unmodeledHtml = (raw: string) => !modeledTag.test(raw.trimStart());

// Work with lexed tokens: br and code already have their own types; neither is a soft wrap.
export function proseToken(token: MarkdownToken): MarkdownToken {
  if (token.type === "checkbox") return { type: "text", text: token.raw! };
  if (token.type === "html" && /^<br\s*\/?>$/i.test(token.raw!)) return { ...token, type: "br" };
  if (token.type === "html" && !token.block && unmodeledHtml(token.raw!)) {
    // A surrounding modeled tag may collect its children's raw HTML for DOM parsing.
    const text = token.raw!.replace(/[ \t]*\n[ \t]*/g, " ");
    return { type: "escape", text, raw: encodeHtmlEntities(text) };
  }
  if (token.tokens) return { ...token, tokens: proseInline(token.tokens) };
  if (token.type === "text" && token.text?.includes("\n")) return { ...token, text: token.text.replace(/[ \t]*\n[ \t]*/g, " ") };
  return token;
}

export function proseInline(tokens: MarkdownToken[]): MarkdownToken[] {
  // A literal image is stored as `!\[alt\](address)`: its address reads back as text, not as an automatic link.
  if (tokens.some((t, i) => t.type === "escape" && t.text === "[" && tokens[i - 1]?.raw?.endsWith("!"))) tokens = tokens.map(withoutAutolinks);
  return tokens.flatMap((t, i) => {
    const token = proseToken(t);
    if (tokens[i - 1]?.type !== "br" || token.type !== "text" || !/^[ \t]/.test(token.text!)) return token;
    const text = token.text!.replace(/^[ \t]+/, "");
    return text ? { ...token, text } : [];
  });
}

export function listItemToken(token: MarkdownToken): MarkdownToken {
  const [marker, ...blocks] = token.tokens ?? [];
  if (marker?.type !== "checkbox") return token;
  // Tight items carry a block-level checkbox before the text; loose items carry it inline.
  const inline = [marker];
  if (blocks[0]?.type === "text") {
    const text = blocks.shift()!;
    inline.push(...(text.tokens ?? [text]));
  }
  return { ...token, tokens: [{ type: "paragraph", tokens: inline }, ...blocks] };
}

const orderedItem = new RegExp(`^(\\s*)(${ORDERED_LIST_MARKER_PATTERN})[.)]\\s`);

// shortcut: Tiptap 3.35.1's ordered-list tokenizer de-indents an item's continuation lines without its "." or ")",
// so this removes that column first; drop it when Tiptap fixes the tokenizer (the reload tests then fail).
export function listIndent(list: string): string {
  let column = Infinity;
  return list.split("\n").map(line => {
    const item = orderedItem.exec(line);
    if (item && (/^\d+$/.test(item[2]!) || detectMarkerType(item[2]!))) column = item[1]!.length + item[2]!.length + 1;
    else if (line.length - line.trimStart().length > column) return line.slice(0, column) + line.slice(column + 1);
    return line;
  }).join("\n");
}

// The same tokenizer trims an item's first block, so a fence set further in than the item's text (four spaces under
// "1.") keeps that indentation only in its code and closing fence; remove it as CommonMark does.
export function fencesPastItemText(token: MarkdownToken): MarkdownToken {
  if (token.type === "list" && token.ordered) return { ...token, items: token.items!.map(fencesPastItemText) };
  if (token.type === "list_item") return { ...token, tokens: token.tokens!.map(fencesPastItemText) };
  const pad = token.type === "code" ? /^([`~])\1\1[\s\S]*\n( +)\1{3,}[ \t]*$/.exec(token.raw!)?.[2]!.length : 0;
  return pad && token.text ? { ...token, text: token.text.replace(new RegExp(`^ {1,${pad}}`, "gm"), "") } : token;
}

const orderedPrefix = new RegExp(`^([^\\S\\r\\n]*)(${ORDERED_LIST_MARKER_PATTERN})([.)])(?=\\s|$)`, "gm");

export function escapeBlockStarts(markdown: string, afterList: boolean): string {
  // Inline *, [, `, ~ and > are already protected by the text renderer.
  return markdown
    .replace(/^[ \t]+/gm, (indent, offset) => {
      if (offset === 0 && indent.length < 4 && !indent.includes("\t") && !afterList) return indent;
      return (indent[0] === " " ? "&#32;" : "&#9;") + indent.slice(1);
    })
    .replace(orderedPrefix, (full, indent, marker, delimiter) => /^\d+$/.test(marker) || detectMarkerType(marker) ? `${indent}${marker}\\${delimiter}` : full)
    .replace(/^( {0,3})(?=#{1,6}(?:\s|$)|[-+](?:[ \t]|$)|(?:-[ \t]*){3,}$|(?:=+|-+)[ \t]*$)/gm, "$1\\");
}
