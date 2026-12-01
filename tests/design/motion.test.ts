import { readFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { expect, it } from "vitest";

it("reduced motion stops the working indicator, bar and diff entrances, and control transitions", async () => {
  const css = ["tokens", "base"].map(name => readFileSync(new URL(`../../src/design/${name}.css`, import.meta.url), "utf8")).join("\n");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ reducedMotion: "no-preference" });
    await page.setContent(`<style>${css}</style><div data-session-state="generating"><div class="action-bar"><span role="status">Working on it…</span><input><button>Cancel</button></div></div><p><mark>a</mark><del>b</del><ins>c</ins></p>`);
    const read = () => page.evaluate(() => ({
      progress: getComputedStyle(document.querySelector('[role="status"]')!, "::after").animationName,
      marks: [...document.querySelectorAll(".action-bar, mark, del, ins")].map(el => getComputedStyle(el).animationName),
      controls: [...document.querySelectorAll("input, button")].map(el => getComputedStyle(el).transitionDuration),
    }));
    const regular = await read();
    expect(regular.progress).toBe("working");
    expect(regular.marks.every(name => name !== "none")).toBe(true);
    expect(regular.controls.every(value => parseFloat(value) > 0)).toBe(true);
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await read()).toEqual({ progress: "none", marks: Array(4).fill("none"), controls: ["0s", "0s"] });
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  } finally {
    await browser.close();
  }
});
