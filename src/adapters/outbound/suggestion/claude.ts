import Anthropic from "@anthropic-ai/sdk";
import { Config, ConfigProvider, Effect, Layer, Redacted, Schema } from "effect";
import { SuggestionGenerator, type GenerateRequest } from "../../../application/ports/suggestion-generator";
import {
  GeneratorMisconfigured, GeneratorRateLimited, GeneratorRefused, GeneratorUnavailable, InvalidGeneratorOutput,
} from "../../../domain/errors";
import { decodeDraft, suggestionDraftJsonSchema, type SuggestionDraft } from "./draft";
import { buildPrompt } from "./prompt";

export const defaultClaudeModel = "claude-opus-5-5";
const settings = Config.all({
  key: Config.schema(Schema.Redacted(Schema.String.check(Schema.isPattern(/^\S+$/))), "ANTHROPIC_API_KEY"),
  model: Config.schema(Schema.NonEmptyString, "CLAUDE_MODEL").pipe(Config.withDefault(defaultClaudeModel)),
  effort: Config.schema(Schema.Literals(["low", "medium", "high", "xhigh", "max"]), "CLAUDE_EFFORT").pipe(Config.withDefault("low")),
  fallback: Config.schema(Schema.Literals(["default", "off"]), "CLAUDE_REFUSAL_FALLBACK").pipe(Config.withDefault("default")),
  timeout: Config.schema(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2_147_483_647 })), "CLAUDE_TIMEOUT_MS").pipe(Config.withDefault(60_000)),
});

function requestFailure(cause: unknown) {
  if (cause instanceof Anthropic.AuthenticationError || cause instanceof Anthropic.PermissionDeniedError ||
      cause instanceof Anthropic.NotFoundError || cause instanceof Anthropic.BadRequestError) return new GeneratorMisconfigured();
  if (cause instanceof Anthropic.RateLimitError) return new GeneratorRateLimited();
  if (cause instanceof SyntaxError) return new InvalidGeneratorOutput();
  return new GeneratorUnavailable();
}

function readDraft(message: Anthropic.Message | Anthropic.Beta.BetaMessage): Effect.Effect<SuggestionDraft, InvalidGeneratorOutput | GeneratorRefused> {
  if (message?.stop_reason === "refusal") return Effect.fail(new GeneratorRefused());
  if (message?.stop_reason !== "end_turn" || !Array.isArray(message.content)) return Effect.fail(new InvalidGeneratorOutput());
  const blocks = message.content.filter(block => block?.type === "text");
  if (!blocks.every(block => typeof block.text === "string")) return Effect.fail(new InvalidGeneratorOutput());
  return decodeDraft(blocks.map(block => block.text).join(""));
}

const hasTokenCounts = Schema.is(Schema.Struct({ input_tokens: Schema.Natural, output_tokens: Schema.Natural }));

/** Keep the serving model and usage even if the paid response refused or its draft was invalid. */
export function callClaude(request: GenerateRequest, fetch: typeof globalThis.fetch = globalThis.fetch) {
  return Effect.gen(function*() {
    // fromEnv treats an empty string as absent; workspace must distinguish those cases.
    const workspace = process.env.ANTHROPIC_WORKSPACE_ID;
    if (workspace !== undefined && !/^\S+$/.test(workspace)) return yield* Effect.fail(new GeneratorMisconfigured());
    const { key, model, effort, fallback, timeout } = yield* settings.parse(ConfigProvider.fromEnv()).pipe(
      Effect.mapError(() => new GeneratorMisconfigured()),
    );
    const { system, user } = buildPrompt(request);
    // The SDK timer stops at response headers; the same deadline must cover the JSON body too.
    const message = yield* Effect.tryPromise({
      try: async (signal) => {
        const client = new Anthropic({
          apiKey: Redacted.value(key), baseURL: "https://api.anthropic.com", fetch, fetchOptions: { redirect: "error" },
          defaultHeaders: workspace ? { "anthropic-workspace-id": workspace } : undefined,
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
    const draft = yield* Effect.result(readDraft(message));
    const usage = message?.usage;
    return {
      draft, model: message?.model,
      usage: hasTokenCounts(usage) ? { input_tokens: usage.input_tokens, output_tokens: usage.output_tokens } : null,
    };
  });
}

export function makeClaudeGenerator(fetch?: typeof globalThis.fetch): typeof SuggestionGenerator.Service {
  return { generate: request => callClaude(request, fetch).pipe(Effect.flatMap(({ draft }) => Effect.fromResult(draft))) };
}

export const ClaudeSuggestionGenerator = Layer.succeed(SuggestionGenerator, makeClaudeGenerator());
