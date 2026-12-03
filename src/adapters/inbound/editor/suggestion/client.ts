import { Effect, Schema } from "effect";
import {
  GeneratorMisconfigured, GeneratorRateLimited, GeneratorRefused, GeneratorUnavailable, InvalidGeneratorOutput, InvalidRequest, NoChangeSuggested,
  type SuggestionRequestError,
} from "../../../../domain/errors";
import type { Suggestion } from "../../../../domain/model";
import type { SuggestionRequest } from "../../../../domain/request";
import { FailureResponse, ModelsResponse, modelName, SuggestionResponse } from "../../http/contract";

const modelKey = "chiri.model";
let choice: { offers: typeof ModelsResponse.Type; id: string } | undefined;
let loading: Promise<typeof choice> | undefined;
const listeners = new Set<() => void>();

function rememberedModel() {
  try { return localStorage.getItem(modelKey) ?? undefined; } catch { return undefined; }
}
function publish(offers: typeof ModelsResponse.Type, id: string) {
  choice = { offers, id };
  listeners.forEach(notify => notify());
  return choice;
}
function offeredModels() {
  return choice ?? (loading ??= fetch("/api/models", { cache: "no-store", signal: AbortSignal.timeout(5_000) }).then(async response => {
    if (!response.ok) return;
    const offers = Schema.decodeUnknownSync(ModelsResponse)(await response.json());
    if (offers.models[0].id !== offers.default) return;
    const saved = rememberedModel();
    return publish(offers, offers.models.find(m => m.id === saved)?.id ?? offers.default);
  }).catch(() => undefined).finally(() => { loading = undefined; }));
}
export function watchModels(notify: () => void) {
  listeners.add(notify);
  void offeredModels();
  return () => { listeners.delete(notify); };
}
export const modelChoice = () => choice;
export function chooseModel(id: string) {
  if (!choice) return;
  publish(choice.offers, id);
  try { localStorage.setItem(modelKey, id); } catch { /* The choice still holds for this page. */ }
}
export async function requestModel() {
  const id = choice?.id ?? rememberedModel();
  const selection = await offeredModels();
  if (!selection) return id; // Let the server validate the captured id if discovery failed.
  const { models, default: fallback } = selection.offers;
  if (models.length === 1) return undefined;
  return models.some(model => model.id === id) ? id : fallback;
}
export function attributedRationale({ model, rationale }: Suggestion) {
  if (!model || model === "deterministic-fake") return rationale; // Demo already names itself in its reason.
  const name = choice?.offers.models.find(m => m.id === model)?.name ?? modelName(model);
  return `${name} · ${rationale}`;
}

function requestError(error: typeof FailureResponse.Type.error): SuggestionRequestError {
  switch (error._tag) {
    case "InvalidRequest": return new InvalidRequest({
      field: InvalidRequest.fields.field.literals.find(field => `Invalid ${field}.` === error.message) ?? "body",
    });
    case "NoChangeSuggested": return new NoChangeSuggested({ rationale: error.rationale ?? "" });
    case "GeneratorMisconfigured": return new GeneratorMisconfigured();
    case "GeneratorRefused": return new GeneratorRefused();
    case "GeneratorRateLimited": return new GeneratorRateLimited();
    case "InvalidGeneratorOutput": return new InvalidGeneratorOutput();
    case "UnexpectedFailure":
    case "GeneratorUnavailable": return new GeneratorUnavailable();
  }
}

export function postSuggestion(input: SuggestionRequest, signal: AbortSignal) {
  const invalid = () => new InvalidGeneratorOutput();
  return Effect.gen(function*() {
    const response = yield* Effect.tryPromise({
      try: () => fetch("/api/suggestions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal }),
      catch: () => new GeneratorUnavailable(),
    });
    const text = yield* Effect.tryPromise({ try: () => response.text(), catch: () => new GeneratorUnavailable() });
    const badEnvelope = () => response.status === 429 ? new GeneratorRateLimited() : response.status >= 500 ? new GeneratorUnavailable() : invalid();
    const json = yield* Effect.try({ try: (): unknown => JSON.parse(text), catch: badEnvelope });
    if (!response.ok) {
      const { error } = yield* Schema.decodeUnknownEffect(FailureResponse)(json).pipe(Effect.mapError(badEnvelope));
      return yield* Effect.fail(requestError(error));
    }
    const { suggestion } = yield* Schema.decodeUnknownEffect(SuggestionResponse)(json).pipe(Effect.mapError(invalid));
    const { documentId, baseRevision, target, markdown } = input;
    if (suggestion.documentId !== documentId || suggestion.baseRevision !== baseRevision || suggestion.target.from !== target.from ||
        suggestion.target.to !== target.to || suggestion.target.emptyLine !== target.emptyLine || suggestion.original !== markdown.slice(target.from, target.to)) {
      return yield* invalid();
    }
    return suggestion;
  });
}
