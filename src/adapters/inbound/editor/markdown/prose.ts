import { encodeHtmlEntities, type MarkdownToken } from "@tiptap/core";
import { detectMarkerType, ORDERED_LIST_MARKER_PATTERN } from "@tiptap/extension-list";

// These tags have nodes or marks in the editor's StarterKit schema.
const modeledTag = /^<\/?(?:a|b|blockquote|br|code|del|em|h[1-6]|hr|i|li|ol|p|pre|s|span|strike|strong|u|ul)(?=[\s/>])/i;
export const unmodeledHtml = (raw: string) => !modeledTag.test(raw.trimStart());

// Work with lexed tokens: br and code already have their own types; neither is a soft wrap.
export function proseToken(token: MarkdownToken): MarkdownToken {
  if (token.type === "checkbox") return { type: "text", text: token.raw! };
  if (token.type === "html" && !token.block && unmodeledHtml(token.raw!)) {
    // A surrounding modeled tag may collect its children's raw HTML for DOM parsing.
    const text = token.raw!.replace(/[ \t]*\n[ \t]*/g, " ");
    return { type: "escape", text, raw: encodeHtmlEntities(text) };
  }
  if (token.tokens) return { ...token, tokens: token.tokens.map(proseToken) };
  if (token.type === "text" && token.text?.includes("\n")) return { ...token, text: token.text.replace(/[ \t]*\n[ \t]*/g, " ") };
  return token;
}

export function listItemToken(token: MarkdownToken): MarkdownToken {
  const [marker, ...blocks] = token.tokens ?? [];
  if (marker?.type !== "checkbox") return proseToken(token);
  // Tight items carry a block-level checkbox before the text; loose items carry it inline.
  const inline = [marker];
  if (blocks[0]?.type === "text") {
    const text = blocks.shift()!;
    inline.push(...(text.tokens ?? [text]));
  }
  return proseToken({ ...token, tokens: [{ type: "paragraph", tokens: inline }, ...blocks] });
}

const orderedPrefix = new RegExp(`^( {0,3})(${ORDERED_LIST_MARKER_PATTERN})([.)])(?=[ \\t]|$)`, "gm");

export function escapeBlockStarts(markdown: string, afterList: boolean): string {
  // Inline *, [, `, ~ and > are already protected by the text renderer.
  return markdown
    .replace(/^[ \t]+/gm, (indent, offset) => {
      if (indent.length < 4 && !indent.includes("\t") && !(offset === 0 && afterList && markdown[indent.length] !== "\n")) return indent;
      return (indent[0] === " " ? "&#32;" : "&#9;") + indent.slice(1);
    })
    .replace(orderedPrefix, (full, indent, marker, delimiter) => /^\d+$/.test(marker) || detectMarkerType(marker) ? `${indent}${marker}\\${delimiter}` : full)
    .replace(/^( {0,3})(?=#{1,6}(?:[ \t]|$)|[-+](?:[ \t]|$)|(?:-[ \t]*){3,}$|[=-]+[ \t]*$)/gm, "$1\\");
}
