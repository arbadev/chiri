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

function draft({ original, instruction, history, markdown, target }: GenerateRequest) {
  const source = history.at(-1)?.replacement ?? original;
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
    for (const end of edited.matchAll(/[.!?][”"’')*_~]*(?=\s+\S)/g)) {
      if (end[0] === "." && /\b(?:Dr|Mr|Mrs|Ms|Prof|e\.g|i\.e)$/i.test(edited.slice(Math.max(0, end.index - 8), end.index))) continue;
      const cut = end.index + end[0].length;
      const first = edited.slice(0, cut);
      const rest = edited.slice(cut);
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
      break;
    }
    return restore(edited);
  }

  let result = "";
  let offset = 0;
  function emit(piece: string, prose = false) {
    const from = Math.max(0, target.from - offset);
    const to = Math.min(piece.length, target.from + source.length - offset);
    if (from < to) result += prose ? paragraph(piece, from, to) : piece.slice(from, to);
    offset += piece.length;
  }

  let block = "";
  let quoteDepth = 0;
  const listIndents: number[] = [];
  let fence: { mark: string; depth: number; padding: string } | undefined;
  const flush = () => { emit(block, true); block = ""; };
  for (const line of context.match(/[^\r\n]*(?:\r\n|[\r\n]|$)/g) ?? []) {
    if (!line) continue;
    const quote = /^(?: {0,3}>[ \t]?)+/.exec(line)?.[0] ?? "";
    const marks = quote.match(/ {0,3}>[ \t]?/g) ?? [];
    const depth = marks.length;
    if (fence) {
      // Strip only the opener's quote depth; additional markers are literal code.
      const literal = line.slice(marks.slice(0, fence.depth).join("").length);
      if (depth >= fence.depth && (!literal.trim() || literal.startsWith(fence.padding))) {
        const closer = /^ {0,3}(`{3,}|~{3,})$/.exec(literal.slice(fence.padding.length).trimEnd())?.[1];
        if (closer?.startsWith(fence.mark)) fence = undefined;
        emit(line);
        continue;
      }
      fence = undefined; // Leaving the enclosing quote or list ends its fence.
    }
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
    const delimiter = /^ {0,3}(`{3,}|~{3,})/.exec(body)?.[1];
    const heading = /^ {0,3}#{1,6}(?:[ \t]+|$)/.test(body.trimEnd());
    if (delimiter || divider || /^(?: {4}|\t| {0,3}\[[^\]]+\]:)/.test(body)) {
      flush();
      emit(line);
      if (delimiter) fence = { mark: delimiter, depth, padding: " ".repeat(parent + marker.length) };
    } else {
      if (heading || marker) flush();
      if (marker) emit(line.slice(0, line.length - body.length));
      block += marker ? body : line;
      if (heading) flush();
    }
  }
  flush();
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
