import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { expect, it } from "vitest";

// Another writer's marks as base.css and tokens.css draw them, in a real browser: what the editor's render options produce.
it("another writer's caret takes no room, nothing of theirs moves, and struck words keep their own wash", async () => {
  const css = ["tokens", "base"].map(name => readFileSync(new URL(`../../src/design/${name}.css`, import.meta.url), "utf8")).join("\n");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ reducedMotion: "no-preference" });
    // The editor positions each of its blocks; the name hangs past the end of the one holding the caret.
    await page.setContent(`<style>${css} p { position: relative; inline-size: 24rem; }</style>
      <p id="plain">We are able to make use of the shelf.</p>
      <p id="marked">We are able<span class="writer-caret" data-writer="Green" data-initial="G" data-tone="green" aria-hidden="true" contenteditable="false"></span> to make use of the shelf.</p>
      <p><span class="writer-selection" data-tone="blue" id="tint">able to</span> <del><span class="writer-selection" data-tone="blue" id="struck">make use</span></del></p>
      <p><span class="writer-name" data-tone="blue" id="name">Blue</span></p>`);
    const read = () => page.evaluate(() => {
      const caret = document.querySelector(".writer-caret")!, tint = document.getElementById("tint")!, struck = document.getElementById("struck")!;
      const style = getComputedStyle(caret), label = getComputedStyle(caret, "::after");
      return {
        // The words after the caret start where they would without it.
        advance: (() => {
          const at = (text: Node, offset: number) => { const range = document.createRange(); range.setStart(text, offset); range.setEnd(text, offset + 1); return range.getBoundingClientRect().left; };
          const plain = document.getElementById("plain")!.firstChild!;
          return at(caret.nextSibling!, 0) - at(plain, plain.textContent!.indexOf(" to"));
        })(),
        line: [style.borderInlineStartWidth, style.borderInlineEndWidth, style.marginInlineStart, style.marginInlineEnd],
        // The name starts in the margin past the block's end, on the caret's line.
        margin: (() => {
          const block = document.getElementById("marked")!.getBoundingClientRect(), mark = caret.getBoundingClientRect();
          return { gap: parseFloat(label.insetInlineStart) - block.width, position: label.position, onLine: Math.abs(parseFloat(label.top) - (mark.top - block.top)) <= mark.height };
        })(),
        caret: { colour: style.borderInlineStartColor, select: style.userSelect, pointer: style.pointerEvents },
        label: { content: label.content, colour: label.color },
        tint: { background: getComputedStyle(tint).backgroundColor, hairline: getComputedStyle(tint).borderBlockEnd },
        struck: { background: getComputedStyle(struck).backgroundColor, hairline: getComputedStyle(struck).borderBlockEnd },
        name: getComputedStyle(document.getElementById("name")!).color,
        // The struck words' own arrival (ink-in) is the proof mark's, not the other writer's.
        animations: document.getAnimations().filter(animation => (animation.effect as KeyframeEffect).target?.matches(".writer-caret, .writer-selection, .writer-name")).length,
        moving: [caret, tint, struck, document.getElementById("name")!].flatMap(el => [getComputedStyle(el).animationName, getComputedStyle(el).transitionDuration])
          .concat(label.animationName, label.transitionDuration),
      };
    });
    for (const motion of ["no-preference", "reduce"] as const) {
      await page.emulateMedia({ reducedMotion: motion });
      const marks = await read();
      expect(Math.abs(marks.advance), `${motion}: the next word moved`).toBeLessThan(0.1); // Text shaping across the caret can differ by 1/64 px.
      expect(marks.line).toEqual(["1px", "1px", "-1px", "-1px"]);
      expect(marks.margin).toEqual({ gap: 8, position: "absolute", onLine: true });
      expect(marks.caret).toEqual({ colour: "rgb(39, 106, 64)", select: "none", pointer: "none" }); // Paper's --writer-green
      expect(marks.label).toEqual({ content: '"Green"', colour: "rgb(39, 106, 64)" });
      expect(marks.tint.background).toBe("rgba(47, 99, 184, 0.18)"); // Paper's --writer-blue-wash, #2f63b82e
      expect(marks.tint.hairline).toBe("1px solid rgb(36, 86, 163)"); // and its ink
      expect(marks.struck).toEqual({ background: "rgba(0, 0, 0, 0)", hairline: "1px solid rgb(36, 86, 163)" });
      expect(marks.name).toBe("rgb(36, 86, 163)");
      expect(marks.animations, motion).toBe(0);
      expect(marks.moving.every(value => value === "none" || value === "0s"), `${motion}: ${marks.moving.join()}`).toBe(true);
    }
    // Forced colours drop backgrounds and shadows: the caret's line and the hairline under the selection stay, in system ink.
    await page.emulateMedia({ forcedColors: "active" });
    expect(await page.evaluate(() => [getComputedStyle(document.querySelector(".writer-caret")!).borderInlineStartStyle,
      getComputedStyle(document.getElementById("tint")!).borderBlockEndStyle, getComputedStyle(document.getElementById("tint")!).borderBlockEndWidth])).toEqual(["solid", "solid", "1px"]);
  } finally {
    await browser.close();
  }
});
