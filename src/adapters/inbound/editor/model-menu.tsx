import { useSyncExternalStore } from "react";
import styles from "./editor-surface.module.css";
import { Menu } from "./menu";
import { chooseModel, modelChoice, watchModels } from "./suggestion/client";

export function ModelMenu({ label }: { label: string }) {
  const choice = useSyncExternalStore(watchModels, modelChoice, () => undefined);
  if (!choice || choice.offers.models.length < 2) return <span className={`caption ${styles.provider}`}>{label}</span>;
  const { offers, id: selected } = choice;
  const current = offers.models.find(m => m.id === selected) ?? offers.models[0];
  return <Menu label={current.name} className={styles.provider!}>
    <fieldset aria-label={offers.provider} onKeyDown={event => { if (event.repeat && event.key.startsWith("Arrow")) event.preventDefault(); }}>
      {offers.models.map(({ id, name }) => <label key={id}>{name}
        <input type="radio" name="model" value={id} checked={id === current.id} onChange={() => chooseModel(id)} />
      </label>)}
    </fieldset>
  </Menu>;
}
