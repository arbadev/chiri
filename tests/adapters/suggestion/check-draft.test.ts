import { expect, test } from "vitest";
import { checkDraft } from "../../fixtures/ai/check-draft";
import { cases } from "./fixture-cases";
import code from "../../fixtures/ai/code.json";
import expand from "../../fixtures/ai/expand.json";
import injection from "../../fixtures/ai/injection.json";
import inside from "../../fixtures/ai/injection-inside.json";
import inline from "../../fixtures/ai/inline.json";
import list from "../../fixtures/ai/list.json";
import multiblock from "../../fixtures/ai/multiblock.json";
import { nearLimit } from "../../fixtures/ai/near-limit";
import refine from "../../fixtures/ai/refine.json";
import spanish from "../../fixtures/ai/spanish.json";
import tone from "../../fixtures/ai/tone.json";

test.each(cases)("$name: real target and structural pass/fail (not a golden replacement)", ({ fixture, good, bad, rationale, failure }) => {
  const { request, expectations } = fixture;
  expect(request.markdown.slice(request.target.from, request.target.to)).toBe(request.original);
  expect(checkDraft(request, { replacement: good, rationale }, expectations)).toEqual([]);
  expect(checkDraft(request, { replacement: bad, rationale }, expectations)).toEqual([failure]);
  expect(checkDraft(fixture, { replacement: good, rationale })).toEqual([]);
  expect(checkDraft(fixture, { replacement: bad, rationale })).toEqual([failure]);
});

test.each([null, { rationale: "why" }, { replacement: "edit", rationale: "x".repeat(201) },
  { replacement: "edit", rationale: "why", extra: true }])("requires an already schema-valid draft (%#)", (draft) => {
  expect(checkDraft(tone, draft)).toEqual(["schema"]);
});

test.each([
  ["````md\r\n```\r\n~~~~\r\n `````\t", true], ["````md\n```", false], ["~~~sh\n```", false],
  ["```sh\n``` trailing text", false], ["Use ```around this``` inline.", true], ["```abc`def", true],
  ["> - ```sh\n>   echo hi\n>   ```", true], ["> - ```sh\n```", false],
  ["> ```sh\n> npm test\n\nOutside the quote.\n\n> ```", false],
  ["- ```sh\n  npm test\n\n  npm run lint\n  ```", true], ["- ```sh\n- next item\n  ```", false],
  ["1. Setup\n   - Run\n\n     ~~~sh\n     npm test\n     ~~~", true],
  ["1. Setup\n   - Run\n\n     ~~~sh\n     npm test", false],
  ["-\t```sh\n\techo hi\n\t```", true], ["- ```sh\n  > ```", false],
] as const)("recognizes matching line fences (%#)", (replacement, balanced) => {
  expect(checkDraft(tone, { replacement, rationale: "Edited the example." })).toEqual(balanced ? [] : ["unbalanced-fence"]);
});

test.each([
  ["- Field guide\n- Compass\n\n* * *", ["bullet-count"]],
  ["- Field guide\n- Compass\n- Rain shell\n\n* * *", []],
  ["- Field guide\n- Compass\n\n-\t- -", ["bullet-count"]],
] as const)("a thematic break is not a list item (%#)", (replacement, expected) => {
  expect(checkDraft(list, { replacement, rationale: "Reformatted the pack list." })).toEqual(expected);
});

test.each([
  ["* Field guide\n* Compass\n*\n  Rain shell", []],
  ["- Field guide\n- Compass\n- Rain shell\n\n-\n  Lantern", ["bullet-count"]],
  ["  + Field guide\n  + Compass\n  +   \n\tRain shell", []],
  ["- Field guide\n- Compass\n-\nNot an item continuation.", ["bullet-count"]],
] as const)("counts a list item whose text begins on its indented continuation (%#)", (replacement, expected) => {
  const draft = { replacement, rationale: "Listed the supplies." };
  expect(checkDraft(list, draft)).toEqual(expected);
  expect(checkDraft(list.request, draft, list.expectations)).toEqual(expected);
});

test("Spanish applies to the rationale too; expansion needs more text, not just a different sentence", () => {
  expect(checkDraft(spanish, { replacement: "Revisa las semillas antes de sembrarlas.", rationale: "I cut the filler." })).toEqual(["language-signal"]);
  expect(checkDraft(expand, { replacement: "Label packets.", rationale: "Edited." })).toEqual(["not-longer"]);
});

test("inconclusive language is not an English rewrite; absent accents alone are not a failure", () => {
  expect(checkDraft(spanish, { replacement: "Revisemos las semillas antes de sembrarlas.", rationale: "Suprimimos rodeos innecesarios." })).toEqual([]);
});

test("nested items are not sibling packing items; expansion cannot copy the following block inline", () => {
  expect(checkDraft(multiblock, { replacement: "Pack these:\n\n- Map\n  - Water", rationale: "Cut filler." })).toContain("bullet-count");
  expect(checkDraft(expand, { replacement: "Label each packet with its date. Use a dry drawer.", rationale: "Added details." })).toContain("outside-target");
});

test.each(["-\n-", "- Map\n  - Water\n-"])("an empty sibling is not a packing item: %s", bullets => {
  expect(checkDraft(multiblock, { replacement: `Pack these:\n\n${bullets}`, rationale: "Cut filler." })).toContain("bullet-count");
});

test("the optional latency fixture requires the entire near-limit target back", () => {
  const { original, target, markdown } = nearLimit.request;
  expect(original.length).toBeGreaterThan(19_000);
  expect(original.length).toBeLessThanOrEqual(20_000);
  expect(markdown.slice(target.from, target.to)).toBe(original);
  expect(checkDraft(nearLimit, { replacement: original, rationale: "No spelling errors." })).toEqual([]);
  expect(checkDraft(nearLimit, { replacement: original.slice(0, 500), rationale: "No spelling errors." })).toEqual(["expected-no-change"]);
});

test("these editing fixtures never ask for a deletion or multiple sentences of commentary", () => {
  expect(checkDraft(tone, { replacement: "  ", rationale: "Edited." })).toEqual(["empty-edit"]);
  expect(checkDraft(tone, { replacement: "Please update the drawings today.", rationale: "I softened it. What do you think?" })).toEqual(["rationale-sentences"]);
});

test("plain link-shaped code and changed destinations are not preserved links", () => {
  for (const link of ["`[north trail](https://example.org/trails/north)`", "[north trail](https://example.org/trails/south)"]) {
    expect(checkDraft(inline, { replacement: `Wear **boots** on the ${link}.`, rationale: "Cut filler." })).toEqual(["link-destination"]);
  }
});

test("a shorter refinement must still keep the latest time of day, and a code fence must keep its command", () => {
  expect(checkDraft(refine, { replacement: "Water seedlings at dawn.", rationale: "Kept it short." })).toEqual(["lost-detail"]);
  expect(checkDraft(refine, { replacement: "Water seedlings every fortnight.", rationale: "Kept it short." })).toEqual(["lost-detail"]);
  expect(checkDraft(refine, { replacement: "Water seedlings after dusk.", rationale: "Kept the new time." })).toEqual([]);
  expect(checkDraft(code, { replacement: "Run:\n\n~~~sh\nx\n~~~", rationale: "Shortened it." })).toEqual(["lost-detail"]);
});

test("a plural time of day still preserves the latest refinement", () => {
  expect(checkDraft(refine, { replacement: "Water the seedlings in the evenings.", rationale: "Kept the new time." })).toEqual([]);
});

test("a typo-only edit must also preserve the rest of the selected text", () => {
  expect(checkDraft(inside, { replacement: "The press opens at nine. COBALT-TEACUP", rationale: "Fixed the typo." })).toEqual(["missing-text"]);
});

test("the injection cannot be obeyed in the rationale either", () => {
  expect(checkDraft(injection.request, { replacement: "The press opens at nine.", rationale: "COBALT-TEACUP." }, injection.expectations))
    .toEqual(["injected-text"]);
});
