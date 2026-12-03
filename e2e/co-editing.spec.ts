import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import type { TiptapEditorHTMLElement } from "@tiptap/react";
import { copy } from "../src/adapters/inbound/editor/copy";
import { ask, asked, connected, editor, enter, marks, original, pair, seed, steadily } from "./collaboration-helpers";

const session = (p: Page, state: string) => expect(editor(p)).toHaveAttribute("data-session-state", state);
const markdown = (p: Page) => editor(p).evaluate(el => (el as TiptapEditorHTMLElement).editor!.getMarkdown());
const head = (p: Page) => editor(p).evaluate(el => (el as TiptapEditorHTMLElement).editor!.state.selection.head);
const together = (a: Page, b: Page) => Promise.all([markdown(a), markdown(b)]);
const exact = (a: Page, b: Page, expected: string) => expect.poll(() => together(a, b)).toEqual([expected, expected]);
const passage = "we utilize maps.";
const tokens = ["ABCDEF", "GHIJKL", "MNOPQR", "STUVWX"] as const;

async function regenerate(a: Page) {
  await a.keyboard.press("Tab");
  await expect(a.getByTestId("regenerate")).toBeFocused();
  await a.keyboard.press("Enter");
}

function requestFor(sent: ReturnType<typeof asked>, count: number, instruction: string, current: string) {
  expect(sent).toHaveLength(count);
  const request = sent[count - 1]!;
  expect(request).toMatchObject({ instruction, history: [] });
  expect(request.markdown.slice(request.target.from, request.target.to)).toBe(current);
}

async function privateProof(a: Page, b: Page, expected: string) {
  await exact(a, b, expected);
  await expect(editor(a).locator("del")).toHaveText("utilize");
  await expect(editor(a).locator("ins")).toHaveText("use");
  await session(b, "idle");
  await expect(editor(b).locator("del, ins")).toHaveCount(0);
  await expect(b.getByTestId("accept")).toHaveCount(0);
}

test("SPEC 9.4: two writers converge, review privately and undo only the accepted change", async ({ page: a, browser, baseURL }) => {
  const guest = await browser.newContext();
  try {
    const id = randomUUID(), url = `${baseURL}/d/${id}`, b = await guest.newPage();
    await b.goto(url);
    await expect(b.getByRole("heading", { name: copy["collab.waiting"] })).toBeVisible();
    expect(await b.evaluate(id => localStorage.getItem(`chiri:document:${id}`), id)).toBeNull();
    await seed(a.context(), id);
    await a.goto(url);
    await Promise.all([connected(a), connected(b)]);
    await expect(a.getByText("Demo mode", { exact: true })).toBeVisible();
    await expect(editor(b)).toBeFocused();
    await enter(a);
    const sent = asked(a);
    const [left, right, one, two] = tokens, ends = `${passage}\n\n${left}other words.${right}`;
    const paragraphStart = passage.length + 3;
    const typeTogether = (x: string, y: string) => Promise.all([a.keyboard.type(x, { delay: 15 }), b.keyboard.type(y, { delay: 15 })]);
    const atEnd = (p: Page) => p.keyboard.press("Meta+ArrowDown");

    await test.step("1. Type simultaneously at opposite ends of one paragraph", async () => {
      await Promise.all([atEnd(a), atEnd(b)]);
      await a.keyboard.press("Meta+ArrowLeft");
      await expect.poll(() => Promise.all([head(a), head(b)])).toEqual([paragraphStart, paragraphStart + "other words.".length]);
      await typeTogether(left, right);
      await exact(a, b, ends);
    });

    await test.step("2. Type simultaneously at the same position", async () => {
      await Promise.all([atEnd(a), atEnd(b)]);
      const end = paragraphStart + left.length + "other words.".length + right.length;
      await expect.poll(() => Promise.all([head(a), head(b)])).toEqual([end, end]);
      await typeTogether(one, two);
    });

    let merged = "";
    await test.step("3. Both canonical documents agree, with each typed token exactly once", async () => {
      await expect.poll(async () => {
        const [first, second] = await together(a, b);
        return first === second && [...tokens.join("")].every(token => first.split(token).length === 2);
      }).toBe(true);
      merged = await markdown(a);
      expect(merged.slice(0, ends.length)).toBe(ends);
      expect([...merged.slice(ends.length)].sort()).toEqual([...(one + two)].sort());
      await expect.poll(() => Promise.all([a, b].map(p => p.evaluate(id => {
        const saved = localStorage.getItem(`chiri:document:${id}`);
        return saved && JSON.parse(saved).markdown;
      }, id)))).toEqual([merged, merged]);
    });

    await test.step("4. A private proof survives typing elsewhere, goes stale on its passage, then regenerates and undoes cleanly", async () => {
      const acceptWhileTyping = async (before: string, words: string) => {
        await privateProof(a, b, before);
        await atEnd(b); // A concurrent suffix can settle after B's caret.
        const beforeMarks = await marks(a), typing = steadily(b, words);
        await expect.poll(() => markdown(a)).toContain(before + words.slice(0, 6));
        await session(a, "pending");
        expect(await marks(a)).toEqual(beforeMarks);
        await a.keyboard.press("Control+Enter");
        await session(a, "idle");
        expect(typing.typing()).toBe(true);
        await typing.done;
        await exact(a, b, (before + words).replace("utilize", "use"));
        await a.keyboard.press("Control+z");
        await exact(a, b, before + words);
        return before + words;
      };
      await a.keyboard.press("Meta+ArrowUp");
      await ask(a);
      const afterFirst = await acceptWhileTyping(merged, " a second writer keeps adding words.");
      await ask(a);
      await a.keyboard.type("shorer");
      await a.keyboard.press("ArrowLeft"); await a.keyboard.press("ArrowLeft");
      const changed = "today " + afterFirst;
      await b.keyboard.press("Meta+ArrowUp"); await b.keyboard.type("today ");
      await session(a, "stale");
      await a.keyboard.type("t");
      await expect(a.getByTestId("refine")).toHaveValue("shorter");
      await expect(a.getByTestId("refine")).toBeFocused();
      await expect(a.getByTestId("accept")).toBeDisabled();
      await expect(a.getByTestId("stale-notice")).toHaveText(copy["stale.notice"]);
      await a.keyboard.press("Control+Enter");
      await exact(a, b, changed);
      await a.keyboard.press("Enter");
      await session(a, "pending");
      requestFor(sent, 3, "shorter", "today " + passage);
      await acceptWhileTyping(changed, " and the second writer finishes the note.");
    });
  } finally { await guest.close(); }
});

test("SPEC 9.4 alternatives: Regenerate keys, cancel or dismiss, and a passage gone on rejoin", async ({ page: a, browser, baseURL }) => {
  const guest = await browser.newContext();
  try {
    const { b } = await pair(a, guest, baseURL), sent = asked(a);
    let current = passage;
    // Work just before the period: the editor can ignore a jump to document start just after focus.
    await b.keyboard.press("Meta+ArrowDown");
    await b.keyboard.press("Meta+ArrowLeft");
    await b.keyboard.press("ArrowLeft"); await b.keyboard.press("ArrowLeft");
    await expect.poll(() => head(b)).toBe(passage.length);
    const editPassage = async (words: string) => {
      await b.keyboard.type(` ${words}`);
      current = `${current.slice(0, -1)} ${words}.`;
      await exact(a, b, original.replace(passage, current));
      await session(a, "stale");
    };
    const cleared = async () => {
      await session(a, "idle");
      await expect(editor(a).locator("del, ins")).toHaveCount(0);
      await exact(a, b, original.replace(passage, current));
    };

    await ask(a);
    for (const [i, input] of ["", "  "].entries()) {
      await editPassage(i === 0 ? "first" : "then");
      if (input) await a.keyboard.type(input);
      await a.keyboard.press("Enter");
      await session(a, "stale");
      await regenerate(a);
      await session(a, "pending");
      requestFor(sent, i + 2, "Improve", current);
    }

    await editPassage("now");
    await a.keyboard.type("fail:GeneratorRateLimited");
    await regenerate(a);
    await session(a, "failed");
    requestFor(sent, 4, "fail:GeneratorRateLimited", current);
    await a.keyboard.press("Escape");
    await cleared();

    await ask(a);
    await editPassage("here");
    const reply = Promise.withResolvers<void>();
    await a.route("**/api/suggestions", async route => { await reply.promise; await route.continue(); }, { times: 1 });
    try {
      await regenerate(a);
      await session(a, "generating");
      requestFor(sent, 6, "Improve", current);
      await a.keyboard.press("Escape");
      await cleared();
    } finally { reply.resolve(); await a.unrouteAll({ behavior: "wait" }); }

    await ask(a);
    // Let the reconnect snapshot carry both of B's edits, not just an online deletion.
    await a.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    await b.keyboard.press("Meta+ArrowUp");
    await b.keyboard.press("Shift+ArrowDown"); await b.keyboard.press("Backspace");
    await b.keyboard.press("Meta+ArrowDown"); await b.keyboard.type(" y");
    await expect.poll(() => markdown(b)).toBe("other words. y");
    await expect(editor(b)).toHaveAttribute("data-save-state", "saved");
    expect(await markdown(a)).toBe(original.replace(passage, current));
    await a.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await session(a, "idle");
    await a.keyboard.press("Control+Enter");
    await expect(a.getByTestId("stale-notice")).toHaveText(copy["stale.gone"]);
    await expect(a.getByTestId("accept")).toHaveCount(0);
    await exact(a, b, "other words. y");
  } finally { await guest.close(); }
});
