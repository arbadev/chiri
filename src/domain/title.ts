// shortcut: reads the inline Markdown this editor writes in a heading and leaves other syntax as typed; a link address
// with parentheses nested twice spills into the title. Use a Markdown parser if titles must follow Markdown from elsewhere.
// Alternatives, in order: \x escape (keep x) · `code` span (keep its text) · &lt; &gt; &amp; &quot; (decode) ·
// <u>, </u>, <br> (drop) · ](address) closing link text (drop) · * _ ~ [ marks (drop).
const markup = /\\([!-/:-@[-`{-~])|(`+)([^`]|[^`].*?[^`])\2(?!`)|&(lt|gt|amp|quot);|<\/?(?:u|br)\s*\/?>|\]\((?:[^()]|\([^()]*\))*\)|[*_~[]/g;
const entities: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: "\"" };
// A code span drops one space from each end when both ends have one and something else is inside.
const codeText = (code: string) => code.replace(/^ (.*[^ ].*) $/, "$1");

// The text of the heading that opens the document, as the editor's header shows it; null when it opens with anything else.
export function documentTitle(markdown: string): string | null {
  const heading = /^ {0,3}#{1,6}(?:[ \t]([^\n]*))?(?:\n|$)/.exec(markdown)?.[1] ?? "";
  return heading.replace(/(?:^|[ \t])#+[ \t]*$/, "")
    .replace(markup, (_, escaped?: string, _ticks?: string, code?: string, entity?: string) => escaped ?? (code === undefined ? entities[entity ?? ""] ?? "" : codeText(code)))
    .trim() || null;
}
