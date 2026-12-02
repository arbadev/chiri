import { readdirSync, readFileSync } from "node:fs";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { makeInMemoryRepository } from "../../../src/adapters/outbound/document/in-memory";
import { FakeSuggestionGenerator } from "../../../src/adapters/outbound/suggestion/fake";
import { DocumentId, Revision, SuggestionId } from "../../../src/domain/model";
import { rewrites } from "../../fixtures/ai/eval-rewrites";
import { evaluateCase, hardChecks, scoreEval, type EvalFixture } from "../../fixtures/ai/evaluate";

const dir = new URL("../../fixtures/ai/eval/", import.meta.url);
const fixtures: Record<string, EvalFixture> = Object.fromEntries(readdirSync(dir).filter(file => file.endsWith(".json")).sort()
  .map(file => [file.slice(0, -5), JSON.parse(readFileSync(new URL(file, dir), "utf8"))]));
const pass = { instruction: [], facts: [], markdown: [] };


describe("eval fixtures", () => {
  test("eight to ten synthetic cases cover selections, whole documents, refinements, Markdown structure and facts", () => {
    const all = Object.values(fixtures).map(({ request }) => request);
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
      for (const fact of expectations.facts) expect(request.original, name).toContain(fact);
    }
  });

  test.each(Object.keys(fixtures))("%s: a capable rewrite passes every dimension", name => {
    expect(scoreEval(fixtures[name]!, { replacement: rewrites[name]!, rationale: "Cut the filler and kept the facts." })).toEqual(pass);
  });

  test("a faithful rewrite is not failed for an abbreviation in its reason or a number written as a word", () => {
    expect(scoreEval(fixtures["facts-dense"]!, { replacement: rewrites["facts-dense"]!,
      rationale: "Cut the filler and kept Dr. Ana Ruiz, the address, both dates and the amount." })).toEqual(pass);
    expect(scoreEval(fixtures["document-setup"]!, { replacement: rewrites["document-setup"]!.replace("0 network requests", "no network requests"),
      rationale: "Tightened the prose." })).toEqual(pass);
  });

  test("a schema-valid draft alone is not a pass", () => {
    for (const fixture of Object.values(fixtures)) {
      const unchanged = scoreEval(fixture, { replacement: fixture.request.original, rationale: "Already clear." });
      expect(unchanged.instruction).toContain("expected-change");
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
    ["heading-section", (s: string) => `#${s}`, { markdown: ["block-shape"] }],
    ["heading-section", (s: string) => s.replace(/\*\*/g, ""), { markdown: ["missing-emphasis"] }],
    ["selection-list-links", (s: string) => s.replace("](https://example.org/harbour-lights)", "]"), { markdown: ["link-destination"] }],
  ] as const)("%s: a damaged rewrite fails only the dimension it breaks (%#)", (name, damage, failures) => {
    expect(scoreEval(fixtures[name]!, { replacement: damage(rewrites[name]!), rationale: "Cut the filler." })).toEqual({ ...pass, ...failures });
  });
});

describe("hard checks, on the deterministic fake", () => {
  test.each(Object.keys(fixtures))("%s: applying changes only the target, the request stores nothing, only Accept does, and an edited passage is refused", async name => {
    const run = await Effect.runPromise(evaluateCase(fixtures[name]!.request).pipe(Effect.provide(FakeSuggestionGenerator)));
    expect(run).toMatchObject({ outcome: "success", hard: [], usage: { model: "deterministic-fake", inputTokens: "unavailable", outputTokens: "unavailable", cost: "unavailable" } });
    // The mock run is a quality pass too, so `npm run eval` exits 0 on a fresh clone.
    expect(scoreEval(fixtures[name]!, run.draft!)).toEqual(pass);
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
