import { Effect, Result } from "effect";
import { GeneratorMisconfigured, InvalidGeneratorOutput, InvalidRequest, NoChangeSuggested } from "../domain/errors";
import { replacementLimit } from "../domain/limits";
import { SuggestionId, type Suggestion } from "../domain/model";
import { decodeSuggestionRequest, type SuggestionRequest } from "../domain/request";
import { SuggestionGenerator } from "./ports/suggestion-generator";

export const listModels = Effect.gen(function*() {
  const generator = yield* SuggestionGenerator;
  return yield* (generator.models ?? Effect.fail(new GeneratorMisconfigured()));
});

/** Returns the outcome with what it cost. Validate any model choice before generating. */
export function requestSuggestion(input: unknown) {
  return Effect.gen(function*() {
    const { documentId, baseRevision, ...request } = yield* decodeSuggestionRequest(input);
    const { markdown, target, instruction, history } = request;
    if (request.model !== undefined && !(yield* listModels).includes(request.model)) return yield* new InvalidRequest({ field: "model" });
    const original = markdown.slice(target.from, target.to);
    // Nothing that can throw runs after a paid call, so its usage is never lost.
    // Not SecureRandom, which makes document ids: a suggestion id is never stored, so no caller has to provide it.
    const id = SuggestionId.make(crypto.randomUUID());
    const generator = yield* SuggestionGenerator;
    const { draft, usage } = yield* generator.generate({ ...request, original });
    const outcome = Result.flatMap(draft, ({ replacement, rationale }): Result.Result<Suggestion, NoChangeSuggested | InvalidGeneratorOutput> => {
      if (replacement.length > replacementLimit(markdown.length, original.length, target.emptyLine)) return Result.fail(new InvalidGeneratorOutput());
      if (replacement === original || (target.emptyLine && /^(?:\s|&nbsp;)*$/.test(replacement))) return Result.fail(new NoChangeSuggested({ rationale }));
      return Result.succeed({ id, documentId, baseRevision, target, original, replacement, rationale, model: usage.model, instruction, history });
    });
    return { outcome, usage };
  });
}

/** Usage tags: the whole document (apart from surrounding whitespace) or a selection, which includes the cursor's block. */
export function suggestionTags({ markdown, target, history }: SuggestionRequest) {
  const outside = /\S/.test(markdown.slice(0, target.from)) || /\S/.test(markdown.slice(target.to));
  return { scope: outside ? "selection" : "document", action: history.length ? "refine" : "generate" } as const;
}
