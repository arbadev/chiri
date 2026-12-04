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
  const lostFact = expectations.facts.some(fact => !replacement.includes(fact)) || expectations.factSignals?.some(signal => !new RegExp(signal, "iu").test(replacement));
  return {
    // The one-sentence rationale is a format rule the contract fixtures check; the segmenter also splits "Dr. Ana".
    instruction: checkDraft(request, { replacement, rationale }, expectations.instruction).filter(code => code !== "unbalanced-fence" && code !== "rationale-sentences"),
    facts: [...lostFact ? ["lost-fact"] : [],
      ...replacement.match(/\d+/g)?.some(number => !known.has(number)) ? ["new-number"] : []],
    markdown: checkDraft(request, { replacement, rationale }, expectations.markdown).filter(code => markdownCodes.has(code)),
  };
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
