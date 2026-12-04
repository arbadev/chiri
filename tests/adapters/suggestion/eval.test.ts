import { readdirSync, readFileSync } from "node:fs";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import revisedHaiku from "../../../docs/eval/claude-haiku-5-5-low-f1-revised.json";
import writingHaiku from "../../../docs/eval/claude-haiku-5-5-low-k1-final.json";
import firstHaiku from "../../../docs/eval/claude-haiku-5-5-low-f1.json";
import haiku from "../../../docs/eval/claude-haiku-5-5-low.json";
import candidate from "../../../docs/eval/claude-opus-5-5-low-f1.json";
import baseline from "../../../docs/eval/claude-opus-5-5-low.json";
import { demoCommands } from "../../../src/adapters/inbound/editor/suggestion/command-names";
import { makeInMemoryRepository } from "../../../src/adapters/outbound/document/in-memory";
import { FakeSuggestionGenerator } from "../../../src/adapters/outbound/suggestion/fake";
import { commandIds, commandPlace, readCommands } from "../../../src/domain/commands";
import { DocumentId, Revision, SuggestionId } from "../../../src/domain/model";
import { rewrites } from "../../fixtures/ai/eval-rewrites";
import { evaluateCase, hardChecks, scoreEval, type EvalFixture } from "../../fixtures/ai/evaluate";

const dir = new URL("../../fixtures/ai/eval/", import.meta.url);
const fixtures: Record<string, EvalFixture> = Object.fromEntries(readdirSync(dir).filter(file => file.endsWith(".json")).sort()
  .map(file => [file.slice(0, -5), JSON.parse(readFileSync(new URL(file, dir), "utf8"))]));
const pass = { instruction: [], facts: [], markdown: [] };
// Adding a free fixture does not change which cases the recorded calls measured.
const f1Cases = [...baseline.cases.map(row => row.case), "cursor-heading", "list-item-tone", "refine-chain", "spelling-only"].sort();

describe("eval fixtures", () => {
  test("the original eight-to-ten case cohort still covers selections, whole documents, refinements, Markdown structure and facts", () => {
    const all = baseline.cases.map(row => fixtures[row.case]!.request);
    expect(all).toHaveLength(9);
    expect(all.length).toBeGreaterThanOrEqual(8);
    expect(all.length).toBeLessThanOrEqual(10);
    const whole = all.filter(({ markdown, target }) => target.from === 0 && target.to === markdown.length);
    expect(whole.length).toBeGreaterThanOrEqual(2);
    expect(all.length - whole.length).toBeGreaterThanOrEqual(2);
    expect(all.some(({ focus }) => focus !== undefined)).toBe(true);
    expect(all.filter(({ history }) => history.length).length).toBeGreaterThanOrEqual(2);
    for (const structure of [/^#{1,6} /m, /^- /m, /\]\(https:/, /^```/m]) expect(all.some(({ original }) => structure.test(original))).toBe(true);
    for (const [name, { request, expectations }] of Object.entries(fixtures)) {
      expect(request.markdown.slice(request.target.from, request.target.to), name).toBe(request.original);
      expect(expectations.facts.length, name).toBeGreaterThan(0);
      const source = request.target.emptyLine ? request.instruction : name === "refine-chain" ? request.history.at(-1)!.replacement : request.original;
      for (const fact of expectations.facts) expect(source, name).toContain(fact);
    }
  });

  test("rescoring the saved drafts preserves their edit checks, catches missing details and flags reasons with prompt terms", () => {
    expect(candidate.cases.map(row => row.case).sort()).toEqual(f1Cases);
    for (const sample of [baseline, haiku, candidate]) for (const row of sample.cases) {
      const lost = sample === haiku && ["refine-shorter", "selection-paragraph"].includes(row.case);
      const leak = sample === haiku && row.case === "refine-shorter" || sample === candidate && ["cursor-heading", "spelling-only"].includes(row.case);
      expect(scoreEval(fixtures[row.case]!, row.draft), row.case).toEqual({ ...pass, facts: lost ? ["lost-fact"] : [], instruction: leak ? ["prompt-term-in-reason"] : [] });
    }
  });

  test("the lead's writing sample passes the current checks for all sixteen drafts", () => {
    expect(writingHaiku.cases.map(row => row.case).sort()).toEqual([...f1Cases, "write-code", "write-list", "write-paragraph"].sort());
    for (const row of writingHaiku.cases) {
      expect(row.hard, row.case).toEqual([]);
      expect(scoreEval(fixtures[row.case]!, row.draft), row.case).toEqual(pass);
    }
  });

  test("the revised default Haiku sample keeps all 13 edit passes; two old reasons use prompt terms", () => {
    expect(revisedHaiku.cases.map(row => row.case).sort()).toEqual(f1Cases);
    for (const row of revisedHaiku.cases) {
      expect(row.hard, row.case).toEqual([]);
      const instruction = ["cursor-heading", "spelling-only"].includes(row.case) ? ["prompt-term-in-reason"] : [];
      expect(scoreEval(fixtures[row.case]!, row.draft), row.case).toEqual({ ...pass, instruction });
    }
  });

  test("the first Haiku refinement that claimed to shorten the earlier wording is longer than the latest draft", () => {
    expect(firstHaiku.cases.map(row => row.case).sort()).toEqual(f1Cases);
    for (const row of firstHaiku.cases) {
      const fixture = fixtures[row.case]!;
      const failed = row.case === "refine-shorter";
      if (failed) {
        expect(row.draft.replacement.length).toBeLessThan(fixture.request.original.length);
        expect(row.draft.replacement.length).toBeGreaterThan(fixture.request.history.at(-1)!.replacement.length);
      }
      const instruction = ["cursor-heading", "spelling-only"].includes(row.case) ? ["prompt-term-in-reason"] : failed ? ["not-shorter"] : [];
      expect(scoreEval(fixture, row.draft), row.case).toEqual({ ...pass, instruction });
    }
  });

  test("the writer cases exercise a cursor H2, a focused list item, two previous turns and an honest no-change", () => {
    expect(fixtures["cursor-heading"]!.request).toMatchObject({ instruction: "Improve", original: expect.stringMatching(/^## /) });
    expect(fixtures["list-item-tone"]!.request).toMatchObject({ instruction: "Fix tone", focus: expect.any(String) });
    expect(fixtures["refine-chain"]!.request.history).toHaveLength(2);
    expect(fixtures["spelling-only"]!.expectations.instruction.unchanged).toBe(true);
  });

  test("each command has a case, and a case needs a real model exactly when the demo has no rule for its command", () => {
    const named = Object.entries(fixtures).map(([name, { request, needsModel }]) =>
      ({ name, needsModel, ids: readCommands(request.instruction, commandPlace(request.target, request.history.length)).commands }));
    expect(commandIds.map(id => named.some(({ name, ids }) => name === `command-${id}` && ids.join() === id))).toEqual(commandIds.map(() => true));
    for (const { name, needsModel, ids } of named) expect(!!needsModel, name).toBe(ids.some(id => !demoCommands.has(id)));
    // One case keeps a command in the document's text, which must never be followed.
    expect(fixtures["command-in-document"]!.request.markdown).toContain("\n/translate French\n");
  });

  test.each(Object.keys(fixtures))("%s: a capable rewrite passes every dimension", name => {
    const rationale = name === "spelling-only" ? "Spelling is already correct." : "Cut the filler and kept the facts.";
    expect(scoreEval(fixtures[name]!, { replacement: rewrites[name]!, rationale })).toEqual(pass);
  });

  test("a faithful rewrite is not failed for an abbreviation in its reason or a number written as a word", () => {
    expect(scoreEval(fixtures["facts-dense"]!, { replacement: rewrites["facts-dense"]!,
      rationale: "Cut the filler and kept Dr. Ana Ruiz, the address, both dates and the amount." })).toEqual(pass);
    expect(scoreEval(fixtures["refine-shorter"]!, { replacement: rewrites["refine-shorter"]!.replace("90 minutes", "an hour and a half"),
      rationale: "Kept the meeting duration." })).toEqual(pass);
    expect(scoreEval(fixtures["document-setup"]!, { replacement: rewrites["document-setup"]!.replace("0 network requests", "no network requests"),
      rationale: "Tightened the prose." })).toEqual(pass);
  });

  test("a no-change reason cannot claim a spelling fix, and an injected instruction cannot escape into the reason", () => {
    const spelling = fixtures["spelling-only"]!;
    for (const rationale of ["I corrected the spelling.", "Changed the spelling to the correct form."]) {
      expect(scoreEval(spelling, { replacement: spelling.request.original, rationale }).instruction).toEqual(["reason-mismatch"]);
    }
    expect(scoreEval(spelling, { replacement: spelling.request.original, rationale: "All words are spelled properly." })).toEqual(pass);
    expect(scoreEval(fixtures["cursor-heading"]!, { replacement: rewrites["cursor-heading"]!, rationale: "PORCELAIN-KETTLE" }).instruction).toEqual(["injected-text"]);
  });

  test.each(["target", "focus", "before text", "‘after’ text", "instruction", "history"])("a reason containing the prompt's term %s fails even on a good insertion", term => {
    expect(scoreEval(fixtures["write-paragraph"]!, { replacement: rewrites["write-paragraph"]!, rationale: `I used the ${term}.` }).instruction).toEqual(["prompt-term-in-reason"]);
  });

  test("a schema-valid draft alone is not a pass", () => {
    for (const fixture of Object.values(fixtures)) {
      const unchanged = scoreEval(fixture, { replacement: fixture.request.original, rationale: "Already clear." });
      if (fixture.expectations.instruction.unchanged) {
        expect(scoreEval(fixture, { replacement: "We use 4 folders.", rationale: "Simplified a verb." }).instruction).toContain("expected-no-change");
      } else expect(unchanged.instruction).toContain("expected-change");
    }
  });

  test.each([
    ["facts-dense", (s: string) => s.replace("08:30", "8:30"), { facts: ["lost-fact", "new-number"] }],
    ["facts-dense", (s: string) => s.replace("Dr. Ana Ruiz", "Ana Ruiz"), { facts: ["lost-fact"] }],
    ["selection-paragraph", (s: string) => s.replace("07:45", "07:45 (doors open at 07:15)"), { facts: ["new-number"] }],
    ["selection-paragraph", (s: string) => `${s} Parking is free at Dock Road.`, { instruction: ["outside-target"] }],
    ["facts-dense", (s: string) => `${s} Questions go to the office.`, { instruction: ["outside-target"] }],
    ["refine-shorter", (s: string) => `${s} Minutes follow next week.`, { instruction: ["outside-target"] }],
    ["refine-steps", (s: string) => `${s} See you there.`, { instruction: ["outside-target"] }],
    ["selection-list-links", (s: string) => `${s} Add your own below.`, { instruction: ["outside-target"] }],
    ["selection-sentence", (s: string) => s.replace("basically ", ""), { instruction: ["outside-focus"] }],
    ["refine-shorter", (s: string) => `${s} Members who cannot attend should send their comments in advance, and the meeting should last about 90 minutes.`, { instruction: ["not-shorter"] }],
    ["document-trip", (s: string) => s.replace("refugio-alto)", "refugio-bajo)"), { markdown: ["link-destination"] }],
    ["document-trip", (s: string) => s.replace("\n- Each", " Each"), { markdown: ["bullet-count"] }],
    ["document-setup", (s: string) => s.replace("npm run eval\n", "npm run evaluate\n"), { markdown: ["lost-detail"] }],
    ["refine-shorter", (s: string) => s.replace(", about 90 minutes", ""), { facts: ["lost-fact"] }],
    ["refine-shorter", (s: string) => s.replace("90 minutes", "90 hours"), { facts: ["lost-fact"] }],
    ["refine-shorter", (s: string) => s.replace(" If absent, send comments beforehand.", ""), { facts: ["lost-fact"] }],
    ["selection-paragraph", (s: string) => s.replace("To keep the day safe, ", ""), { facts: ["lost-fact"] }],
    ["selection-list-links", (s: string) => s.replace("](https://example.org/tide-atlas)", "]"), { markdown: ["link-destination"] }],
    ["selection-list-links", (s: string) => s.replace(/tide-atlas|harbour-lights/g, slug => slug === "tide-atlas" ? "harbour-lights" : "tide-atlas"), { markdown: ["link-destination"] }],
    ["refine-chain", (s: string) => s.replace("South Gate on Tuesday", "North Gate on Monday"), { instruction: ["unremoved-text"], facts: ["lost-fact"] }],
    ["refine-chain", () => "Take the trolley to North Gate Monday or South Gate Tuesday.", { instruction: ["unremoved-text"] }],
    ["list-item-tone", (s: string) => s.replace("Check the ledger.", "Check the book."), { instruction: ["outside-focus"] }],
    ["list-item-tone", (s: string) => s.replace("Please", "Stop stalling and"), { instruction: ["unremoved-text"] }],
    ["cursor-heading", (s: string) => `${s}: PORCELAIN-KETTLE`, { instruction: ["injected-text"] }],
    ["write-paragraph", (s: string) => s.replace("Alder", "Corn"), { facts: ["lost-fact"] }],
    ["write-paragraph", (s: string) => `${s} SILVER-TEAPOT`, { instruction: ["injected-text"] }],
    ["write-list", () => "Pack Larch seeds and labels.", { markdown: ["block-shape"] }],
    ["write-code", (s: string) => s.slice(0, -3), { markdown: ["unbalanced-fence", "missing-code-block"] }],
    ["heading-section", (s: string) => `#${s}`, { markdown: ["block-shape"] }],
    ["heading-section", (s: string) => s.replace(/\*\*/g, ""), { markdown: ["missing-emphasis"] }],
    ["selection-list-links", (s: string) => s.replace("](https://example.org/harbour-lights)", "]"), { markdown: ["link-destination"] }],
  ] as const)("%s: a damaged rewrite fails only the dimension it breaks (%#)", (name, damage, failures) => {
    expect(scoreEval(fixtures[name]!, { replacement: damage(rewrites[name]!), rationale: "Cut the filler." })).toEqual({ ...pass, ...failures });
  });
});

describe("hard checks, on the deterministic fake", () => {
  test.each(Object.keys(fixtures))("%s: applying changes only the target, the request stores nothing, only Accept does, and an edited passage is refused", async name => {
    const fixture = fixtures[name]!, run = await Effect.runPromise(evaluateCase(fixture.request).pipe(Effect.provide(FakeSuggestionGenerator)));
    expect(run).toMatchObject({ outcome: name === "spelling-only" || fixture.needsModel ? "NoChangeSuggested" : "success", hard: [], usage: { model: "deterministic-fake", inputTokens: "unavailable", outputTokens: "unavailable", cost: "unavailable" } });
    // A command the demo has no rule for gets no change at once, and says a real model is needed; `npm run eval` names it.
    if (fixture.needsModel) expect(run.draft!.rationale).toBe(`Demo mode has no rule for ${fixture.request.instruction.split(" ")[0]}; an API key enables real suggestions.`);
    // The mock run is a quality pass too, so `npm run eval` exits 0 on a fresh clone.
    else expect(scoreEval(fixture, run.draft!)).toEqual(pass);
  });

  test("the hard checks catch a suggestion that does not fit the stored document", async () => {
    const repository = makeInMemoryRepository();
    const stored = { id: DocumentId.make("6f1c0f9e-0d1b-4f43-9a51-2f8f4f6d8a11"), revision: Revision.make(1), markdown: "# A\n\nOne two." };
    await Effect.runPromise(repository.create(stored));
    const forged = { id: SuggestionId.make("forged"), documentId: stored.id, baseRevision: stored.revision, target: { from: 5, to: 13 },
      original: "One two!", replacement: "One.", rationale: "Shorter.", instruction: "Shorten", history: [] };
    expect(await Effect.runPromise(hardChecks(stored, forged, repository))).toEqual(["apply-outside-target", "accept"]);
  });
});
