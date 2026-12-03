import "server-only";
import { Effect, Struct } from "effect";
import { serverCollaborationRelay } from "../adapters/inbound/http/collaboration";
import { makeDocumentHandlers } from "../adapters/inbound/http/documents";
import { connectDocuments } from "../adapters/outbound/document/postgres";
import type { DocumentRepository } from "../application/ports/document-repository";
import { RepositoryError } from "../domain/errors";
import { makeModelsHandler, makeSuggestionHandler } from "../adapters/inbound/http/handler";
import { ClaudeSuggestionGenerator } from "../adapters/outbound/suggestion/claude";
import { FakeSuggestionGenerator } from "../adapters/outbound/suggestion/fake";
import { OpenRouterSuggestionGenerator } from "../adapters/outbound/suggestion/openrouter";

export const { get: getCollaboration, post: postCollaboration } = serverCollaborationRelay();
export const usesSharedDocuments = () => Boolean(process.env.DATABASE_URL);

// Instrumentation and route bundles share one pool per server process, including during dev hot reloads.
const server = globalThis as typeof globalThis & { chiriDocuments?: Promise<typeof DocumentRepository.Service> };
const repository = Effect.tryPromise({
  try: () => {
    const url = process.env.DATABASE_URL;
    if (!url) throw new RepositoryError();
    return server.chiriDocuments ??= Effect.runPromise(connectDocuments(url)).catch(() => {
      delete server.chiriDocuments;
      throw new RepositoryError();
    });
  }, catch: () => new RepositoryError(),
});
export async function startDocumentStorage() {
  if (usesSharedDocuments()) await Effect.runPromise(repository);
}
export const { list: listDocuments, get: getDocument, create: postDocument, save: putDocument } = makeDocumentHandlers(repository);

const providers = { fake: FakeSuggestionGenerator, openrouter: OpenRouterSuggestionGenerator, claude: ClaudeSuggestionGenerator };
const names = Struct.keys(providers);

// Never send an unrecognised environment value to the provider badge.
export function getProviderName() {
  const configured = (process.env.SUGGESTION_PROVIDER ?? "fake").trim().toLowerCase();
  return names.find((name) => name === configured) ?? null;
}

function generator() {
  const name = getProviderName();
  if (name !== null) return { name, label: { fake: "Demo mode", openrouter: "OpenRouter", claude: "Claude" }[name], layer: providers[name] };
  return { _tag: "GeneratorMisconfigured" as const, message: `Accepted providers: ${names.join(", ")}.` };
}

export const postSuggestion = makeSuggestionHandler(generator);
export const getModels = makeModelsHandler(generator);
