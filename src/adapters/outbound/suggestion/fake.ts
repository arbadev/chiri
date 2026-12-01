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

function draft({ original, instruction, history }: GenerateRequest) {
  const source = history.at(-1)?.replacement ?? original;
  const shorten = /\b(?:short(?:er|en)?|concise|brief)\b/i.test(instruction);
  let tightened = false;
  let shortened = false;
  function paragraph(text: string) {
    if (!text || text.includes("\0")) return text;
    const protectedText: string[] = [];
    const restore = (s: string) => s.replace(/\0(\d+)\0/g, (_, index: string) => protectedText[Number(index)]!);
    const protect = (span: string) => `\0${protectedText.push(restore(span)) - 1}\0`;
    const masked = text.replace(inlineMarkup, protect);
    let edited = masked.replace(filler, (match: string, next: string) => keepCase(match, next))
      .replace(/, (?:as (?:you|we) (?:already )?know|which goes without saying)(?=[.!?]|$)/gi, "");
    for (const [pattern, word] of phrases) edited = edited.replace(pattern, (match) => keepCase(match, word));
    tightened ||= edited !== masked;
    if (!shorten) return restore(edited);
    // A link is one inline item; punctuation in its label is not a safe place to cut Markdown.
    edited = edited.replace(/!?\[[^\]\r\n]*\](?:\0\d+\0|\[[^\]\r\n]*\])/g, protect);
    const end = /[.!?][”"’')*_~]*(?=\s+\S)/.exec(edited);
    if (end) {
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
    }
    return restore(edited);
  }

  let result = "";
  let block = "";
  let quoteDepth = 0;
  let fence = "";
  const flush = () => { result += paragraph(block); block = ""; };
  for (const line of source.match(/[^\r\n]*(?:\r\n|[\r\n]|$)/g) ?? []) {
    if (!line) continue;
    const quote = /^(?: {0,3}>[ \t]?)+/.exec(line)?.[0] ?? "";
    const depth = quote.split(">").length - 1;
    const content = line.slice(quote.length);
    const marker = /^ {0,3}(?:[-+*]|\d{1,9}[.)])[ \t]+/.exec(content)?.[0] ?? "";
    const body = content.slice(marker.length);
    const delimiter = /^ {0,3}(`{3,}|~{3,})(.*)/.exec(body);
    const heading = /^ {0,3}#{1,6}(?:[ \t]+|$)/.test(body);
    if (fence || delimiter || !body.trim() || /^(?: {4}|\t| {0,3}\[[^\]]+\]:| {0,3}(?:=+|-+)[ \t]*$)/m.test(body)) {
      flush();
      result += line;
      if (!fence) fence = delimiter?.[1] ?? "";
      else if (delimiter?.[1]?.startsWith(fence) && !delimiter[2]?.trim()) fence = "";
    } else {
      if (heading || marker || depth !== quoteDepth) flush();
      if (marker) result += quote + marker;
      block += marker ? body : line;
      if (heading) flush();
    }
    quoteDepth = depth;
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
