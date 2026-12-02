import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { copy } from "../../src/adapters/inbound/editor/copy";
import { themeKey, themeScript, themes } from "../../src/design/themes";

// The script as the page runs it in <head>, against a store that answers, is empty, or refuses.
function firstPaint(stored: string | null | Error) {
  const dataset: { theme?: string } = {};
  const localStorage = { getItem(key: string) { if (stored instanceof Error) throw stored; return key === themeKey ? stored : null; } };
  new Function("localStorage", "document", themeScript)(localStorage, { documentElement: { dataset } });
  return dataset.theme;
}

it("before the first paint, only a remembered and known theme is applied", () => {
  for (const theme of themes) expect(firstPaint(theme)).toBe(theme === "system" ? undefined : theme);
  expect(firstPaint(null)).toBeUndefined();
  expect(firstPaint("sepia")).toBeUndefined();
  expect(firstPaint(new Error("storage is blocked"))).toBeUndefined();
});

it("the choice has its own storage key and every theme has a name", () => {
  expect(themeKey).not.toMatch(/document|pending/);
  expect(themes[0]).toBe("system");
  expect(new Set(themes.map(theme => copy[`theme.${theme}`])).size).toBe(themes.length);
});

it("every named theme declares every colour role of the shared palette, each once", () => {
  const css = readFileSync(new URL("../../src/design/tokens.css", import.meta.url), "utf8");
  const roles = (block: string | undefined) => [...(block ?? "").matchAll(/(--[a-z-]+):/g)].map(match => match[1]).sort();
  const shared = roles(css.match(/:root,[^{]*\{([^}]+)\}/)?.[1]);
  expect(shared.length).toBeGreaterThan(20);
  expect(new Set(shared).size).toBe(shared.length);
  for (const theme of themes.filter(theme => !["system", "paper", "slate"].includes(theme))) {
    expect(roles(css.match(new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([^}]+)\\}`))?.[1]), theme).toEqual(shared);
  }
});
