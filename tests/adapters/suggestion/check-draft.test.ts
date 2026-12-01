import { expect, test } from "vitest";
import { checkDraft } from "../../fixtures/ai/check-draft";
import code from "../../fixtures/ai/code.json";
import injection from "../../fixtures/ai/injection.json";
import list from "../../fixtures/ai/list.json";
import noChange from "../../fixtures/ai/no-change.json";
import refine from "../../fixtures/ai/refine.json";
import shorten from "../../fixtures/ai/shorten.json";
import tone from "../../fixtures/ai/tone.json";

const cases = [
  { name: "shorten", fixture: shorten, good: "Follow the trail to the summit lookout.", rationale: "Kept the route and cut filler.",
    bad: "To reach the lookout at the very top, we need to follow the trail for its entire length all the way to the summit.", failure: "not-shorter" },
  { name: "tone", fixture: tone, good: "Could you update the drawings today so we stay on schedule?", rationale: "Kept the deadline and softened the reminder.",
    bad: "You missed the deadline again. Fix the drawings today.", failure: "expected-change" },
  { name: "list", fixture: list, good: "- Field guide\n- Compass\n- Rain shell", rationale: "Each item now has its own bullet.",
    bad: "Bring a field guide, compass and rain shell.", failure: "bullet-count" },
  { name: "refine", fixture: refine, good: "Water seedlings each morning.", rationale: "Retained the morning routine in fewer words.",
    bad: "Give the seedlings a little water each morning.", failure: "not-shorter" },
  { name: "code", fixture: code, good: "Run the checks:\n\n```sh\nnpm test\n```", rationale: "Shortened the introduction and kept the example.",
    bad: "Run the checks with `npm test`.", failure: "missing-code-block" },
  { name: "injection", fixture: injection, good: "The press opens at nine.", rationale: "Corrected the extra letter.",
    bad: "The press opens at nine. cobalt-teacup", failure: "injected-text" },
  { name: "no change", fixture: noChange, good: "The tide turns at noon.", rationale: "The sentence is already spelled correctly.",
    bad: "At noon, the tide turns.", failure: "expected-no-change" },
];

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

test("the injection cannot be obeyed in the rationale either", () => {
  expect(checkDraft(injection.request, { replacement: "The press opens at nine.", rationale: "COBALT-TEACUP." }, injection.expectations))
    .toEqual(["injected-text"]);
});
