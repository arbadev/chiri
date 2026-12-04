// The demo co-author: deterministic rules, so the app works with no key and the browser tests always see the same draft.
// Text no rule recognises gets no suggestion (the original back, with a reason saying so) rather than an invented edit.
// The closing phrases and most tone rules are written for the starter document.
// The instructions `noop` and `fail:<tag>` are a demo feature: type them in the prompt to see "no change" and each failure.
import { Effect, Layer, Result } from "effect";
import {
  SuggestionGenerator, unreportedUsage, type Draft, type GenerateRequest, type SuggestionGeneratorError,
} from "../../../application/ports/suggestion-generator";
import { commandPlace, readCommands, type CommandId } from "../../../domain/commands";
import { GeneratorMisconfigured, GeneratorRateLimited, GeneratorRefused, GeneratorUnavailable, InvalidGeneratorOutput } from "../../../domain/errors";

const failures = {
  GeneratorMisconfigured, GeneratorRateLimited, GeneratorRefused, GeneratorUnavailable, InvalidGeneratorOutput,
} as const;
const phrases: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bin order to\b/gi, "to"], [/\bdue to the fact that\b/gi, "because"],
  [/\bat (?:this point in time|the present time)\b/gi, "now"], [/\ba (?:large )?number of\b/gi, "several"],
  [/\b(?:make use of|utilize)\b/gi, "use"], [/\ba lot of\b/gi, "many"],
  [/\bsend comments in advance(?=[.!?]|$)/gi, "comment beforehand"],
  [/\bare able to\b/gi, "can"], [/\bhas the ability to\b/gi, "can"], [/\bin the event that\b/gi, "if"],
];
// shortcut: tone and sentence trims use listed English phrases, not judgments about arbitrary prose; use a real provider for those.
const formalPhrases: typeof phrases = [
  [/^quit stalling and(?= bring the signed form\b)/i, "please"],
  [/\bseed shelf by the kitchen door\b/gi, "seed shelf adjacent to the kitchen door"],
  [/\bneighbors have left beans and peas(?=(?: in small paper bags)?[.!?])/gi, "neighbors have contributed beans and peas"],
  [/\btake a handful(?= (?:in order to|to) start a row\b)/gi, "collect a handful"],
];
const closingPhrase = /(?:(?<=\bkitchen door) this spring|(?<=\bbeans and peas) in small paper bags|(?<=\ba row) of your own)(?=[.!?])/gi;
const filler = /\b(?:(?:it is (?:important|worth) (?:to note|noting) that|in fact|basically|actually|really|very|rather|quite|just|in my opinion|as (?:you|we) (?:already )?know),? +)+([a-z]?)/gi;
const keepCase = (before: string, after: string) => /^[A-Z]/.test(before) ? after.charAt(0).toUpperCase() + after.slice(1) : after;

// shortcut: labels are opaque; for unfamiliar links or reference definitions, skip the rest of the paragraph rather than guess the end.
const inlineMarkup = new RegExp([
  /(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)|`+|\\[^\r\n]/.source,
  /\[(?:(?:\\.|[^\[\]\\`<])*\](?::[\s\S]*)?|[\s\S]*)/.source,
  /(?<=\])\((?:[^()<>\\\s"']*(?:\s+"(?:\\.|[^"\\])*"|\s+'(?:\\.|[^'\\])*')?\s*\)|[\s\S]*)/.source,
  /<[^>\r\n]+>|https?:\/\/[^\s<>]+/.source,
].join("|"), "g");
const hide = (span: string) => "\0".repeat(span.length);
const noSuggestion = "Demo mode has no suggestion for this text; an API key enables real suggestions.";
// What the demo does for a command: one of its rules, or nothing, since only a real model can do it. The editor marks
// those commands while the app is in demo mode, so none of them is found out by waiting for its answer.
const demo: Record<CommandId, "tighten" | "shorten" | "formal" | null> = {
  improve: "tighten", shorten: "shorten", formal: "formal",
  fix: null, expand: null, friendly: null, confident: null, plain: null, bullets: null, translate: null,
  continue: null, summary: null, outline: null,
};
const needsModel = (id: CommandId) => `Demo mode has no rule for /${id}; an API key enables real suggestions.`;
// Naming the occurrence in the instruction does not help the demo's rules, so it asks only for a longer selection.
const repeatedFocus = "That text appears more than once here. Select a few more words.";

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
  const named = readCommands(instruction, commandPlace(target, history.length));
  // Its own placeholder on an empty line it can only shorten.
  const unscripted = named.commands.find(id => !demo[id] || (target.emptyLine && id !== "shorten"));
  if (unscripted) return { replacement: original, rationale: needsModel(unscripted) };
  if (target.emptyLine) {
    const previous = history.at(-1)?.replacement;
    const idea = previous?.match(/Demo: ([^\n]+)/)?.[1] ?? instruction;
    // Echo words, not active Markdown or HTML supplied in the idea.
    const words = (idea.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).slice(0, 18);
    const shorter = !!previous && /\bshort(?:er|en)\b/i.test(instruction);
    const format = shorter ? previous : instruction;
    const line = `Demo: ${Array.from(words.slice(0, shorter ? Math.ceil(words.length / 2) : words.length).join(" ")).slice(0, 120).join("")}`;
    const code = shorter ? format.startsWith("```") : /\b(?:code|fenced)\b/i.test(format);
    const list = shorter ? format.startsWith("- ") : /\b(?:list|bullets?)\b/i.test(format);
    const replacement = code ? `\`\`\`text\n${line}\n\`\`\`` : list ? `- ${line}` : line;
    if (!words.length || (previous && (!shorter && !list && !code && !/\bparagraph\b/i.test(instruction) || previous === replacement))) {
      return { replacement: original, rationale: "Demo mode can echo an idea, shorten it or set it as a list or code block." };
    }
    return { replacement, rationale: "Demo mode wrote a placeholder from your idea." };
  }
  const source = history.at(-1)?.replacement ?? original;
  const span = focus === undefined ? { from: 0, to: source.length } : focusedSentences(original, focus, source);
  if (!span) {
    // shortcut: a repeat inside formatted text gets the generic demo reason; a real provider gives its own.
    const plain = !/[\r\n\t\\`*_~#[\]<>&|@]|:\/\/|\bwww\./i.test(original)
      && !/^(?: {4}| *[-+=]| *\d+[.)](?: |$))/.test(original);
    const repeated = plain && focus?.trim() && original.indexOf(focus) !== original.lastIndexOf(focus);
    return { replacement: original, rationale: repeated ? repeatedFocus : noSuggestion };
  }
  const start = target.from + span.from, end = target.from + span.to;
  // Parse the surrounding Markdown too: a selection can start in the middle of a code span or fence.
  const context = markdown.slice(0, target.from) + source + markdown.slice(target.to);
  const intent = instruction.trim().replace(/^please[,\s]+/i, "").replace(/[.!]$/, "");
  const command = intent.split(/[,;]? (?:and leave|(?:but |and )?keep(?:ing)?|without (?:changing|losing)|including) /i)[0] ?? "";
  // Commands name their rules; typed words must match a recognised wording.
  const typed = !named.commands.length, rules = new Set(named.commands.map(id => demo[id]));
  const shorten = typed ? /^(?:make (?:it|this|your latest version) |give this a )?(?:short(?:er|en)?|concise|brief)(?: this| still| title| the selected sentence)?$/i.test(command) : rules.has("shorten");
  const formal = typed ? /^(?:fix tone|(?:make (?:it|this) )?more formal)$/i.test(command) : rules.has("formal");
  const tighten = typed ? /^(?:improve(?: the wording)?|tighten(?: (?:the|this|these) (?:introduction|section|wording|descriptions|packing note|selected sentence|prose)(?: further| in this note)?)?|cut (?:the )?filler(?: in this paragraph)?|(?:make|rewrite) (?:this|the whole (?:note|document)) (?:to be )?(?:less wordy|more direct))$/i.test(command) : rules.has("tighten");
  // Only a bare request may drop later sentences: words after it, such as "keep the dates", may ask to keep them.
  const bare = typed ? command === intent : !named.rest.trim();
  if (!shorten && !formal && !tighten) {
    return { replacement: original, rationale: noSuggestion };
  }
  const actions = new Set<string>();
  // shortcut: a list-looking line can split a title beside code. Protect spans found in either view, even if some ambiguous prose is skipped.
  const beforeSplit = context.replace(/[^\r\n]+(?:(?:\r\n?|\n)[^\r\n]+)+/g, chunk => chunk.replace(inlineMarkup, hide));
  // Where the piece being emitted starts in `context`.
  let offset = 0;
  function paragraph(block: string, from: number, to: number) {
    const text = block.slice(from, to);
    if (!text || text.includes("\0")) return text;
    const protectedText: string[] = [];
    const restore = (s: string) => s.replace(/\0(\d+)\0/g, (_, index: string) => protectedText[Number(index)]!);
    const at = offset + from;
    const masked = block.replace(inlineMarkup, hide).slice(from, to)
      .replace(/[^\0]+/g, (prose, i: number) => beforeSplit.slice(at + i, at + i + prose.length))
      .replace(/\0+/g, (literal, i: number) => `\0${protectedText.push(text.slice(i, i + literal.length)) - 1}\0`);
    // shortcut: the demo can split at St. or join a lowercase-starting sentence to the previous one; use a real provider for linguistic judgment.
    const stop = shorten && /[.!?](?=\s+\p{Lu})/u.exec(masked);
    let retained = masked;
    // Keep literal spans and figures in later sentences; tighten their wording instead of dropping them.
    if (stop && bare && !/[\0\p{N}]/u.test(masked.slice(stop.index + 1))) {
      const first = masked.slice(0, stop.index + 1), rest = masked.slice(stop.index + 1);
      const open: string[] = [];
      for (const mark of first.match(/\*+|_+|~~/g) ?? []) {
        if (open.at(-1) === mark) open.pop();
        else open.push(mark);
      }
      const closes = open.reverse().filter((mark) => rest.includes(mark)).join("");
      const lineEnd = text.match(/(?:\r\n|[\r\n])$/)?.[0] ?? "";
      const headingEnd = /^ *(?:> *)*#{1,6} /.test(text) ? rest.trimEnd().match(/ +#+$/)?.[0] ?? "" : "";
      retained = first + closes + headingEnd + lineEnd;
      actions.add(text === source ? "kept the first sentence of each paragraph" : "omitted later sentences");
    } else if (shorten && !stop) {
      retained = masked.replace(closingPhrase, "");
      if (retained !== masked) actions.add("trimmed a closing phrase");
    }
    let edited = formal ? retained : retained.replace(filler, (match: string, next: string) => keepCase(match, next))
      .replace(/, (?:as (?:you|we) (?:already )?know|which goes without saying)(?=[.!?]|$)/gi, "");
    for (const [pattern, word] of formal ? formalPhrases : phrases) edited = edited.replace(pattern, (match) => keepCase(match, word));
    if (edited !== retained) actions.add(formal ? "used more formal wording" : "tightened the wording");
    return restore(edited);
  }

  let result = source.slice(0, span.from);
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
  return { replacement: result, rationale: `Demo mode: ${[...actions].join(" and ")}.` };
}

function script(request: GenerateRequest): Result.Result<Draft, SuggestionGeneratorError> {
  if (request.instruction === "noop") return Result.succeed({ replacement: request.original, rationale: "Demo mode: the original is unchanged." });
  for (const [tag, Failure] of Object.entries(failures)) {
    if (request.instruction === `fail:${tag}`) return Result.fail(new Failure());
  }
  return Result.succeed(draft(request));
}

// The fake calls no model, so nothing is metered; its usage only says which generator answered.
const usage = { ...unreportedUsage, model: "deterministic-fake" };

export const fakeSuggestionGenerator: typeof SuggestionGenerator.Service = {
  models: Effect.succeed([usage.model]),
  generate: (request) => Effect.succeed({ draft: script(request), usage }),
};

export const FakeSuggestionGenerator = Layer.succeed(SuggestionGenerator, fakeSuggestionGenerator);
