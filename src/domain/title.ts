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

// The text of the heading that opens the document, as the editor's header shows it; null when it opens with anything else.
// It names each document that list() returns, for the documents list card 3 is building; no screen shows that list yet.
export function documentTitle(markdown: string): string | null {
  // The cut never keeps half of a character outside the Basic Multilingual Plane.
  const heading = (/^ {0,3}#{1,6}(?:[ \t]([^\n]*))?(?:\n|$)/.exec(markdown)?.[1] ?? "").slice(0, maxHeading).replace(/[\uD800-\uDBFF]$/, "");
  return heading.replace(/(?:^|[ \t])#+[ \t]*$/, "")
    .replace(markup, (_, escaped?: string, _ticks?: string, code?: string, entity?: string) =>
      escaped ?? (code === undefined ? entities[entity ?? ""] ?? "" : codeText(code)))
    .trim() || null;
}
