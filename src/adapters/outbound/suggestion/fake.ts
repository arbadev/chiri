import { Effect, Layer } from "effect";
import { SuggestionGenerator, type GenerateRequest } from "../../../application/ports/suggestion-generator";
import { GeneratorMisconfigured, GeneratorRateLimited, GeneratorRefused, GeneratorUnavailable, InvalidGeneratorOutput } from "../../../domain/errors";

const failures = {
  GeneratorMisconfigured, GeneratorRateLimited, GeneratorRefused, GeneratorUnavailable, InvalidGeneratorOutput,
} as const;

// Edit a plain first line, not Markdown syntax. A caption before an opaque block leaves even fenced code intact.
const firstProse = /^((?:[ \t]*\r?\n)*(?: {0,3}> ?)*(?: {0,3}(?:#{1,6}|[-*+]|\d{1,9}[.)]) +)?)([\p{L}\p{N}][\p{L}\p{M}\p{N} ,;:'’“”".!?()–—-]*)(?=\r?\n|$)/u;
const phrases: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(?:it is (?:important|worth) (?:to note|noting) that|in fact|basically|actually)[ ,]+/gi, ""],
  [/\b(?:really|very|rather|quite|just) +/gi, ""],
  [/\bin order to\b/gi, "to"], [/\bdue to the fact that\b/gi, "because"],
  [/\bat (?:this point in time|the present time)\b/gi, "now"], [/\ba (?:large )?number of\b/gi, "several"],
  [/\b(?:make use of|utilize)\b/gi, "use"], [/\ba lot of\b/gi, "many"],
  [/\bimportant\b/gi, "key"], [/\bdiscuss\b/gi, "review"], [/\bquick\b/gi, "swift"],
  [/\bare able to\b/gi, "can"], [/\bhas the ability to\b/gi, "can"],
  [/\bthis is\b/gi, "here’s"], [/\bwe are\b/gi, "we’re"], [/\bwe will\b/gi, "we’ll"],
  [/\bI am\b/gi, "I’m"], [/\bcannot\b/gi, "can’t"], [/\bin the event that\b/gi, "if"],
  [/\b(?:in my opinion|as (?:you|we) (?:already )?know),? +/gi, ""],
  [/, (?:as (?:you|we) (?:already )?know|which goes without saying)(?=[.!?]|$)/gi, ""],
];
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

// A terse plural statement can use one representative subject: “Birds migrate.” → “A bird migrates.”
function singularExample(line: string) {
  return line.replace(/^([A-Za-z]+)s ([a-z]+)(?=[.!? ]|$)/, (whole: string, noun: string, verb: string) => {
    if (/s$|ie$|ve$|(?:sh|ch|x|z)e$/i.test(noun) || /^(?:are|have|do|can|could|may|might|must|should|would|will|never|often|sometimes)$|ed$|^.{2,}ly$/.test(verb)) return whole;
    const singular = /[^aeiou]y$/.test(verb) ? verb.slice(0, -1) + "ies" : verb + (/(?:s|sh|ch|x|z|o)$/.test(verb) ? "es" : "s");
    return `${/^[aeiou]/i.test(noun) ? "An" : "A"} ${noun.toLowerCase()} ${singular}`;
  });
}

function draft({ original, instruction, history }: GenerateRequest) {
  const short = /short|concise|brief/i.test(instruction);
  const formal = /formal|tone/i.test(instruction);
  const lead = short ? "In brief" : formal ? "Of note" : "Key point";
  const followUp = short ? "Summary" : formal ? "In summary" : "In brief";
  const previous = history.at(-1)?.replacement;
  const match = firstProse.exec(original);
  let body = original;
  let prefix = "";
  let suffix = "";
  let separator = ":\n\n";
  let label = previous === undefined ? lead : followUp;
  if (match?.[2]) {
    const line = match[2].trimEnd();
    prefix = match[1] ?? "";
    suffix = original.slice(prefix.length + line.length);
    separator = ": ";
    body = line;
    for (const [pattern, word] of phrases) body = body.replace(pattern, word);
    body = capitalize(body.trim()) || line;
    const words = new Set(line.toLowerCase().match(/[\p{L}\p{N}]+/gu));
    const addedWord = body.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.some((word) => !words.has(word));
    if (addedWord && !short && !formal && previous === undefined) label = "";
    if (label) {
      const firstSentence = body.split(/(?<=[.!?]) +(?=[A-Z])/, 1)[0] || body;
      // Headline style: prefer trimming an article or turning a first-person plan into an action.
      const gist = firstSentence.replace(/^(?:The|A|An) +/i, "").replace(/^We (?=[a-z]+\b)(?!can|could|may|might|must|should|would|have|had|do|did)/, "");
      body = gist || body;
      if (body === line) {
        body = singularExample(body);
        if (body !== line && !short && !formal && previous === undefined) label = "";
      }
    }
  }
  const compose = (heading: string) => prefix + (heading ? heading + separator : "") + body + suffix;
  let replacement = compose(label);
  if (replacement === previous || replacement === original) replacement = compose(label === lead ? followUp : lead);
  const direction = instruction.replace(/\s+/g, " ").trim().slice(0, 80);
  return { replacement, rationale: `Demo mode: ${history.length ? "revised the previous draft" : "edited the selection"} for “${direction}”.` };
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
