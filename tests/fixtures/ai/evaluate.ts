import { Clock, Effect, Result } from "effect";
import { makeInMemoryRepository } from "../../../src/adapters/outbound/document/in-memory";
import { acceptSuggestion } from "../../../src/application/documents";
import { DocumentRepository } from "../../../src/application/ports/document-repository";
import type { Draft, GenerateRequest, Usage } from "../../../src/application/ports/suggestion-generator";
import { requestSuggestion, suggestionTags } from "../../../src/application/request-suggestion";
import { applySuggestion, carrySuggestion, editDocument } from "../../../src/domain/document";
import { DocumentId, Revision, type Document, type Suggestion } from "../../../src/domain/model";
import { decodeSuggestionRequest } from "../../../src/domain/request";
import { checkDraft, type Expectations } from "./check-draft";

/** An eval fixture: one request, and what its output must keep, by quality dimension. */
export interface EvalFixture {
  readonly request: GenerateRequest;
  readonly expectations: { readonly instruction: Expectations; readonly facts: readonly string[]; readonly factSignals?: readonly string[]; readonly markdown: Expectations };
  /** A command the demo has no rule for: the case runs only with --live. */
  readonly needsModel?: true;
}

const markdownCodes = new Set(["unbalanced-fence", "block-shape", "bullet-count", "missing-code-block", "lost-detail", "missing-emphasis", "link-destination"]);

/** Failure codes per dimension; an empty list passes. A schema-valid draft alone passes none of them. */
export function scoreEval({ request, expectations }: EvalFixture, { replacement, rationale }: Draft) {
  // With no original passage, facts may come from the idea or its context.
  const source = request.target.emptyLine ? `${request.instruction}\n${request.markdown}` : request.original;
  const known = new Set(`${source}\n${request.history.at(-1)?.replacement ?? ""}`.match(/\d+/g));
  // A fact of lower-case words may open a sentence or a list item; names, dates, figures and code match exactly.
  const has = (fact: string) => /^[\p{Ll} ]+$/u.test(fact) ? replacement.toLowerCase().includes(fact) : replacement.includes(fact);
  const lostFact = expectations.facts.some(fact => !has(fact)) || expectations.factSignals?.some(signal => !new RegExp(signal, "iu").test(replacement));
  return {
    // The one-sentence rationale is a format rule the contract fixtures check; the segmenter also splits "Dr. Ana".
    instruction: checkDraft(request, { replacement, rationale }, expectations.instruction).filter(code => code !== "unbalanced-fence" && code !== "rationale-sentences"),
    // A numbered list's markers count its steps; they are not figures.
    facts: [...lostFact ? ["lost-fact"] : [],
      ...replacement.replace(/^\s*\d+[.)](?=\s)/gm, "").match(/\d+/g)?.some(number => !known.has(number)) ? ["new-number"] : []],
    markdown: checkDraft(request, { replacement, rationale }, expectations.markdown).filter(code => markdownCodes.has(code)),
  };
}

/** What a writer asks of a passage: its own checks, and facts or Markdown shape that differ from the passage's (null drops one). */
export type WritingAsk = Expectations & {
  readonly facts?: readonly string[];
  readonly factSignals?: readonly string[];
  readonly markdown?: Readonly<Record<string, unknown>>;
  /** A tone: it must read differently from the original, from Improve and from the passage's other tones. */
  readonly distinct?: boolean;
};

/** A writing-set passage: one document and target, what a writer would ask of it, and refinement chains run in order. */
export interface WritingPassage {
  readonly request: Omit<GenerateRequest, "instruction" | "history">;
  readonly expectations: Omit<EvalFixture["expectations"], "instruction"> & { readonly instruction: Expectations };
  readonly asks: Readonly<Record<string, WritingAsk>>;
  readonly chains?: ReadonlyArray<ReadonlyArray<WritingAsk & { readonly instruction: string }>>;
}

/** One ask of a passage as an eval case: the passage's checks with the ask's on top. */
export function writingFixture({ request, expectations }: WritingPassage, instruction: string, ask: WritingAsk, history: GenerateRequest["history"]): EvalFixture {
  const { facts = expectations.facts, factSignals = expectations.factSignals, markdown = {}, ...checks } = ask;
  return {
    request: { ...request, instruction, history },
    expectations: {
      instruction: { ...expectations.instruction, ...checks }, facts, ...(factSignals ? { factSignals } : {}),
      markdown: Object.fromEntries(Object.entries({ ...expectations.markdown, ...markdown }).filter(([, value]) => value !== null)),
    },
  };
}

/** How many words two texts do not share in order: the words of each outside their longest common sequence. */
export function wordsApart(a: string, b: string) {
  const x = a.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [], y = b.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  let row = new Array<number>(y.length + 1).fill(0);
  for (const word of x) {
    const next = [0];
    for (let j = 0; j < y.length; j++) next.push(word === y[j] ? row[j]! + 1 : Math.max(row[j + 1]!, next[j]!));
    row = next;
  }
  return x.length + y.length - 2 * row[y.length]!;
}

/**
 * A tone must read differently from the original, from Improve and from every other tone: by a tenth of the passage's
 * words, and at least three. `drafts` maps each ask to its replacement; a missing draft is too close.
 */
export function tonesApart({ request, asks }: WritingPassage, drafts: ReadonlyMap<string, string | undefined>) {
  const tones = Object.keys(asks).filter(instruction => asks[instruction]!.distinct);
  const min = Math.max(3, Math.ceil(wordsApart(request.original, "") / 10));
  const text = (key: string) => key === "original" ? request.original : drafts.get(key);
  // Improve is compared when it answered; its own failure is its own case's.
  const others = (i: number) => ["original", ...drafts.get("/improve") !== undefined ? ["/improve"] : [], ...tones.slice(i + 1)];
  const pairs = tones.flatMap((tone, i) => others(i).map(other => {
    const a = text(tone), b = text(other);
    return { pair: `${tone}~${other}`, words: a === undefined || b === undefined ? null : wordsApart(a, b) };
  }));
  return { min, pairs, close: pairs.filter(({ words }) => words === null || words < min) };
}

export interface CaseRun {
  /** "success", or the typed failure's tag. */
  readonly outcome: string;
  readonly usage: Usage;
  readonly latencyMs: number;
  readonly scope: "selection" | "document";
  readonly action: "generate" | "refine";
  /** The delivered draft, including the original returned as no change; absent when generation failed. */
  readonly draft?: Draft;
  /** Failed hard checks; these fail a case whatever it cost. */
  readonly hard: readonly string[];
}

const documentId = DocumentId.make("6f1c0f9e-0d1b-4f43-9a51-2f8f4f6d8a11");
const same = (a: Document, b: Document) => a.id === b.id && a.revision === b.revision && a.markdown === b.markdown;

/** The hard checks on a suggestion, returning the codes that failed. */
export function hardChecks(stored: Document, suggestion: Suggestion, repository: typeof DocumentRepository.Service, target = suggestion.target) {
  return Effect.gen(function*() {
    const failures: string[] = [];
    const { from, to } = target;
    if (suggestion.target.from !== from || suggestion.target.to !== to || suggestion.target.emptyLine !== target.emptyLine) failures.push("different-target");
    const expected = stored.markdown.slice(0, from) + suggestion.replacement + stored.markdown.slice(to);
    // The domain's apply replaces the target and leaves every byte outside it unchanged.
    const applied = yield* Effect.result(applySuggestion(stored, suggestion));
    if (Result.isFailure(applied) || applied.success.markdown !== expected) failures.push("apply-outside-target");
    // An edit inside the passage, at a new revision: neither applying nor carrying the suggestion onto the edited passage is allowed.
    const middle = from + Math.ceil((to - from) / 2);
    const edited = editDocument(stored, `${stored.markdown.slice(0, middle)}¶${stored.markdown.slice(middle)}`);
    for (const attempt of [Effect.asVoid(applySuggestion(edited, suggestion)), Effect.asVoid(carrySuggestion(suggestion, edited, { ...target, to: to + 1 }))]) {
      const stale = yield* Effect.result(attempt);
      if (Result.isSuccess(stale) || stale.failure._tag !== "StaleSuggestion") failures.push("stale-applied");
    }
    // Accept is what changes the stored document: one revision, exactly the applied text.
    const accepted = yield* Effect.result(acceptSuggestion(stored, suggestion).pipe(Effect.provideService(DocumentRepository, repository)));
    const now = yield* Effect.orDie(repository.get(stored.id));
    if (Result.isFailure(accepted) || now.revision !== stored.revision + 1 || now.markdown !== expected) failures.push("accept");
    return failures;
  });
}

/** Runs one request through the use case on the provided generator, then the hard checks on what it returned. */
export function evaluateCase(request: GenerateRequest) {
  return Effect.gen(function*() {
    const repository = makeInMemoryRepository();
    const stored = yield* Effect.orDie(repository.create({ id: documentId, revision: Revision.make(1), markdown: request.markdown }));
    const { markdown, target, instruction, history, focus } = request;
    const body = { documentId, baseRevision: stored.revision, markdown, target, instruction, history, ...(focus === undefined ? {} : { focus }) };
    const tags = suggestionTags(yield* Effect.orDie(decodeSuggestionRequest(body)));
    const started = yield* Clock.monotonicTimeNanos;
    // The request is given the store, so a use case that ever wrote to it would fail the check below.
    const { outcome, usage } = yield* Effect.orDie(requestSuggestion(body).pipe(Effect.provideService(DocumentRepository, repository)));
    const latencyMs = Math.round(Number((yield* Clock.monotonicTimeNanos) - started) / 1e6);
    // Requesting a suggestion leaves the stored document's text and revision alone.
    const hard = same(yield* Effect.orDie(repository.get(documentId)), stored) ? [] : ["stored-before-accept"];
    if (Result.isSuccess(outcome)) hard.push(...yield* hardChecks(stored, outcome.success, repository, target));
    const draft = Result.isSuccess(outcome) ? { replacement: outcome.success.replacement, rationale: outcome.success.rationale }
      : outcome.failure._tag === "NoChangeSuggested" ? { replacement: request.original, rationale: outcome.failure.rationale } : undefined;
    return { outcome: Result.isSuccess(outcome) ? "success" : outcome.failure._tag, usage, latencyMs, ...tags, ...(draft ? { draft } : {}), hard } satisfies CaseRun;
  });
}
