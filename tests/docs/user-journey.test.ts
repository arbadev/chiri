import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { commandCopy, copy } from "../../src/adapters/inbound/editor/copy";

const at = (path: string) => new URL(`../../${path}`, import.meta.url);
const journey = readFileSync(at("docs/user-journey.md"), "utf8"), walk = readFileSync(at("e2e/user-journey.spec.ts"), "utf8");

// A step is a list line under a numbered stage (outside the pasted sample), opening with its identifier in bold.
// One marked (real model) is listed and not walked.
const stages = journey.replace(/^````[\s\S]*?^````$/gm, "").split(/^## (?=\d+\. )/m).slice(1).map(stage => stage.split(/^## /m)[0]!);
const steps = stages.flatMap(stage => stage.split("\n").filter(line => line.startsWith("- ")).map(line => {
  const [, id = "", realModel, sentence = ""] = /^- \*\*(J\d+\.\d+)\*\*( \*\(real model\)\*)? (.+)$/.exec(line) ?? [];
  return { line, id, stage: /^\d+/.exec(stage)![0], walked: !realModel, sentence };
}));
const walked = [...walk.matchAll(/^\s*await step\("(J\d+\.\d+)"/gm)].map(([, id]) => id!);
const repeated = (ids: string[]) => ids.filter((id, index) => ids.indexOf(id) !== index);

test("the journey and its walk name the same steps", () => {
  const written = steps.map(step => step.id), toWalk = steps.filter(step => step.walked).map(step => step.id);
  expect(toWalk.length, "steps found in docs/user-journey.md").toBeGreaterThan(0);
  expect(steps.filter(step => !step.id.startsWith(`J${step.stage}.`)).map(step => step.line.slice(0, 24)), "list lines of a stage that do not open with that stage's **J<stage>.<n>** identifier").toEqual([]);
  expect(repeated(written), "identifiers docs/user-journey.md defines twice").toEqual([]);
  expect(repeated(walked), "identifiers e2e/user-journey.spec.ts walks twice").toEqual([]);
  expect(toWalk.filter(id => !walked.includes(id)), "steps in docs/user-journey.md that e2e/user-journey.spec.ts does not walk").toEqual([]);
  expect(walked.filter(id => !toWalk.includes(id)), "steps e2e/user-journey.spec.ts walks that docs/user-journey.md lacks or marks (real model)").toEqual([]);
  expect(walk, "a skipped, focused or expected-to-fail test or step in e2e/user-journey.spec.ts").not.toMatch(/\.(?:skip|only|fixme|fail)\(/);
});

test("the journey quotes the interface's words as copy.ts and the walk have them", () => {
  // Every command's label is a word of the interface too: on a key, in the Tone menu or in the command list.
  const words = [...Object.values<string>(copy), ...Object.values(commandCopy).map(command => command.label)];
  // A control is quoted in bold, a message in curly quotes; "Suggestion ready: {rationale}" carries a real reason in its slot.
  const quoted = (text: string) => text.includes("{") ? journey.includes(`“${text.split("{")[0]}`) : journey.includes(`**${text}**`) || journey.includes(`“${text}”`);
  expect(words.filter(text => !quoted(text)), "labels and messages of copy.ts that docs/user-journey.md does not quote word for word").toEqual([]);
  const phrases = (pattern: RegExp, among = steps) => among.flatMap(step => [...step.sentence.replace(/`[^`]*`/g, "").matchAll(pattern)].map(([, phrase]) => ({ id: step.id, phrase: phrase! })));
  expect(phrases(/\*\*([^*]+)\*\*/g).filter(({ phrase }) => !words.includes(phrase)).map(({ id, phrase }) => `${id}: ${phrase}`),
    "controls a step names in bold that copy.ts does not have").toEqual([]);
  expect(phrases(/“([^”]+)”/g, steps.filter(step => step.walked)).filter(({ phrase }) => !walk.includes(phrase)).map(({ id, phrase }) => `${id}: ${phrase}`),
    "phrases a walked step quotes that e2e/user-journey.spec.ts never mentions").toEqual([]);
});

test("the table of stages names tests and files that exist", () => {
  const rows = journey.split("\n").filter(line => /^\| \d+ /.test(line)).map(line => line.split("|").map(cell => cell.trim()));
  expect(rows.map(([, stage]) => /^\d+/.exec(stage!)![0]), "one row per stage").toEqual(stages.map(stage => /^\d+/.exec(stage)![0]));
  expect(rows.map(([, , title]) => title!).filter(title => title.startsWith("Stage ") && !walk.includes(`test("${title}"`)), "tests the table names that e2e/user-journey.spec.ts does not have").toEqual([]);
  expect([...journey.matchAll(/`((?:e2e|tests|docs)\/[\w./-]+)`/g)].map(([, path]) => path!).filter(path => !existsSync(at(path))), "files the journey names that do not exist").toEqual([]);
  // GitHub's anchor for a heading: lower case, punctuation dropped, spaces as hyphens.
  const anchors = [...readFileSync(at("README.md"), "utf8").matchAll(/^#+ (.+)$/gm)].map(([, heading]) => heading!.trim().toLowerCase().replace(/[^\p{L}\p{N} -]/gu, "").replace(/ /g, "-"));
  expect([...journey.matchAll(/\(\.\.\/README\.md#([^)]+)\)/g)].map(([, anchor]) => anchor!).filter(anchor => !anchors.includes(anchor)), "README sections the journey links to that do not exist").toEqual([]);
});

test("a step is never deleted silently, and a retired identifier is never used again", () => {
  const line = /^Retired identifiers: (.+)\.$/m.exec(journey)?.[1];
  expect(line, "docs/user-journey.md has a line “Retired identifiers: none.” or “Retired identifiers: J6.3, J9.2.”").toBeDefined();
  const retired = line === "none" ? [] : line!.split(", ");
  expect(retired.filter(id => !/^J\d+\.\d+$/.test(id)), "retired entries that are not identifiers").toEqual([]);
  expect(retired.filter(id => steps.some(step => step.id === id) || walked.includes(id)), "retired identifiers in use again").toEqual([]);
  // Every number up to a stage's highest is a step or retired, so removing a step from both files still fails here.
  const known = [...steps.map(step => step.id), ...retired];
  const missing = [...new Set(known.map(id => id.split(".")[0]!))].flatMap(stage => {
    const highest = Math.max(...known.filter(id => id.startsWith(`${stage}.`)).map(id => Number(id.split(".")[1])));
    return Array.from({ length: highest }, (_, i) => `${stage}.${i + 1}`).filter(id => !known.includes(id));
  });
  expect(missing, "identifiers gone from docs/user-journey.md without being retired").toEqual([]);
});
