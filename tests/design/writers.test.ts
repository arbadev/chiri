import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { themes } from "../../src/design/themes";
import { tones } from "../../src/adapters/inbound/editor/collaboration/writers";

// Another writer's caret, name, selection tint and the hairline under it, measured from the tokens of every theme (SPEC 3.8, 3.9).
const css = readFileSync(new URL("../../src/design/tokens.css", import.meta.url), "utf8");
const shared = css.match(/:root,[^{]*\{([^}]+)\}/)?.[1] ?? "";
// Inside another writer's selection this writer's own selection wash is a share of its usual strength (base.css).
const share = readFileSync(new URL("../../src/design/base.css", import.meta.url), "utf8")
  .match(/\.writer-selection \{\s*--proof-wash: color-mix\(in srgb, var\(--selection-wash\) (\d+)%, transparent\);/)?.[1];
if (!share) throw new Error("Missing the own selection's share inside another writer's selection in base.css");

function luminance(hex: string) {
  const channel = (offset: number) => {
    const srgb = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}
const ratio = (x: string, y: string) => {
  const a = luminance(x), b = luminance(y);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};
// A translucent #rrggbbaa painted over an opaque ground, at a share of its own opacity.
const over = (ground: string, wash: string, strength = 1) => {
  const alpha = Number.parseInt(wash.slice(6), 16) / 255 * strength;
  return [0, 2, 4].map(i => Math.round(Number.parseInt(wash.slice(i, i + 2), 16) * alpha + Number.parseInt(ground.slice(i, i + 2), 16) * (1 - alpha))
    .toString(16).padStart(2, "0")).join("") + "ff";
};

for (const theme of themes.filter(theme => theme !== "system")) {
  it(`${theme}: another writer's caret, name and selection meet the floors`, () => {
    const side = ["paper", "slate"].indexOf(theme);
    const declarations = side < 0 ? css.match(new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([^}]+)\\}`))?.[1] ?? "" : shared;
    const token = (name: string, digits = 6) => {
      const colour = `#([0-9a-f]{${digits}})`;
      const value = side < 0 ? colour : `light-dark\\(${colour},\\s*${colour}\\)`;
      const hex = declarations.match(new RegExp(`--${name}:\\s*${value};`, "i"))?.[1 + Math.max(side, 0)];
      if (!hex) throw new Error(`Missing sRGB token --${name} in ${theme}`);
      return hex;
    };
    const paper = token("surface"), selection = token("selection-wash", 8), rows = [];
    for (const writer of tones) {
      const ink = token(`writer-${writer}`), wash = token(`writer-${writer}-wash`, 8), tinted = over(paper, wash);
      rows.push(
        { writer, pair: "name and caret on the paper", minimum: 4.5, ratio: ratio(ink, paper) },
        { writer, pair: "flag text on writer ink", minimum: 4.5, ratio: ratio(paper, ink) },
        { writer, pair: "roster name on the raised paper", minimum: 4.5, ratio: ratio(ink, token("surface-raised")) },
        { writer, pair: "caret on a marked passage", minimum: 3, ratio: ratio(ink, token("diff-target-bg")) },
        { writer, pair: "caret on an insertion", minimum: 3, ratio: ratio(ink, token("diff-insert-bg")) },
        { writer, pair: "caret on a deletion", minimum: 3, ratio: ratio(ink, token("diff-delete-bg")) },
        { writer, pair: "hairline under the tint", minimum: 3, ratio: ratio(ink, tinted) },
        { writer, pair: "body text on the tint", minimum: 7, ratio: ratio(token("text"), tinted) },
        { writer, pair: "body text on the tint over a marked passage", minimum: 7, ratio: ratio(token("text"), over(token("diff-target-bg"), wash)) },
        { writer, pair: "text under this writer's own selection on the tint", minimum: 4.5, ratio: ratio(token("text"), over(tinted, selection, Number(share) / 100)) },
        // design.md's Pen row: three fifths of the selection wash, at least 1.8:1 against the tint.
        { writer, pair: "this writer's own selection against the tint", minimum: 1.8, ratio: ratio(over(tinted, selection, Number(share) / 100), tinted) },
        // A wash, like a proof mark's; the hairline under it carries the selection's extent without colour. Struck and inserted
        // words keep their own wash under it (base.css; tests/design/writer-marks.test.ts), so their floors stay contrast.test.ts's.
        { writer, pair: "tint against the paper", minimum: 1.2, ratio: ratio(tinted, paper) },
      );
    }
    console.table(rows.map(row => ({ ...row, ratio: row.ratio.toFixed(2) })));
    for (const row of rows) expect(row.ratio, `${row.writer}: ${row.pair}`).toBeGreaterThanOrEqual(row.minimum);
    expect(new Set(tones.map(tone => token(`writer-${tone}`))).size).toBeGreaterThanOrEqual(6);
  });
}
