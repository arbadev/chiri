import { Effect } from "effect";
import { NoChangeSuggested } from "../domain/errors";
import { SuggestionId, type Suggestion } from "../domain/model";
import { decodeSuggestionRequest } from "../domain/request";
import { SuggestionGenerator } from "./ports/suggestion-generator";

export function requestSuggestion(input: unknown) {
  return Effect.gen(function*() {
    const { documentId, baseRevision, markdown, target, instruction, history } = yield* decodeSuggestionRequest(input);
    const original = markdown.slice(target.from, target.to);
    const generator = yield* SuggestionGenerator;
    const { replacement, rationale } = yield* generator.generate({ markdown, target, original, instruction, history });
    if (replacement === original) return yield* new NoChangeSuggested({ rationale });
    return { id: SuggestionId.make(crypto.randomUUID()), documentId, baseRevision, target,
      original, replacement, rationale, instruction, history } satisfies Suggestion;
  });
}
