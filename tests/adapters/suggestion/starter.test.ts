import { readFileSync } from "node:fs";
import { Effect } from "effect";
import { expect, test } from "vitest";
import { fakeSuggestionGenerator } from "../../../src/adapters/outbound/suggestion/fake";
import { draftOf } from "../../contract/suggestion-generator";

const markdown = readFileSync(new URL("../../../src/content/starter.md", import.meta.url), "utf8");
const original = markdown.split(/\r?\n\r?\n/).find(block => block.includes("by the kitchen door"))!;
const from = markdown.indexOf(original);
function ask(instruction: string, focus?: string, history: { instruction: string; replacement: string }[] = []) {
  return Effect.runSync(draftOf(fakeSuggestionGenerator.generate({ markdown, original, target: { from, to: from + original.length },
    instruction, history, ...(focus === undefined ? {} : { focus }) })));
}

test("Improve visibly edits the advertised seed-shelf paragraph in the shipped demo", () => {
  const run = () => ask("Improve");
  const draft = run();
  expect(run()).toEqual(draft);
  expect(draft.replacement).toContain("by the kitchen door");
  expect(draft.replacement.length).toBeLessThan(original.length);
  expect(draft.rationale).toContain("Demo mode");
});

test.each([
  ["seed shelf by", "We are able to make use of", "We can use", " this spring", "by the kitchen door", "adjacent to the kitchen door"],
  ["A number of", "A number of", "Several", " in small paper bags", "neighbors have left", "neighbors have contributed"],
  ["handful in", "in order to", "to", " of your own", "Take a handful", "Collect a handful"],
])("each action and refinement stays in the sentence containing %j", (focus, wordy, clear, ending, casual, formal) => {
  const improved = original.replace(wordy, clear);
  const shortened = improved.replace(ending, "");
  const history = [{ instruction: "Improve", replacement: improved }];
  expect(ask("Improve", focus).replacement).toBe(improved);
  expect(ask("Shorten", focus).replacement).toBe(shortened);
  expect(ask("Fix tone", focus).replacement).toBe(original.replace(casual, formal));
  expect(ask("more formal", focus, history).replacement).toBe(improved.replace(casual, formal));
  expect(ask("shorter", focus, history)).toEqual({ replacement: shortened, rationale: "Demo mode: trimmed a closing phrase." });
  expect(ask("more formal", focus, [...history, { instruction: "shorter", replacement: shortened }])).toEqual({
    replacement: shortened.replace(casual, formal), rationale: "Demo mode: used more formal wording.",
  });
});

test.each(["Translate the paragraph into French.", "Translate this short paragraph.", "Do not shorten it.", "What would more formal mean?", "Improve spelling only. Keep the wording if there are no errors.", "Tighten spelling only.", "Fix tone and translate to French."])(
  "the demo does not substitute a style edit for %j", instruction => {
    expect(ask(instruction)).toMatchObject({ replacement: original, rationale: expect.stringContaining("Demo mode has no suggestion") });
  },
);

test.each([
  ["Fix tone", "We quit stalling and sent the form on Friday."],
  ["Fix tone", "Quit stalling and I will sign the form."],
  ["Improve", "Board members who cannot attend should send comments."],
  ["Improve", "Please send comments in advance of the meeting."],
])(
  "the demo does not replace a fragment as if it were a new sentence: %s / %s", (instruction, original) => {
    const draft = Effect.runSync(draftOf(fakeSuggestionGenerator.generate({ markdown: original, original, target: { from: 0, to: original.length }, instruction, history: [] })));
    expect(draft.replacement).toBe(original);
  },
);

test("a request to keep details tightens both sentences instead of dropping the second", () => {
  const original = "We utilize maps. Bring a compass.";
  const draft = Effect.runSync(draftOf(fakeSuggestionGenerator.generate({ markdown: original, original, target: { from: 0, to: original.length }, instruction: "Shorter, but keep the compass.", history: [] })));
  expect(draft.replacement).toBe("We use maps. Bring a compass.");
});

test("a polite request for a supported edit still works", () => {
  expect(ask("Please improve the wording.")).toEqual(ask("Improve"));
});

test("the three cursor actions offer distinct drafts, and either refine example revises Improve", () => {
  const improve = ask("Improve").replacement, shorten = ask("Shorten").replacement, tone = ask("Fix tone").replacement;
  expect(shorten).toBe("We can use the seed shelf by the kitchen door this spring.");
  expect(tone).toBe(original.replace("by the kitchen door", "adjacent to the kitchen door")
    .replace("neighbors have left", "neighbors have contributed").replace("Take a handful", "Collect a handful"));
  expect(new Set([original, improve, shorten, tone]).size).toBe(4);
  const history = [{ instruction: "Improve", replacement: improve }];
  expect(ask("shorter", undefined, history).replacement).toBe(shorten);
  expect(ask("more formal", undefined, history).replacement).toBe(tone.replace("are able to make use of", "can use")
    .replace("A number of", "Several").replace("in order to", "to"));
});
