import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { themes } from "../../src/design/themes";

const css = readFileSync(new URL("../../src/design/tokens.css", import.meta.url), "utf8");
// A field that is off is its paper veiled in ink: the share of --text that base.css mixes into --surface.
const veil = readFileSync(new URL("../../src/design/base.css", import.meta.url), "utf8")
  .match(/input:disabled \{ background: color-mix\(in srgb, var\(--text\) (\d+)%, var\(--surface\)\); \}/)?.[1];
if (!veil) throw new Error("Missing the off field's veil in base.css");
const pairs = [
  ["text", "surface", 4.5], ["text-muted", "surface", 4.5],
  ["diff-insert-text", "diff-insert-bg", 7], ["diff-delete-text", "diff-delete-bg", 7],
  ["diff-insert-bg", "surface", 1.2], ["diff-delete-bg", "surface", 1.2],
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
  // Body text, on the sheet, a slip, a hovered key and a marked passage, and the notices beside it.
  ["text", "surface", 7], ["text", "surface-raised", 7], ["text", "desk", 7], ["text", "diff-target-bg", 7],
  ["diff-stale-text", "surface", 7], ["diff-stale-text", "diff-target-bg", 7], ["warning", "surface", 4.5],
] as const;

function luminance(hex: string) {
  const channel = (offset: number) => {
    const srgb = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

// Paper and Slate share one block of light-dark(Paper, Slate) pairs; every other theme declares its own.
const shared = css.match(/:root,[^{]*\{([^}]+)\}/)?.[1] ?? "";
for (const theme of themes.filter(theme => theme !== "system")) {
  it(`${theme}: text and focus contrast`, () => {
    const side = ["paper", "slate"].indexOf(theme);
    const declarations = side < 0 ? css.match(new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([^}]+)\\}`))?.[1] ?? "" : shared;
    const token = (name: string, digits = 6) => {
      const colour = `#([0-9a-f]{${digits}})`;
      const value = side < 0 ? colour : `light-dark\\(${colour},\\s*${colour}\\)`;
      const hex = declarations.match(new RegExp(`--${name}:\\s*${value};`, "i"))?.[1 + Math.max(side, 0)];
      if (!hex) throw new Error(`Missing sRGB token --${name} in ${theme}`);
      return hex;
    };
    const ratio = (x: string, y: string) => {
      const a = luminance(x), b = luminance(y);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const rows = [];
    for (const [ink, ground, minimum] of pairs) rows.push({ ink, ground, minimum, ratio: ratio(token(ink), token(ground)) });
    const wash = token("selection-wash", 8), alpha = parseInt(wash.slice(6), 16) / 255;
    const select = (base: string, opacity: number, over = wash) => [0, 2, 4].map(i => {
      const top = parseInt(over.slice(i, i + 2), 16), bottom = parseInt(base.slice(i, i + 2), 16);
      return Math.round(top * opacity + bottom * (1 - opacity)).toString(16).padStart(2, "0");
    }).join("");
    for (const ground of ["surface", "surface-raised", "diff-target-bg", "diff-insert-bg", "diff-delete-bg"]) {
      const base = token(ground), proof = ground === "diff-insert-bg" || ground === "diff-delete-bg";
      const blended = select(base, proof ? alpha * 0.2 : alpha);
      if (proof) {
        // Within a selected passage the tracked change must stand apart from the selected paper.
        rows.push({ ink: `selected ${ground}`, ground: "selected paper", minimum: 1.2, ratio: ratio(blended, select(token("surface"), alpha)) });
        rows.push({ ink: `selected ${ground}`, ground: "paper", minimum: 1.2, ratio: ratio(blended, token("surface")) });
        rows.push({ ink: "proof ink", ground: `selected ${ground}`, minimum: 7, ratio: ratio(token(ground.replace("-bg", "-text")), blended) });
      } else rows.push({ ink: "selected range", ground, minimum: 3, ratio: ratio(blended, base) });
      for (const ink of ["text", "diff-insert-text", "diff-delete-text", "diff-stale-text", "accent-hover"]) {
        rows.push({ ink, ground: `wash over ${ground}`, minimum: 4.5, ratio: ratio(token(ink), blended) });
      }
    }
    // Its words and placeholder are muted ink on that veil.
    const veiled = select(token("surface"), Number(veil) / 100, token("text"));
    rows.push({ ink: "text-muted", ground: "veiled field", minimum: 4.5, ratio: ratio(token("text-muted"), veiled) });
    console.table(rows.map((row) => ({ ...row, ratio: row.ratio.toFixed(2) })));
    for (const row of rows) expect(row.ratio, `${row.ink} on ${row.ground}`).toBeGreaterThanOrEqual(row.minimum);
  });
}
