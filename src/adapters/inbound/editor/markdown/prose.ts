import { encodeHtmlEntities, type JSONContent, type MarkdownToken } from "@tiptap/core";
import { detectMarkerType, ORDERED_LIST_MARKER_PATTERN } from "@tiptap/extension-list";

export const bareAddress = /:\/\/|www\.|@/i;
export function withoutAutolinks(token: MarkdownToken): MarkdownToken {
  if (token.type === "link" && !token.raw!.startsWith("[") && !token.raw!.startsWith("<")) {
    return { type: "text", text: token.raw!.replace(/\\([\\`*_[\]~])/g, "$1") };
  }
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

const orderedItem = new RegExp(`^(\\s*)(${ORDERED_LIST_MARKER_PATTERN})[.)](\\s+)(.?)`);
// Columns as CommonMark counts them: a tab reaches the next multiple of four.
const column = (text: string, from = 0) => [...text].reduce((at, char) => char === "\t" ? at + 4 - at % 4 : at + 1, from);

// shortcut: Tiptap 3.35.1's ordered-list tokenizer cuts an item's continuation lines by characters, without the item's
// "." or ")". This rewrites each line's indentation so that cut ends at the CommonMark content column; drop it when
// Tiptap fixes the tokenizer (the reload tests then fail).
export function listIndent(list: string): string {
  let cut = 0, content = 0;
  return list.split("\n").map(line => {
    const item = orderedItem.exec(line);
    if (item && (/^\d+$/.test(item[2]!) || detectMarkerType(item[2]!))) {
      cut = item[1]!.length + item[2]!.length + 1;
      const after = column(item[1]! + item[2]!) + 1, gap = column(item[3]!, after) - after;
      content = after + (gap > 4 || !item[4] ? 1 : gap);
      return line;
    }
    const lead = /^[ \t]*/.exec(line)![0];
    let at = 0, i = 0;
    while (i < lead.length && at < content) at = column(lead[i++]!, at);
    // A tab across the content column keeps its columns past it, as spaces.
    return lead ? " ".repeat(cut + Math.max(0, at - content)) + line.slice(i) : line;
  }).join("\n");
}

// The same tokenizer trims the first block after an item's text, so a fence set further in than that text keeps the
// lost indentation in its code lines; measure it on the fence's own line and remove it, as CommonMark does.
export function fencesPastItemText(token: MarkdownToken): MarkdownToken {
  if (token.type === "list" && token.ordered) return { ...token, items: token.items!.map(fencesPastItemText) };
  if (token.type !== "list_item") return token;
  const [marker, ...lines] = token.raw!.split("\n"), item = orderedItem.exec(marker!);
  if (!item) return token; // marked built this item (an empty first line), already indented correctly
  const first = item[4] ? 1 : 0, tokens = token.tokens!.map(fencesPastItemText), code = tokens[first];
  const fence = code?.type === "code" && code.text && /^(?:`{3,}|~{3,})/.test(code.raw!) ? code.raw!.split("\n")[0]! : "";
  const line = fence && lines.find(next => next.trimStart() === fence);
  const pad = line ? line.length - line.trimStart().length - item[1]!.length - item[2]!.length - 1 : 0;
  if (pad > 0) tokens[first] = { ...code, text: code!.text!.replace(new RegExp(`^ {1,${pad}}`, "gm"), "") };
  return { ...token, tokens };
}

// Tiptap's writer keeps a code span open while another mark opens or closes inside it, writing that mark's syntax into
// the code. Giving each code piece its other marks and its text as attributes makes the span close and reopen around
// them, each piece with its own fence.
export function splitCodeSpans(node: JSONContent): JSONContent {
  if (!node.content) return node;
  return { ...node, content: node.content.map(child => {
    const others = child.marks?.filter(mark => mark.type !== "code");
    return others && others.length < child.marks!.length
      ? { ...child, marks: child.marks!.map(mark => mark.type === "code" ? { ...mark, attrs: { with: JSON.stringify(others), text: child.text } } : mark) }
      : child;
  }) };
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
