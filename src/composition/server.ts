import "server-only";
import { Effect, Layer, Struct } from "effect";
import { makeSuggestionHandler } from "../adapters/inbound/http/handler";
import { FakeSuggestionGenerator } from "../adapters/outbound/suggestion/fake";
import { SuggestionGenerator } from "../application/ports/suggestion-generator";

const providers = { fake: FakeSuggestionGenerator };
const names = Struct.keys(providers);

// Never send an unrecognised environment value to the provider badge.
export function getProviderName() {
  const configured = process.env.SUGGESTION_PROVIDER ?? "fake";
  return names.find((name) => name === configured) ?? null;
}

export const postSuggestion = makeSuggestionHandler(() => {
  const name = getProviderName();
  if (name !== null) return providers[name];
  return Layer.effect(SuggestionGenerator, Effect.fail({
    _tag: "GeneratorMisconfigured" as const,
    message: `Accepted providers: ${names.join(", ")}.`,
  }));
});
