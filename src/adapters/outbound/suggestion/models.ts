import { Config, ConfigProvider, Effect, Schema } from "effect";
import { ModelId } from "../../../domain/model";

const isModelId = Schema.is(ModelId);
const privateSettings = ["OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "ANTHROPIC_WORKSPACE_ID"];

/** A model id is public even when the provider's own key is missing or different. */
export function publicModel(id: unknown) {
  return Effect.gen(function*() {
    if (!isModelId(id) || /sk-(?:ant-|or-v1-)|sk-[a-z0-9_-]{32,}/i.test(id)) return;
    // Validate against redacted configuration without unwrapping credentials into the list or its diagnostics.
    const unrelated = Schema.Redacted(Schema.String.check(Schema.makeFilter(value => !value.trim() || !id.includes(value.trim()))));
    const settings = privateSettings.map(name => Config.schema(unrelated, name).pipe(Config.option));
    return (yield* Effect.isSuccess(Config.all(settings).parse(ConfigProvider.fromEnv()))) ? id : undefined;
  });
}
