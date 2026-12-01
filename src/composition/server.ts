import "server-only";
import { Struct } from "effect";
import { makeSuggestionHandler } from "../adapters/inbound/http/handler";
import { FakeSuggestionGenerator } from "../adapters/outbound/suggestion/fake";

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
  return { _tag: "GeneratorMisconfigured", message: `Accepted providers: ${names.join(", ")}.` };
});
