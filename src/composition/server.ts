import "server-only";
import { Struct } from "effect";
import { makeSuggestionHandler } from "../adapters/inbound/http/handler";
import { ClaudeSuggestionGenerator } from "../adapters/outbound/suggestion/claude";
import { FakeSuggestionGenerator } from "../adapters/outbound/suggestion/fake";
import { OpenRouterSuggestionGenerator } from "../adapters/outbound/suggestion/openrouter";

const providers = { fake: FakeSuggestionGenerator, openrouter: OpenRouterSuggestionGenerator, claude: ClaudeSuggestionGenerator };
const names = Struct.keys(providers);

// Never send an unrecognised environment value to the provider badge.
export function getProviderName() {
  const configured = (process.env.SUGGESTION_PROVIDER ?? "fake").trim().toLowerCase();
  return names.find((name) => name === configured) ?? null;
}

export const postSuggestion = makeSuggestionHandler(() => {
  const name = getProviderName();
  if (name !== null) return { name, layer: providers[name] };
  return { _tag: "GeneratorMisconfigured", message: `Accepted providers: ${names.join(", ")}.` };
});
