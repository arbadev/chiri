import { Context, type Effect } from "effect";
import type { SuggestionGeneratorError } from "../../domain/errors";
import type { TextRange, Turn } from "../../domain/model";

export type { SuggestionGeneratorError } from "../../domain/errors";

export interface GenerateRequest {
  readonly markdown: string;
  readonly target: TextRange;
  readonly original: string;
  readonly focus?: string;
  readonly instruction: string;
  readonly history: ReadonlyArray<Turn>;
}

export class SuggestionGenerator extends Context.Service<SuggestionGenerator, {
  readonly generate: (request: GenerateRequest) => Effect.Effect<{
    readonly replacement: string; readonly rationale: string;
  }, SuggestionGeneratorError>;
}>()("chiri/SuggestionGenerator") {}
