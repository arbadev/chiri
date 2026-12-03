import { Context, type Effect, type Result } from "effect";
import type { GeneratorMisconfigured, SuggestionGeneratorError } from "../../domain/errors";
import type { TextRange, Turn } from "../../domain/model";

export type { SuggestionGeneratorError } from "../../domain/errors";

export interface GenerateRequest {
  readonly markdown: string;
  readonly target: TextRange;
  readonly original: string;
  readonly focus?: string;
  readonly model?: string;
  readonly instruction: string;
  readonly history: ReadonlyArray<Turn>;
}

export interface Draft {
  readonly replacement: string;
  readonly rationale: string;
}

/** What one generation consumed, mapped by its adapter. A value the provider did not report is "unavailable", never 0. */
export interface Usage {
  /** The model that served the response, or "unavailable". */
  readonly model: string;
  readonly inputTokens: number | "unavailable";
  readonly outputTokens: number | "unavailable";
  /** Present only when the provider reported prompt-cache tokens. */
  readonly cacheReadTokens?: number;
  readonly cacheWriteTokens?: number;
  readonly cost: { readonly usd: number; readonly source: "reported" | "estimate" } | "unavailable";
}

export const unreportedUsage: Usage = { model: "unavailable", inputTokens: "unavailable", outputTokens: "unavailable", cost: "unavailable" };

/** Every generation reports its usage, including a paid call whose draft then failed. */
export interface Generation {
  readonly draft: Result.Result<Draft, SuggestionGeneratorError>;
  readonly usage: Usage;
}

export class SuggestionGenerator extends Context.Service<SuggestionGenerator, {
  /** Server offers in default-first order. Generate-only consumers such as the eval runner need no catalogue. */
  readonly models?: Effect.Effect<ReadonlyArray<string>, GeneratorMisconfigured>;
  readonly generate: (request: GenerateRequest) => Effect.Effect<Generation>;
}>()("chiri/SuggestionGenerator") {}
