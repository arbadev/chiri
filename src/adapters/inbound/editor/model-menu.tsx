import { useEffect, useState } from "react";
import styles from "./editor-surface.module.css";
import { Menu } from "./menu";
import { chooseModel, currentModel, offeredModels } from "./suggestion/client";

export function ModelMenu({ label }: { label: string }) {
  const [offers, setOffers] = useState<Awaited<ReturnType<typeof offeredModels>>>();
  const [selected, setSelected] = useState<string>();
  useEffect(() => {
    let here = true;
    void offeredModels().then(models => { if (here) { setOffers(models); setSelected(currentModel()); } });
    return () => { here = false; };
  }, []);
  if (!offers || offers.models.length < 2) return <span className={`caption ${styles.provider}`}>{label}</span>;
  const current = offers.models.find(m => m.id === selected) ?? offers.models[0];
  return <Menu label={current.name} className={styles.provider!}>
    <fieldset aria-label={offers.provider} onKeyDown={event => { if (event.repeat && event.key.startsWith("Arrow")) event.preventDefault(); }}>
      {offers.models.map(({ id, name }) => <label key={id}>{name}
        <input type="radio" name="model" value={id} checked={id === current.id} onChange={() => { chooseModel(id); setSelected(id); }} />
      </label>)}
    </fieldset>
  </Menu>;
}
