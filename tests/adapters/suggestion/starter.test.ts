import { readFileSync } from "node:fs";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { fakeSuggestionGenerator } from "../../../src/adapters/outbound/suggestion/fake";

test("Improve visibly edits the advertised seed-shelf paragraph in the shipped demo", () => {
  const markdown = readFileSync(new URL("../../../src/content/starter.md", import.meta.url), "utf8");
  const original = markdown.split(/\r?\n\r?\n/).find(block => block.includes("by the kitchen door"))!;
  const from = markdown.indexOf(original);
  const request = { markdown, original, target: { from, to: from + original.length }, history: [], instruction: "Improve" };
  const run = () => Effect.runSync(fakeSuggestionGenerator.generate(request));
  const draft = run();
  expect(run()).toEqual(draft);
  expect(draft.replacement).toContain("by the kitchen door");
  expect(draft.replacement.length).toBeLessThan(original.length);
  expect(draft.rationale).toContain("Demo mode");
});
