// shortcut: reads the inline Markdown this editor writes in a heading, where literal * _ ~ [ ` are escaped. Markdown the
// editor has not saved yet can read differently (a bare * or [ is dropped, a setext heading is no title), and so can a
// link address with parentheses nested twice. Use a Markdown parser if titles must follow Markdown from elsewhere.
// Alternatives, in order: \x escape (keep x) · `code` span (keep its text) · &lt; &gt; &amp; &quot; (decode) ·
// <u>, </u>, <br> (drop) · ](address) closing link text (drop) · * _ ~ [ marks (drop).
const markup = /\\([!-/:-@[-`{-~])|(`+)([^`]|[^`].*?[^`])\2(?!`)|&(lt|gt|amp|quot);|<\/?(?:u|br)\s*\/?>|\]\((?:[^()]|\([^()]*\))*\)|[*_~[]/g;
const entities: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: "\"" };
// A code span drops one space from each end when both ends have one and something else is inside.
const codeText = (code: string) => code.replace(/^ (.*[^ ].*) $/, "$1");
// Unclosed backticks make the code-span search quadratic in the line's length; a title needs far less than this.
const maxHeading = 1000;
const titleLine = /^ {0,3}#{1,6}(?:[ \t]([^\n]*))?(?:\n|$)/;
// The cut never keeps half of a character outside the Basic Multilingual Plane.
const whole = (text: string) => text.replace(/[\uD800-\uDBFF]$/, "");
const plain = (text: string) => text.replace(markup, (_, escaped?: string, _ticks?: string, code?: string, entity?: string) =>
  escaped ?? (code === undefined ? entities[entity ?? ""] ?? "" : codeText(code)));

// The text of the heading that opens the document, as the editor's header shows it; null when it opens with anything else.
// It names each document that list() returns, and the documents slip shows it.
export function documentTitle(markdown: string): string | null {
  const heading = whole((titleLine.exec(markdown)?.[1] ?? "").slice(0, maxHeading));
  return plain(heading.replace(/(?:^|[ \t])#+[ \t]*$/, "")).trim() || null;
}

const openingLength = 120;
// Quote, list and heading markers at a line's start; a fence or a rule holds no words.
const blockMarks = /^(?:[ \t]*(?:>|[-+*](?=[ \t])|\d{1,9}[.)](?=[ \t])|#{1,6}(?=[ \t]|$)))*[ \t]*/;
const noWords = /^ {0,3}(?:(?:`{3,}|~{3,}).*|(?:[-*_=][ \t]*){3,})$/;

// The first words after the title, read as the title is: the words of the first block that has any, its lines and list
// items kept apart, cut at a word near 120 characters. A document of marks alone keeps its first line as written, so ""
// means that nothing follows the title: with no title either, the document is empty.
export function documentOpening(markdown: string): string {
  const lines = whole(markdown.replace(titleLine, "").slice(0, maxHeading)).split("\n"), words: string[] = [];
  for (const line of lines) {
    const text = noWords.test(line) ? "" : plain(line.replace(blockMarks, "")).replace(/\s+/g, " ").trim();
    if (text) words.push(text);
    else if (words.length && !line.trim()) break;
  }
  const opening = words.reduce((all, text) => !all ? text : all + (/[.!?:;,]$/.test(all) ? " " : "; ") + text, "")
    || lines.find(line => line.trim())?.trim() || "";
  if (opening.length <= openingLength) return opening;
  const space = opening.lastIndexOf(" ", openingLength);
  return whole(opening.slice(0, space > openingLength / 2 ? space : openingLength));
}
