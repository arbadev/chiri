import { useLayoutEffect, useSyncExternalStore } from "react";
import { themeKey, themes, type Theme } from "../../../design/themes";
import { copy } from "./copy";
import styles from "./editor-surface.module.css";
import { Menu } from "./menu";

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => void listeners.delete(listener); };
// The <head> script has already applied a remembered choice. From here this tab holds it, with or without storage.
let chosen: Theme = typeof document === "undefined" ? "system" : themes.find(theme => theme === document.documentElement.dataset.theme) ?? "system";

function wear(theme: Theme) {
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

function choose(theme: Theme) {
  chosen = theme;
  const root = document.documentElement;
  // Keys and fields ease their own colours. A new palette has to land on all of them at once, with the page.
  root.style.setProperty("--duration-fast", "0ms");
  wear(theme);
  void root.offsetHeight;
  root.style.removeProperty("--duration-fast");
  try { localStorage.setItem(themeKey, theme); } catch { /* Kept for this visit; the next one starts from the system look. */ }
  listeners.forEach(listener => listener());
}

export function ThemeMenu() {
  const theme = useSyncExternalStore(subscribe, () => chosen, () => "system");
  // If React ever renders <html> afresh, it drops the attribute the head script set: put the choice back before paint.
  useLayoutEffect(() => wear(chosen), []);
  return <Menu label={copy["theme.label"]} className={styles.theme!}>
    {/* A held arrow would flash the whole page between light and dark: one step per press. */}
    <fieldset aria-label={copy["theme.label"]} onKeyDown={event => { if (event.repeat && event.key.startsWith("Arrow")) event.preventDefault(); }}>
      {themes.map(id => <label key={id}>
        <span className={styles.swatch} data-theme={id} aria-hidden="true" />
        {copy[`theme.${id}`]}
        <input type="radio" name="theme" value={id} checked={id === theme} onChange={() => choose(id)} />
      </label>)}
    </fieldset>
  </Menu>;
}
