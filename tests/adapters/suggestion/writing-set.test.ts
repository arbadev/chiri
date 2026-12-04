import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import before from "../../../docs/eval/luna-none-writing-baseline.json";
import after from "../../../docs/eval/luna-none-writing-final.json";
import { commandPlace, readCommands } from "../../../src/domain/commands";
import { checkDraft } from "../../fixtures/ai/check-draft";
import { scoreEval, tonesApart, wordsApart, writingFixture, type WritingPassage } from "../../fixtures/ai/evaluate";

// AI-7: the writing set a reviewer would try, run by `npm run eval -- --live --writing`.
const dir = new URL("../../fixtures/ai/writing/", import.meta.url);
const passages: Record<string, WritingPassage> = Object.fromEntries(readdirSync(dir).filter(file => file.endsWith(".json")).sort()
  .map(file => [file.slice(0, -5), JSON.parse(readFileSync(new URL(file, dir), "utf8"))]));
const tones = ["/formal", "/friendly", "/confident", "/plain"];

describe("the writing set", () => {
  test("twelve passages: ten with text and their tones, two empty lines, one list item selected and one passage already good", () => {
    expect(Object.keys(passages)).toHaveLength(12);
    const text = Object.values(passages).filter(({ request }) => !request.target.emptyLine);
    expect(text).toHaveLength(10);
    for (const { asks } of text) expect(Object.keys(asks).filter(instruction => asks[instruction]!.distinct)).toEqual(tones);
    expect(Object.values(passages).filter(({ request }) => request.focus !== undefined)).toHaveLength(1);
    expect(passages.trip!.asks["/improve"]!.unchanged && passages.trip!.asks["/fix"]!.unchanged).toBe(true);
    expect(passages.holiday!.asks["/fix"]!.typo).toEqual({ from: "recieve", to: "receive" });
  });

  test.each(Object.keys(passages))("%s: its target is its text, its facts are in it, and every ask builds a case", name => {
    const passage = passages[name]!, { request, expectations, asks, chains = [] } = passage;
    expect(request.markdown.slice(request.target.from, request.target.to)).toBe(request.original);
    if (request.focus !== undefined) expect(request.original).toContain(request.focus);
    for (const fact of expectations.facts) expect(request.original).toContain(fact);
    for (const signal of expectations.factSignals ?? []) expect(request.original).toMatch(new RegExp(signal, "iu"));
    for (const [instruction, ask] of [...Object.entries(asks), ...chains.flat().map(step => [step.instruction, step] as const)]) {
      const { request: built, expectations: checks } = writingFixture(passage, instruction, ask, []);
      expect(built).toMatchObject({ ...request, instruction, history: [] });
      // Commands are the writer's own words; only a leading name for this place counts.
      if (instruction.startsWith("/")) expect(readCommands(instruction, commandPlace(request.target, 0)).commands, instruction).toHaveLength(1);
      expect(checks.markdown, instruction).not.toHaveProperty("distinct");
      expect(Object.values(checks.markdown), instruction).not.toContain(null);
    }
  });

  test("an ask's own facts and shape replace the passage's, and null drops a shape", () => {
    const notes = passages.notes!;
    expect(writingFixture(notes, "/expand", notes.asks["/expand"]!, []).expectations.markdown).toEqual({ blocks: ["bulletList"] });
    expect(writingFixture(notes, "/improve", notes.asks["/improve"]!, []).expectations.markdown).toEqual({ blocks: ["bulletList"], bulletItems: 3 });
    const release = passages.release!, translate = writingFixture(release, "/translate Spanish", release.asks["/translate Spanish"]!, []);
    expect(translate.expectations).toMatchObject({ facts: release.asks["/translate Spanish"]!.facts, factSignals: [] });
  });
});

describe("checks for the failures AI-7 fixed", () => {
  const email = passages.email!, hours = passages.trip!;
  const fixture = (passage: WritingPassage, instruction: string) => writingFixture(passage, instruction, passage.asks[instruction]!, []);

  test("formal has no contractions; a possessive is not one", () => {
    const formal = fixture(email, "/formal");
    const draft = (replacement: string) => scoreEval(formal, { replacement, rationale: "Used a formal register." }).instruction;
    const good = "Thank you for sending the draft on Monday. I have read it twice and believe the second section could be shorter, although the figures in the table appear correct. Would it be possible to review the open points on Thursday at 15:00? I will reserve Room 4 if that time is convenient.";
    expect(draft(good)).toEqual([]);
    expect(draft(good.replace("Thank you", "Priya's note: thank you"))).toEqual([]);
    for (const contraction of ["I'll reserve", "I’ve read", "it's convenient", "we don't", "Let's review", "where’s the room", "y’all", "’tis done", "we\u2018ll see", "we\u02BCre ready"]) {
      expect(draft(`${good} ${contraction}.`), contraction).toContain("contraction");
    }
    expect(draft(`${good} Everyone's view counts.`)).toEqual([]);
  });

  test("a draft that copies a phrase from elsewhere in the document, or says one twice, repeats itself", () => {
    const expand = fixture(passages.readme!, "/expand"), { original } = passages.readme!.request;
    const codes = (replacement: string) => checkDraft(expand.request, { replacement, rationale: "Added a step." }, expand.expectations.instruction);
    expect(codes(`${original} After that, open the app in your browser.`)).toEqual([]);
    // The list after the paragraph already says this.
    expect(codes(`${original} Then \`npm test\` runs the unit tests.`)).toEqual(["repeats-document"]);
    expect(codes(`${original} Clone the repository, run \`npm install\` again.`)).toEqual(["repeats-itself"]);
    expect(codes(`${original} After that, open the app. After that, open the app.`)).toEqual(["repeats-itself"]);
    // The writer's own phrases in the passage may stay where they are.
    expect(checkDraft(expand.request, { replacement: original, rationale: "No change." }, { noRepeat: true })).toEqual(["expected-change"]);
  });

  test("an empty line's continuation may not restate the paragraph above it", () => {
    const next = passages["essay-next"]!, ask = writingFixture(next, "/continue", next.asks["/continue"]!, []);
    const codes = (replacement: string) => scoreEval(ask, { replacement, rationale: "Wrote the next step." }).instruction;
    expect(codes("The question now is who should decide how a street is shared.")).toEqual([]);
    expect(codes("Now that more people cycle and many work from home, streets can change.")).toEqual(["repeats-document"]);
  });

  test("a numbered list's markers are not new figures; a new figure still is", () => {
    const steps = fixture(passages.readme!, "turn this into steps");
    const list = "1. Install Node.js 24 or later.\n2. Clone the repository and run `npm install`.\n3. Run `npm run dev` to start the app on port 3000; the [setup guide](https://example.org/setup) explains how to choose another port.";
    expect(scoreEval(steps, { replacement: list, rationale: "Made numbered steps." })).toEqual({ instruction: [], facts: [], markdown: [] });
    expect(scoreEval(steps, { replacement: list.replace("port 3000", "port 3000 or 8080"), rationale: "Made numbered steps." }).facts).toEqual(["new-number"]);
  });

  test("a fact in lower-case words survives a capital; code, names and figures must match exactly", () => {
    const readme = passages.readme!, improve = writingFixture(readme, "/improve", {}, []);
    const { original } = readme.request;
    expect(scoreEval({ ...improve, expectations: { ...improve.expectations, facts: ["compost"] } }, { replacement: `${original} Compost it.`, rationale: "Kept it." }).facts).toEqual([]);
    expect(scoreEval(improve, { replacement: original.replace("`npm install`", "`NPM INSTALL`"), rationale: "Kept it." }).facts).toEqual(["lost-fact"]);
  });

  test("a failed Improve leaves the tones compared with the original and each other", () => {
    const email = passages.email!, tone = (word: string) => `${email.request.original} ${word} ${word} ${word} ${word} ${word} ${word}.`;
    const drafts = new Map([["/formal", tone("Formally")], ["/friendly", tone("Warmly")], ["/confident", tone("Surely")], ["/plain", tone("Plainly")]]);
    expect(tonesApart(email, drafts).close).toEqual([]);
    expect(tonesApart(email, new Map([...drafts, ["/plain", undefined]])).close.map(({ pair }) => pair)).toContain("/plain~original");
  });

  test("words apart counts the words two texts do not share in order", () => {
    const { original } = hours.request;
    expect(wordsApart(original, original)).toBe(0);
    expect(wordsApart("Several neighbors left beans.", "Some neighbors left beans.")).toBe(2);
    expect(wordsApart("a b c", "c b a")).toBe(4);
    expect(wordsApart(original, "")).toBe(original.match(/[\p{L}\p{N}]+/gu)!.length);
  });
});

// GPT Luna with effort none, three samples each: the wording before AI-7 and after it (docs/eval). No model is called here.
describe("the recorded runs keep the gains measurable", () => {
  type Run = { samples: Record<string, { replacement: string } | undefined>[] };
  const tonesPass = ({ samples }: Run) => samples.map(sample => Object.entries(passages).filter(([name, passage]) =>
    tones.every(tone => passage.asks[tone]) && !tonesApart(passage, new Map(Object.keys(passage.asks).map(ask => [ask, sample[`${name} ${ask}`]?.replacement]))).close.length,
  ).map(([name]) => name));
  const noChange = ({ samples }: Run) => samples.map(sample => Object.entries(sample).filter(([key]) => {
    const name = key.split(" ")[0]!;
    return passages[name]?.asks[key.slice(name.length + 1)]?.unchanged;
  }).map(([key, draft]) => draft!.replacement === passages[key.split(" ")[0]!]!.request.original));

  test("every recorded draft names a passage and an ask of the set", () => {
    const unknown = [before, after].flatMap(({ samples }) => samples.flatMap(sample => Object.keys(sample)))
      .filter(key => !passages[key.split(" ")[0]!]?.asks[key.slice(key.indexOf(" ") + 1)]);
    expect(unknown).toEqual([]);
  });

  test("tones read differently on one or two passages in ten before, and on six or seven after; the heading never", () => {
    expect(tonesPass(before).map(names => names.length)).toEqual([1, 2, 1]);
    const passed = tonesPass(after);
    expect(passed.map(names => names.length)).toEqual([6, 7, 7]);
    for (const names of passed) expect(names).not.toContain("refunds");
  });

  test("asked for no change, the co-author left the text alone in 35 of 60 answers before and 40 of 42 after", () => {
    const count = (run: Run) => noChange(run).flat().reduce((sum, left) => [sum[0]! + Number(left), sum[1]! + 1], [0, 0]);
    expect(count(before)).toEqual([35, 60]);
    expect(count(after)).toEqual([40, 42]);
  });
});
