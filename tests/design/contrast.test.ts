import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(new URL("../../src/design/tokens.css", import.meta.url), "utf8");
const pairs = [
  ["text", "surface", 4.5], ["text-muted", "surface", 4.5],
  ["diff-insert-text", "diff-insert-bg", 4.5], ["diff-delete-text", "diff-delete-bg", 4.5],
  ["text", "diff-target-bg", 4.5], ["diff-stale-text", "surface", 4.5],
  ["accent-contrast", "accent", 4.5], ["focus-ring", "surface", 3],
  ["focus-ring", "surface-raised", 3], ["control-border", "surface-raised", 3],
  ["text", "desk", 4.5], ["text", "surface-raised", 4.5], ["accent-contrast", "selection", 4.5],
  ["selection", "surface", 3], ["selection", "surface-raised", 3], ["selection", "desk", 3],
  ["selection", "diff-target-bg", 3], ["selection", "diff-insert-bg", 3], ["selection", "diff-delete-bg", 3],
  ["text-muted", "desk", 4.5], ["text-muted", "surface-raised", 4.5],
  ["text-muted", "diff-insert-bg", 4.5], ["text-muted", "diff-delete-bg", 4.5],
  ["accent", "surface", 4.5], ["accent", "surface-raised", 4.5], ["accent", "diff-target-bg", 4.5],
  ["accent-contrast", "accent-hover", 4.5], ["accent", "desk", 3],
  ["diff-insert-text", "surface", 4.5], ["diff-insert-text", "surface-raised", 4.5],
  ["diff-delete-text", "surface", 4.5], ["diff-delete-text", "surface-raised", 4.5],
  ["diff-stale-text", "surface-raised", 4.5], ["diff-stale-text", "diff-target-bg", 4.5],
  ["danger", "surface", 4.5],
  ["danger", "surface-raised", 4.5], ["warning", "surface-raised", 4.5],
  ["control-border", "surface", 3], ["control-border", "desk", 3],
  ["focus-ring", "desk", 3], ["focus-ring", "diff-target-bg", 3],
  ["focus-ring", "diff-insert-bg", 3], ["focus-ring", "diff-delete-bg", 3],
  ["text-muted", "diff-target-bg", 4.5], ["control-border", "diff-target-bg", 3],
  ["control-border", "diff-insert-bg", 3], ["control-border", "diff-delete-bg", 3],
] as const;

function luminance(hex: string) {
  const channel = (offset: number) => {
    const srgb = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

for (const theme of ["light", "dark"]) {
  it(`${theme}: text and focus contrast`, () => {
    const root = theme === "light" ? /:root\s*\{([^}]+)\}/ : /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{\s*:root\s*\{([^}]+)\}/;
    const declarations = css.match(root)?.[1] ?? "";
    const light = (name: string) => {
      const hex = declarations.match(new RegExp(`--${name}:\\s*#([0-9a-f]{6});`, "i"))?.[1];
      if (!hex) throw new Error(`Missing opaque sRGB token --${name} in ${theme}`);
      return luminance(hex);
    };
    const rows = pairs.map(([ink, ground, minimum]) => {
      const a = light(ink), b = light(ground);
      return { ink, ground, minimum, ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
    });
    console.table(rows.map((row) => ({ ...row, ratio: row.ratio.toFixed(2) })));
    for (const row of rows) expect(row.ratio, `${row.ink} on ${row.ground}`).toBeGreaterThanOrEqual(row.minimum);
  });
}
