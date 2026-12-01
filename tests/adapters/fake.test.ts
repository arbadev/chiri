import { Effect } from "effect";
import { expect, test } from "vitest";
import { fakeSuggestionGenerator } from "../../src/adapters/outbound/suggestion/fake";
import type { GenerateRequest, SuggestionGeneratorError } from "../../src/application/ports/suggestion-generator";
import { suggestionGeneratorContract } from "../contract/suggestion-generator";
import { original, request } from "../fixtures/eng-2";

const noFetch: typeof fetch = () => { throw Error("the fake must not fetch"); };
const script = (tag: SuggestionGeneratorError["_tag"]) => ({ fetch: noFetch, instruction: `fail:${tag}` });
suggestionGeneratorContract("fake (scripted, no HTTP)", () => fakeSuggestionGenerator, {
  success: { fetch: noFetch, expected: { replacement: "Deadlines are key.", rationale: "Demo mode: edited the selection for “Improve”." } },
  undecodable: script("InvalidGeneratorOutput"), refusal: script("GeneratorRefused"),
  unauthorized401: script("GeneratorMisconfigured"), forbidden403: script("GeneratorMisconfigured"),
  rateLimited429: script("GeneratorRateLimited"), provider5xx: script("GeneratorUnavailable"),
  networkError: script("GeneratorUnavailable"), timeout: script("GeneratorUnavailable"),
});

function draft(text: string, instruction = "Improve", history: GenerateRequest["history"] = []) {
  return Effect.runSync(fakeSuggestionGenerator.generate({ original: text, markdown: text, target: { from: 0, to: text.length }, instruction, history }));
}

test("ordinary prose loses filler, gains a substantive word, and is deterministic", () => {
  const text = "We discuss deadlines, as you already know.";
  const first = draft(text);
  expect(first).toEqual(draft(text));
  expect(first.replacement).toBe("We review deadlines.");
  expect(first.rationale).toContain("Demo mode");
  expect(draft(original, "noop").replacement).toBe(original);
});

test.each([["Birds migrate.", "A bird migrates."], ["Pilots fly planes.", "A pilot flies planes."], ["This works.", "It works."]])(
  "rewrites unpadded prose rather than just prefixing %j", (original, expected) => {
    expect(draft(original).replacement).toBe(expected);
  },
);

test("keeps Markdown hard breaks on a rewritten line", () => {
  const hardBreak = "  \r\nnext line";
  expect(draft(original + hardBreak).replacement).toBe("Deadlines are key." + hardBreak);
});

test("instruction and previous draft visibly affect the proposal, including a repeated refinement", () => {
  const first = draft(original);
  const formal = draft(original, "Fix tone");
  expect(formal.replacement).not.toBe(first.replacement);
  const previous = { instruction: "Fix tone", replacement: formal.replacement };
  const refined = draft(original, "Fix tone", [previous]);
  expect(refined.replacement).not.toBe(formal.replacement);
  expect(refined.rationale).toContain("previous draft");
  expect(refined.rationale).toContain("Fix tone");
  expect(draft(original, "Fix tone", [previous])).toEqual(refined);
});

test.each(["# ", "### ", "- ", "+ ", "1. ", "  1) ", "> ", "> - "])("preserves the %j Markdown marker", (marker) => {
  const rest = "\n\nNext line is untouched.\n";
  expect(draft(`${marker}${original}${rest}`).replacement).toBe(`${marker}Deadlines are key.${rest}`);
});

test.each(["```js\nvery important\n```", "~~~md\n## A heading\n~~~", "> ```js\n> important\n> ```", "    code goes here", "[important](https://example.com)"])(
  "leaves opaque Markdown intact and still proposes a change", (markdown) => {
    const replacement = draft(markdown).replacement;
    expect(replacement).not.toBe(markdown);
    expect(replacement.endsWith(markdown)).toBe(true);
  },
);

test("does not touch the rest of a mixed target or feed the surrounding document into the proposal", () => {
  const rest = "\r\n\r\n```js\r\nconst important = true;\r\n```\r\n";
  expect(draft(original + rest).replacement).toBe("Deadlines are key." + rest);
  const { replacement } = Effect.runSync(fakeSuggestionGenerator.generate({ ...request, original }));
  expect(replacement).not.toContain("Next steps");
});
