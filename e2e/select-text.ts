import type { Locator } from "@playwright/test";

/** Select real text in an unformatted paragraph, independently of its position on screen. */
export async function selectText(paragraph: Locator, text: string) {
  await paragraph.click();
  await paragraph.evaluate((el, words) => {
    const node = el.firstChild!, at = node.textContent!.indexOf(words);
    if (at < 0) throw new Error("Selection text not found");
    window.getSelection()!.setBaseAndExtent(node, at, node, at + words.length);
  }, text);
}
