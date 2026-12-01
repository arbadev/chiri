import { Effect, Layer } from "effect";
import { SuggestionGenerator, type GenerateRequest } from "../../../application/ports/suggestion-generator";
import { GeneratorMisconfigured, GeneratorRateLimited, GeneratorRefused, GeneratorUnavailable, InvalidGeneratorOutput } from "../../../domain/errors";

const failures = {
  GeneratorMisconfigured, GeneratorRateLimited, GeneratorRefused, GeneratorUnavailable, InvalidGeneratorOutput,
} as const;
const phrases: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bin order to\b/gi, "to"], [/\bdue to the fact that\b/gi, "because"],
  [/\bat (?:this point in time|the present time)\b/gi, "now"], [/\ba (?:large )?number of\b/gi, "several"],
  [/\b(?:make use of|utilize)\b/gi, "use"], [/\ba lot of\b/gi, "many"],
  [/\bare able to\b/gi, "can"], [/\bhas the ability to\b/gi, "can"], [/\bin the event that\b/gi, "if"],
];
const filler = /\b(?:(?:it is (?:important|worth) (?:to note|noting) that|in fact|basically|actually|really|very|rather|quite|just|in my opinion|as (?:you|we) (?:already )?know),? +)+([a-z]?)/gi;
const keepCase = (before: string, after: string) => /^[A-Z]/.test(before) ? after.charAt(0).toUpperCase() + after.slice(1) : after;

// Protect code spans (including longer delimiters), link destinations, escapes and inline HTML from prose rules.
const inlineMarkup = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|\\[^\r\n]|(?<=\])\((?:\\.|[^()\\\r\n]|\([^()\r\n]*\))*\)|<[^>\r\n]+>|https?:\/\/[^\s<>]+/g;
const noSuggestion = "Demo mode has no suggestion for this text; an API key enables real suggestions.";
const repeatedFocus = "That text appears more than once here. Select a few more words, or say which one in your instruction.";

// Remember the container order: a quote inside a list is not a list inside a quote.
function openingFence(body: string, quoteDepth: number, listIndent: number) {
  if (!body.includes("```") && !body.includes("~~~")) return;
  const containers = Array<string>(quoteDepth).fill(">");
  if (listIndent) containers.push(" ".repeat(listIndent));
  for (;;) {
    const prefix = /^ {0,3}(?:>[ \t]?|(?:[-+*]|\d{1,9}[.)])[ \t]+)/.exec(body)?.[0];
    if (!prefix) break;
    containers.push(prefix.includes(">") ? ">" : " ".repeat(prefix.length));
    body = body.slice(prefix.length);
  }
  const mark = /^ {0,3}(`{3,}|~{3,})/.exec(body)?.[1];
  if (mark) return { mark, containers };
}

function fenceContent(line: string, containers: readonly string[]) {
  for (const container of containers) {
    if (container === ">") {
      const quote = /^ {0,3}>[ \t]?/.exec(line)?.[0];
      if (!quote) return;
      line = line.slice(quote.length);
    } else if (line.startsWith(container) || !line.trim()) line = line.slice(container.length);
    else return;
  }
  return line;
}

const sentences = new Intl.Segmenter(undefined, { granularity: "sentence" });

function focusedSentences(original: string, focus: string, source: string) {
  const quote = focus.trim(), at = original.indexOf(quote);
  if (!quote || at < 0) return;
  // Hard breaks, list prefixes and quote markers can disguise another visible occurrence.
  const compact = (text: string) => text.replace(/[^\p{L}]/gu, "");
  const needle = compact(quote), prose = compact(original);
  if (!needle || prose.indexOf(needle) !== prose.lastIndexOf(needle)) return;
  const parts = sentences.segment(original);
  const first = parts.containing(at)!, last = parts.containing(at + quote.length - 1)!;
  const end = last.index + last.segment.trimEnd().length;
  // Markup or lowercase text can hide a sentence boundary from the segmenter. Stay inside the quote then.
  const uncertain = /\p{Sentence_Terminal}/u.test(original.slice(first.index, at)) ||
    /\p{Sentence_Terminal}[\s\S]*\S/u.test(original.slice(at + quote.length, end));
  const before = original.slice(0, uncertain ? at : first.index), after = original.slice(uncertain ? at + quote.length : end);
  // Formatting elsewhere can hide a second visible match (e.g. uti**liz**e vs utilize).
  if (/[\\*_~`[<&]/.test(before) || /[\\*_~`[<&]/.test(after)) return;
  // A refinement edits the latest draft, anchored by the unchanged surrounding sentences.
  if (source.length >= before.length + after.length && source.startsWith(before) && source.endsWith(after)) {
    return { from: before.length, to: source.length - after.length };
  }
}

function draft({ original, instruction, history, markdown, target, focus }: GenerateRequest) {
  const source = history.at(-1)?.replacement ?? original;
  const span = focus === undefined ? { from: 0, to: source.length } : focusedSentences(original, focus, source);
  if (!span) {
    const quote = focus?.trim();
    // Count visible prose, not link destinations, block prefixes, mark delimiters or entity spellings.
    const prose = original.replace(inlineMarkup, "\0").replace(/^[ \t]*(?:(?:#{1,6}|>|[-+*]|\d+[.)])[ \t]+)+/gm, "")
      .replace(/[*_~\[\]]/g, "")
      .replaceAll("&nbsp;", "\0").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
    return { replacement: original, rationale: quote && prose.indexOf(quote) !== prose.lastIndexOf(quote) ? repeatedFocus : noSuggestion };
  }
  const start = target.from + span.from, end = target.from + span.to;
  // Parse the surrounding Markdown too: a selection can start in the middle of a code span or fence.
  const context = markdown.slice(0, target.from) + source + markdown.slice(target.to);
  const shorten = /\b(?:short(?:er|en)?|concise|brief)\b/i.test(instruction);
  let tightened = false;
  let shortened = false;
  function paragraph(block: string, from: number, to: number) {
    const text = block.slice(from, to);
    if (!text || text.includes("\0")) return text;
    const protectedText: string[] = [];
    const restore = (s: string) => s.replace(/\0(\d+)\0/g, (_, index: string) => protectedText[Number(index)]!);
    const protect = (span: string) => `\0${protectedText.push(restore(span)) - 1}\0`;
    let masked = "";
    let cursor = from;
    for (const span of block.matchAll(inlineMarkup)) {
      const left = Math.max(from, span.index);
      const right = Math.min(to, span.index + span[0].length);
      if (left >= right) continue;
      masked += block.slice(cursor, left) + protect(block.slice(left, right));
      cursor = right;
    }
    masked += block.slice(cursor, to);
    let edited = masked.replace(filler, (match: string, next: string) => keepCase(match, next))
      .replace(/, (?:as (?:you|we) (?:already )?know|which goes without saying)(?=[.!?]|$)/gi, "");
    for (const [pattern, word] of phrases) edited = edited.replace(pattern, (match) => keepCase(match, word));
    tightened ||= edited !== masked;
    if (!shorten) return restore(edited);
    // A link is one inline item; punctuation in its label is not a safe place to cut Markdown.
    edited = edited.replace(/!?\[[^\]\r\n]*\](?:\0\d+\0|\[[^\]\r\n]*\])/g, protect);
    // shortcut: the demo can split at St. or join a lowercase-starting sentence to the previous one; use a real provider for linguistic judgment.
    const end = /[.!?](?=\s+\p{Lu})/u.exec(edited);
    if (end) {
      const cut = end.index + 1;
      const first = edited.slice(0, cut);
      const rest = edited.slice(cut);
      // Never truncate protected markup: its closing delimiter can be outside the selection.
      if (rest.includes("\0")) return restore(edited);
      const open: string[] = [];
      for (const mark of first.match(/\*+|_+|~~/g) ?? []) {
        if (open.at(-1) === mark) open.pop();
        else open.push(mark);
      }
      const closes = open.reverse().filter((mark) => rest.includes(mark)).join("");
      const lineEnd = text.match(/(?:\r\n|[\r\n])$/)?.[0] ?? "";
      const headingEnd = /^ *(?:> *)*#{1,6} /.test(text) ? rest.trimEnd().match(/ +#+$/)?.[0] ?? "" : "";
      edited = first + closes + headingEnd + lineEnd;
      shortened = true;
    }
    return restore(edited);
  }

  let result = source.slice(0, span.from);
  let offset = 0;
  function emit(piece: string, prose = false) {
    const from = Math.max(0, start - offset);
    const to = Math.min(piece.length, end - offset);
    if (from < to) result += prose ? paragraph(piece, from, to) : piece.slice(from, to);
    offset += piece.length;
  }

  let block = "";
  let quoteDepth = 0;
  const listIndents: number[] = [];
  let fence: ReturnType<typeof openingFence>;
  const flush = () => { emit(block, true); block = ""; };
  for (const line of context.match(/[^\r\n]*(?:\r\n|[\r\n]|$)/g) ?? []) {
    if (!line) continue;
    if (fence) {
      const literal = fenceContent(line, fence.containers);
      if (literal !== undefined) {
        const closer = /^ {0,3}(`{3,}|~{3,})$/.exec(literal.trimEnd())?.[1];
        if (closer?.startsWith(fence.mark)) fence = undefined;
        emit(line);
        continue;
      }
      fence = undefined; // Leaving the enclosing quote or list ends its fence.
    }
    const quote = /^(?: {0,3}>[ \t]?)+/.exec(line)?.[0] ?? "";
    const depth = (quote.match(/>/g) ?? []).length;
    const content = line.slice(quote.length);
    const indent = /^ */.exec(content)![0].length;
    if (depth !== quoteDepth) { flush(); listIndents.length = 0; }
    quoteDepth = depth;
    if (!content.trim()) { flush(); emit(line); continue; }
    while (listIndents.length && indent < listIndents[listIndents.length - 1]!) listIndents.pop();
    const parent = listIndents.at(-1) ?? 0;
    const nested = content.slice(parent);
    const divider = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,}|=+|-+)[ \t]*$/.test(nested.trimEnd());
    const marker = /^ {0,3}(?:[-+*]|\d{1,9}[.)])[ \t]+/.exec(nested)?.[0] ?? "";
    if (!divider && marker) listIndents.push(parent + marker.length);
    const body = nested.slice(marker.length);
    fence = openingFence(body, depth, parent + marker.length);
    const heading = /^ {0,3}#{1,6}(?:[ \t]+|$)/.test(body.trimEnd());
    if (fence || divider || /^(?: {4}|\t| {0,3}\[[^\]]+\]:)/.test(body)) {
      flush();
      emit(line);
    } else {
      if (heading || marker) flush();
      if (marker) emit(line.slice(0, line.length - body.length));
      block += marker ? body : line;
      if (heading) flush();
    }
  }
  flush();
  result += source.slice(span.to);
  if (result === source || result === original) return { replacement: original, rationale: noSuggestion };
  const actions = [tightened && "tightened the wording", shortened && "kept the first sentence of each paragraph"].filter(Boolean);
  return { replacement: result, rationale: `Demo mode: ${actions.join(" and ")}.` };
}

export const fakeSuggestionGenerator: typeof SuggestionGenerator.Service = {
  generate: (request) => {
    if (request.instruction === "noop") return Effect.succeed({ replacement: request.original, rationale: "Demo mode: the original is unchanged." });
    for (const [tag, Failure] of Object.entries(failures)) {
      if (request.instruction === `fail:${tag}`) return Effect.fail(new Failure());
    }
    return Effect.succeed(draft(request));
  },
};

export const FakeSuggestionGenerator = Layer.succeed(SuggestionGenerator, fakeSuggestionGenerator);
