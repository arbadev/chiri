import { useId, useState, useSyncExternalStore } from "react";
import { copy } from "./copy";
import styles from "./editor-surface.module.css";
import { Menu } from "./menu";
import { chooseModel, displayModelName, modelChoice, watchModels } from "./suggestion/client";

// README's OpenRouter trial, not a ranking of the configured list or a promise about its settings.
const notes = new Map([
  ["openai/gpt-6-luna", copy["model.note.luna"]],
  ["anthropic/claude-haiku-5.5", copy["model.note.haiku"]],
  ["deepseek/deepseek-v4.1-flash", copy["model.note.deepseek"]],
  ["openai/gpt-6.1-terra", copy["model.note.terra"]],
  ["anthropic/claude-sonnet-5.5", copy["model.note.sonnet"]],
  ["mistralai/mistral-small-2603", copy["model.note.mistral"]],
]);

export function ModelMenu({ label }: { label: string }) {
  const choice = useSyncExternalStore(watchModels, modelChoice, () => undefined);
  const description = useId();
  const [announced, announce] = useState("");
  if (!choice || choice.offers.models.length < 2) return <span className={`caption ${styles.provider}`}>{label}</span>;
  const { models } = choice.offers;
  const rows = models.map((model, index) => ({
    id: model.id, name: displayModelName(model) ?? copy["model.unnamed"].replace("{number}", String(index + 1)),
  }));
  const current = rows.find(m => m.id === choice.id) ?? rows[0]!;
  return <>
    <Menu label={current.name} className={styles.model!} describedBy={description}>
      <fieldset aria-label={copy["model.label"]} onKeyDown={event => { if (event.repeat && event.key.startsWith("Arrow")) event.preventDefault(); }}>
        {rows.map(({ id, name }, index) => {
          const text = `${description}-${index}`, note = notes.get(id);
          return <label key={id}>
            <span className={styles.modelRow}>
              <span id={text}>{name}</span>
              {note && <small id={`${text}-note`}>{note}</small>}
            </span>
            <input type="radio" name="model" value={id} checked={id === current.id} aria-labelledby={text}
              aria-describedby={note ? `${text}-note` : undefined} onChange={() => {
                chooseModel(id);
                announce(copy["model.chosen"].replace("{model}", () => name));
              }} />
          </label>;
        })}
      </fieldset>
    </Menu>
    <span id={description} className={styles.srOnly}>{copy["model.purpose"]}</span>
    <span role="status" aria-live="polite" aria-atomic="true" className={styles.srOnly}>{announced}</span>
  </>;
}
