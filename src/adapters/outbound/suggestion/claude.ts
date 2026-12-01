import Anthropic from "@anthropic-ai/sdk";
import { Config, ConfigProvider, Effect, Layer, Option, Redacted, Schema } from "effect";
import { SuggestionGenerator, type GenerateRequest } from "../../../application/ports/suggestion-generator";
import {
  GeneratorMisconfigured, GeneratorRateLimited, GeneratorRefused, GeneratorUnavailable, InvalidGeneratorOutput,
} from "../../../domain/errors";
import { decodeDraft, suggestionDraftJsonSchema, type SuggestionDraft } from "./draft";
import { buildPrompt } from "./prompt";

const settings = Config.all({
  key: Config.schema(Schema.Redacted(Schema.String.check(Schema.isPattern(/^\S+$/))), "ANTHROPIC_API_KEY"),
  workspace: Config.schema(Schema.String.check(Schema.isPattern(/^[!-~]+$/)), "ANTHROPIC_WORKSPACE_ID").pipe(Config.option),
  model: Config.schema(Schema.NonEmptyString, "CLAUDE_MODEL").pipe(Config.withDefault("claude-opus-5-5")),
  effort: Config.schema(Schema.Literals(["low", "medium", "high", "xhigh", "max"]), "CLAUDE_EFFORT").pipe(Config.withDefault("low")),
  fallback: Config.schema(Schema.Literals(["default", "off"]), "CLAUDE_REFUSAL_FALLBACK").pipe(Config.withDefault("default")),
});

function requestFailure(cause: unknown) {
  if (cause instanceof Anthropic.AuthenticationError || cause instanceof Anthropic.PermissionDeniedError ||
      cause instanceof Anthropic.NotFoundError || cause instanceof Anthropic.BadRequestError || cause instanceof Anthropic.PaymentRequiredError) return new GeneratorMisconfigured();
  if (cause instanceof Anthropic.RateLimitError) return new GeneratorRateLimited();
  if (cause instanceof SyntaxError) return new InvalidGeneratorOutput();
  return new GeneratorUnavailable();
}

function readDraft(message: Anthropic.Message | Anthropic.Beta.BetaMessage, privateField: (field: string) => boolean): Effect.Effect<SuggestionDraft, InvalidGeneratorOutput | GeneratorRefused> {
  if (message?.stop_reason === "refusal") return Effect.fail(new GeneratorRefused());
  if (message?.stop_reason !== "end_turn" || !Array.isArray(message.content)) return Effect.fail(new InvalidGeneratorOutput());
  const blocks = message.content.filter(block => block?.type === "text");
  if (!blocks.every(block => typeof block.text === "string")) return Effect.fail(new InvalidGeneratorOutput());
  return decodeDraft(blocks.map(block => block.text).join(""), privateField);
}

const hasTokenCounts = Schema.is(Schema.Struct({ input_tokens: Schema.Natural, output_tokens: Schema.Natural }));

function totalUsage(usage: unknown) {
  // A fallback's serving attempt occurs in both places. Never add the top level to the iterations.
  const counts = usage && typeof usage === "object" && "iterations" in usage && usage.iterations != null ? usage.iterations : [usage];
  if (!Array.isArray(counts) || !counts.length || !counts.every(hasTokenCounts)) return null;
  return counts.reduce((sum, row) => ({ input_tokens: sum.input_tokens + row.input_tokens,
    output_tokens: sum.output_tokens + row.output_tokens }), { input_tokens: 0, output_tokens: 0 });
}

/** Keep the serving model and usage even if the paid response refused or its draft was invalid. */
export function callClaude(request: GenerateRequest, fetch: typeof globalThis.fetch = globalThis.fetch, privateField?: (field: string) => boolean, timeout = 60_000) {
  return Effect.gen(function*() {
    const { key, workspace, model, effort, fallback } = yield* settings.parse(ConfigProvider.fromEnv()).pipe(
      Effect.mapError(() => new GeneratorMisconfigured()),
    );
    const { system, user } = buildPrompt(request);
    const apiKey = Redacted.value(key);
    // The SDK timer stops at response headers; the same deadline must cover the JSON body too.
    const message = yield* Effect.tryPromise({
      try: async (signal) => {
        const client = new Anthropic({
          apiKey, baseURL: "https://api.anthropic.com", fetch, fetchOptions: { redirect: "error" },
          defaultHeaders: Option.isSome(workspace) ? { "anthropic-workspace-id": workspace.value } : undefined,
          maxRetries: 0, timeout, logLevel: "off", openTelemetry: false,
        });
        const body = {
          model, max_tokens: 16_000, system, messages: [{ role: "user" as const, content: user }],
          output_config: { effort, format: { type: "json_schema" as const, schema: suggestionDraftJsonSchema } },
        };
        return fallback === "off" ? await client.messages.create(body, { signal }) : await client.beta.messages.create({
          ...body, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        }, { signal });
      },
      catch: requestFailure,
    }).pipe(Effect.timeoutOrElse({ duration: timeout, orElse: () => Effect.fail(new GeneratorUnavailable()) }));
    const draft = yield* Effect.result(readDraft(message, field =>
      privateField?.(field) || field.includes(apiKey) || (Option.isSome(workspace) && field.includes(workspace.value))));
    return { draft, model: message?.model, usage: totalUsage(message?.usage) };
  });
}

export function makeClaudeGenerator(fetch?: typeof globalThis.fetch, timeout?: number): typeof SuggestionGenerator.Service {
  return { generate: request => callClaude(request, fetch, undefined, timeout).pipe(Effect.flatMap(({ draft }) => Effect.fromResult(draft))) };
}

export const ClaudeSuggestionGenerator = Layer.succeed(SuggestionGenerator, makeClaudeGenerator());
