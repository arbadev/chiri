import { Effect } from "effect";
import { expect, test } from "vitest";
import { fakeSuggestionGenerator } from "../../src/adapters/outbound/suggestion/fake";
import type { GenerateRequest, SuggestionGeneratorError } from "../../src/application/ports/suggestion-generator";
import { draftOf, suggestionGeneratorContract } from "../contract/suggestion-generator";
import { original, request } from "../fixtures/eng-2";

const noFetch: typeof fetch = () => { throw Error("the fake must not fetch"); };
const script = (tag: SuggestionGeneratorError["_tag"]) => ({ fetch: noFetch, instruction: `fail:${tag}` });
suggestionGeneratorContract("fake (scripted, no HTTP)", () => fakeSuggestionGenerator, {
  success: { fetch: noFetch, expected: { replacement: "Deadlines are important.", rationale: "Demo mode: tightened the wording." } }, unmetered: { fetch: noFetch },
  undecodable: script("InvalidGeneratorOutput"), refusal: script("GeneratorRefused"),
  unauthorized401: script("GeneratorMisconfigured"), forbidden403: script("GeneratorMisconfigured"),
  rateLimited429: script("GeneratorRateLimited"), provider5xx: script("GeneratorUnavailable"),
  networkError: script("GeneratorUnavailable"), timeout: script("GeneratorUnavailable"),
});

function draft(text: string, instruction = "Improve", history: GenerateRequest["history"] = []) {
  return Effect.runSync(draftOf(fakeSuggestionGenerator.generate({ original: text, markdown: text, target: { from: 0, to: text.length }, instruction, history })));
}

test("known wordy prose gains and loses words, deterministically", () => {
  const text = "Basically, a number of teams are able to make use of the plan, as you already know.";
  const first = draft(text);
  expect(first).toEqual(draft(text));
  expect(first.replacement).toBe("Several teams can use the plan.");
  const words = (s: string): string[] => s.toLowerCase().match(/[a-z]+/g) ?? [];
  expect(words(text).some((word) => !words(first.replacement).includes(word))).toBe(true);
  expect(words(first.replacement).some((word) => !words(text).includes(word))).toBe(true);
  expect(first.rationale).toBe("Demo mode: tightened the wording.");
  expect(draft(original, "noop").replacement).toBe(original);
});

test.each(["Cats chase mice.", "Birds migrate.", "Pilots fly planes.", "This works.", "We discuss a quick and important decision."])(
  "leaves unlisted prose unchanged: %s", (text) => {
    const result = draft(text);
    expect(result.replacement).toBe(text);
    expect(result.rationale).toContain("no suggestion for this text");
    expect(result.rationale).toContain("API key");
  },
);

test("shorten instructions keep the first sentence of each plain paragraph", () => {
  const text = "Cats chase\nmice. Dogs play.\n\nRain falls!\nPlants grow.\n\nReady? Start here.";
  for (const instruction of ["short", "shorter", "shorten", "concise", "brief"]) {
    expect(draft(text, instruction).replacement).toBe("Cats chase\nmice.\n\nRain falls!\n\nReady?");
  }
  expect(draft(text, "Improve").replacement).toBe(text);
});

test("refinement edits the previous draft, and an exhausted refine returns the document original", () => {
  const text = "We utilize maps. Rain falls nightly.";
  const first = draft(text);
  const refined = draft(text, "shorter", [{ instruction: "Improve", replacement: first.replacement }]);
  expect(first.replacement).toBe("We use maps. Rain falls nightly.");
  expect(refined).toEqual({ replacement: "We use maps.", rationale: "Demo mode: kept the first sentence of each paragraph." });
  expect(draft(text, "shorter", [{ instruction: "shorter", replacement: refined.replacement }]).replacement).toBe(text);
});

test("a refine operates on the latest replacement even if its wording is absent from the document", () => {
  const history = [{ instruction: "Improve", replacement: "An early draft." }, { instruction: "Revise", replacement: "Use rail. The road is closed." }];
  expect(draft("Choose a route.", "make it brief", history).replacement).toBe("Use rail.");
});

test("keeps Markdown hard breaks and line endings on a rewritten line", () => {
  const hardBreak = "  \r\nnext line";
  expect(draft(original + hardBreak).replacement).toBe("Deadlines are important." + hardBreak);
});

test.each(["# ", "### ", "- ", "+ ", "1. ", "  1) ", "> ", "> - "])("preserves the %j Markdown marker", (marker) => {
  const rest = "\n\nNext line is untouched.\n";
  expect(draft(`${marker}${original}${rest}`).replacement).toBe(`${marker}Deadlines are important.${rest}`);
});

test.each(["```js\nvery important\n```", "~~~md\n## A heading\n~~~", "> ```js\n> important\n> ```", "    code goes here", "[important](https://example.com)"])(
  "leaves opaque Markdown intact", (markdown) => {
    expect(draft(markdown).replacement).toBe(markdown);
  },
);

test("edits every prose line without touching inline code, fenced code, link destinations or surrounding text", () => {
  const text = "# Basically, plan ahead\r\n\r\nWe utilize `very fast. Slow!` maps.\r\n- Make use of ``the `very` fast`` path.\r\n\r\n```ts\r\nconst really = 'utilize';\r\n```\r\n\r\n> We utilize [this](utilize) now.\r\n";
  const expected = "# Plan ahead\r\n\r\nWe use `very fast. Slow!` maps.\r\n- Use ``the `very` fast`` path.\r\n\r\n```ts\r\nconst really = 'utilize';\r\n```\r\n\r\n> We use [this](utilize) now.\r\n";
  expect(draft(text).replacement).toBe(expected);
  const { replacement } = Effect.runSync(draftOf(fakeSuggestionGenerator.generate({ ...request, original })));
  expect(replacement).not.toContain("Next steps");
});

test.each(["> ~~~", "- ~~~"])("a literal %s inside a fence cannot close it", (literal) => {
  const code = `~~~md\n${literal}\nWe utilize maps.\n~~~\n`;
  expect(draft(code).replacement).toBe(code);
  expect(draft(code + "We utilize maps.").replacement).toBe(code + "We use maps.");
});

test("a quote marker inside a list fence belongs to the code, not its container", () => {
  const code = "- ~~~md\n  > sample\n  We utilize maps.\n  ~~~";
  expect(draft(code).replacement).toBe(code);
  expect(draft(code + "\nWe utilize maps.").replacement).toBe(code + "\nWe use maps.");
});

test("preserves a blockquote fence inside a list and resumes after its closer", () => {
  const code = "- > ~~~js\n  > utilize();\n  > ~~~\n";
  expect(draft(code + "We utilize maps.").replacement).toBe(code + "We use maps.");
});

test("shortening cannot delete half an inline code span at the selection boundary", () => {
  const markdown = "We utilize maps. Drop `utilize maps` now.";
  const to = markdown.indexOf(" maps`");
  const { replacement } = Effect.runSync(draftOf(fakeSuggestionGenerator.generate({ markdown, target: { from: 0, to }, original: markdown.slice(0, to), history: [], instruction: "shorter" })));
  expect(replacement + markdown.slice(to)).toBe("We use maps. Drop `utilize maps` now.");
});

test.each(["***", "_ _ _", "- - -"])("shortens the paragraphs on both sides of a thematic break: %s", (divider) => {
  expect(draft(`One. More.\n${divider}\nTwo. More.`, "shorter").replacement).toBe(`One.\n${divider}\nTwo.`);
});

test("tightens nested list items but not a list item's indented code", () => {
  const code = "\n\n          We utilize maps.";
  expect(draft("- Plan\n    - We utilize maps." + code).replacement).toBe("- Plan\n    - We use maps." + code);
});

test.each(["~~~md\nWe utilize maps.\n~~~", "We call `utilize` obsolete."])("context protects code even if only its contents are selected", (markdown) => {
  const from = markdown.indexOf("utilize");
  const result = Effect.runSync(draftOf(fakeSuggestionGenerator.generate({ markdown, target: { from, to: from + 7 }, original: "utilize", history: [], instruction: "Improve" })));
  expect(result.replacement).toBe("utilize");
});

test("keeps inline formatting, heading closers and link destinations when shortening", () => {
  const text = "## **First point. Second point.** ##\n\nSee [section v1. final](https://example.com/now). Read on.";
  expect(draft(text, "shorter").replacement).toBe("## **First point.** ##\n\nSee [section v1. final](https://example.com/now).");
});

test.each([
  ["Shorten", "Take a handful to start a row.", "trimmed a closing phrase"],
  ["more formal", "Collect a handful to start a row of your own.", "used more formal wording"],
])("%s touches prose, not the same words inside a link, code span or fence", (instruction, expected, action) => {
  const words = "Take a handful to start a row of your own.";
  const titleThenCode = '[guide](/seed "Agenda:\n2. Type `") then `' + words + '`';
  const opaque = [titleThenCode, `\`${words}\``, `[${words}](seed "${words}")`, `[${words}][seed]`, `~~~md\n${words}\n~~~`,
    `[agenda](/workshop "1) ${words} Share the seeds.")`, `[agenda](<path) ${words} Share the seeds.>)`,
    "Use \\``" + words + "` now.", `[guide](/seed "Agenda:\n2. ${words}")`, `[seed]: /guide "Agenda:\n2. ${words}"`];
  const literal = opaque.join("\n\n");
  expect(draft(`${literal}\n\n${words}`, instruction)).toEqual({ replacement: `${literal}\n\n${expected}`, rationale: `Demo mode: ${action}.` });
  expect(draft(`${titleThenCode} ${words}`, instruction).replacement).toBe(`${titleThenCode} ${expected}`);
  for (const markdown of opaque) {
    const from = markdown.indexOf(words);
    const result = Effect.runSync(draftOf(fakeSuggestionGenerator.generate({ markdown, target: { from, to: from + words.length },
      original: words, instruction, history: [] })));
    expect(result.replacement).toBe(words);
    expect(result.rationale).toContain("no suggestion for this text");
  }
});

test("a closed link title does not hide editable prose later on the same line", () => {
  const link = '[seeds](/guide "Part 1) sowing")';
  expect(draft(`See ${link} and take a handful to start a row.`, "Fix tone").replacement)
    .toBe(`See ${link} and collect a handful to start a row.`);
});

test.each(["This may take a handful of minutes.", "She will stand by the kitchen door.", "They have left beans and peas behind."])(
  "Fix tone leaves ambiguous uses outside its seed-shelf phrases alone: %s", (text) => {
    expect(draft(text, "Fix tone").replacement).toBe(text);
  },
);

test("Shorten does not claim to have tightened words that were discarded", () => {
  expect(draft("We wait. We utilize maps.", "Shorten")).toEqual({ replacement: "We wait.", rationale: "Demo mode: kept the first sentence of each paragraph." });
});

test("shortens list items independently without treating an ordered marker or inline code as a sentence", () => {
  const text = "1. We use `v1. start`. Keep reading.\n2. Take notes. File them.";
  expect(draft(text, "shorter").replacement).toBe("1. We use `v1. start`.\n2. Take notes.");
});
