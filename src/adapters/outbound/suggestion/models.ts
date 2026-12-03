import { Schema } from "effect";
import { ModelId } from "../../../domain/model";

const isModelId = Schema.is(ModelId);
// A model setting is public. Even a syntactically valid id must not publish a misplaced credential.
export function publicModel(id: unknown): id is string {
  return isModelId(id) && ![process.env.OPENROUTER_API_KEY, process.env.ANTHROPIC_API_KEY, process.env.ANTHROPIC_WORKSPACE_ID]
    .some(value => value?.trim() && id.includes(value.trim()));
}
