// shortcut: reads the inline Markdown this editor writes in a heading (escapes, code, &lt; &gt; &amp; &quot;, marks, links,
// <u>, <br>) and leaves other syntax as typed; use a Markdown parser if titles must follow Markdown from elsewhere.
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
