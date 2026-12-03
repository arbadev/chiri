import { type Node } from "@tiptap/pm/model";
import { EditorState, type Transaction } from "@tiptap/pm/state";
import { Mapping } from "@tiptap/pm/transform";
import { ySyncPlugin, ySyncPluginKey } from "@tiptap/y-tiptap";
import { afterEach, expect, test } from "vitest";
import * as Y from "yjs";
import { Manuscript } from "../../../src/adapters/inbound/editor/collaboration/manuscript";
import { manuscriptSchema as schema } from "../../../src/adapters/inbound/editor/markdown/extensions";
import { mapTarget } from "../../../src/adapters/inbound/editor/suggestion/decorations";
import { changeMap, transactionMapping } from "../../../src/adapters/inbound/editor/suggestion/mapping";

const cleanups: Array<() => void> = [];
afterEach(() => { while (cleanups.length) cleanups.pop()!(); });

// An editor state driven by the real sync plugin, as the browser's view drives it, without a DOM.
function writer(doc: Y.Doc) {
  const plugin = ySyncPlugin(doc.getXmlFragment("default"));
  let state = EditorState.create({ schema, plugins: [plugin] });
  // The plugin dispatches its first render while it is being set up, before it hands back its hooks.
  const hooks: { update?: (view: never, prev: EditorState) => void; destroy?: () => void } = {};
  const seen: Transaction[] = [];
  const view = {
    get state() { return state; }, hasFocus: () => false,
    dispatch(tr: Transaction) { const prev = state; state = state.apply(tr); seen.push(tr); hooks.update?.(view as never, prev); },
  };
  Object.assign(hooks, plugin.spec.view!(view as never));
  cleanups.push(() => hooks.destroy?.());
  return { view, seen, get doc() { return state.doc; }, edit: (change: (tr: Transaction) => Transaction) => view.dispatch(change(state.tr)) };
}
// Two writers on one history; `sync` delivers B's edits to A in one update and returns A's transaction.
function pair(markdown: string) {
  const seed = Manuscript.seed(markdown), docs = [new Y.Doc(), new Y.Doc()] as const;
  for (const doc of docs) { Y.applyUpdate(doc, seed.held.state); cleanups.push(() => doc.destroy()); }
  seed.destroy();
  const [a, b] = docs.map(writer) as [ReturnType<typeof writer>, ReturnType<typeof writer>];
  const sync = () => {
    const before = a.seen.length;
    Y.applyUpdate(docs[0], Y.encodeStateAsUpdate(docs[1], Y.encodeStateVector(docs[0])));
    const received = a.seen.slice(before).filter(tr => tr.docChanged);
    expect(received).toHaveLength(1);
    expect(received[0]!.getMeta(ySyncPluginKey)?.isChangeOrigin).toBe(true);
    return received[0]!;
  };
  return { a, b, sync };
}
const blockAt = (doc: Node, text: string) => {
  let range = { from: -1, to: -1 };
  doc.forEach((node, offset) => { if (node.textContent === text) range = { from: offset, to: offset + node.nodeSize }; });
  return range;
};
const textOf = (doc: Node, range: { from: number; to: number } | null) => range && doc.slice(range.from, range.to).content.textBetween(0, range.to - range.from, "|");
const source = "# Notes\n\nFirst.\n\nLeftRight\n\nLast.";
const inside = (doc: Node, text: string, offset: number) => blockAt(doc, text).from + 1 + offset;

// ENG-8 §8.2: what today's step mapping and the rebuilt map give for each remote change, on real binding transactions.
test.each([
  ["edits another block", (tr: Transaction) => tr.insertText(" more", inside(tr.doc, "First.", 5)), "kept", "LeftRight", "LeftRight"],
  ["edits inside the passage", (tr: Transaction) => tr.insertText("X", inside(tr.doc, "LeftRight", 4)), null, "LeftXRight", null],
  ["adds a block just before", (tr: Transaction) => tr.insert(blockAt(tr.doc, "LeftRight").from, schema.node("paragraph", null, schema.text("New."))), "kept", "LeftRight", "LeftRight"],
  ["adds a block just after", (tr: Transaction) => tr.insert(blockAt(tr.doc, "LeftRight").to, schema.node("paragraph", null, schema.text("New."))), "kept", "LeftRight", "LeftRight"],
  ["splits the passage's paragraph", (tr: Transaction) => tr.split(inside(tr.doc, "LeftRight", 4)), null, "Left|Right", null],
  ["deletes the passage", (tr: Transaction) => tr.delete(blockAt(tr.doc, "LeftRight").from, blockAt(tr.doc, "LeftRight").to), null, null, null],
  ["deletes the passage and edits the next block", (tr: Transaction) => {
    tr.delete(blockAt(tr.doc, "LeftRight").from, blockAt(tr.doc, "LeftRight").to);
    return tr.insertText(" more", inside(tr.doc, "Last.", 4));
  }, null, null, null],
  ["joins the passage to its neighbour", (tr: Transaction) => tr.join(blockAt(tr.doc, "LeftRight").to), null, "LeftRightLast.", null],
  ["edits both the passage and its neighbour in one delivery", (tr: Transaction) =>
    tr.insertText(" more", inside(tr.doc, "Last.", 4)).insertText("X", inside(tr.doc, "LeftRight", 4)), null, "LeftXRight", null],
  ["edits before and after it, arriving together", (tr: Transaction) =>
    tr.insertText(" more", inside(tr.doc, "First.", 5)).insertText(" end", inside(tr.doc, "Last.", 5)), null, "LeftRight", null],
] as const)("the other writer %s", (_, change, today, rebuilt, todayText) => {
  const { a, b, sync } = pair(source);
  const passage = blockAt(a.doc, "LeftRight");
  b.edit(change);
  const tr = sync();
  const stepped = mapTarget(passage, tr.mapping, tr.doc), carried = mapTarget(passage, transactionMapping(tr), tr.doc);
  expect(textOf(tr.doc, stepped)).toBe(today === "kept" ? "LeftRight" : todayText);
  expect(textOf(tr.doc, carried)).toBe(rebuilt);
  // Never a new neighbour pulled into the passage, and nothing but the passage's blocks.
  if (carried) expect(tr.doc.slice(carried.from, carried.to).content.childCount).toBe(rebuilt!.split("|").length);
});

test("random single deletions in adjacent distinct paragraphs keep both passages on the writer's actual steps", () => {
  let seed = 14;
  const random = (n: number) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n);
  for (let run = 0; run < 64; run++) {
    const words = ["abcdefghi", "JKLMNOPQRS"], { a, b, sync } = pair(words.join("\n\n")), truth = new Mapping();
    const ranges = words.map(word => blockAt(a.doc, word));
    for (const word of words) {
      const count = 1 + random(word.length - 1), at = inside(b.doc, word, random(word.length - count + 1));
      const tr = b.view.state.tr.delete(at, at + count); b.view.dispatch(tr); truth.appendMapping(tr.mapping);
    }
    const tr = sync(), actual = transactionMapping(tr);
    for (const range of ranges) {
      expect(mapTarget(range, actual, tr.doc)).toEqual(mapTarget(range, truth, tr.doc));
      for (let pos = range.from + 1; pos < range.to; pos++) expect(actual.mapResult(pos)).toEqual(truth.mapResult(pos));
    }
  }
});

test("deleting the passage and trimming another paragraph to its words cannot move Accept to that paragraph", () => {
  const { a, b, sync } = pair("Draft\n\nCosts\n\nDraft plan"), passage = blockAt(a.doc, "Draft");
  b.edit(tr => tr.delete(passage.from, passage.to));
  b.edit(tr => tr.insertText("!", inside(tr.doc, "Costs", 5)));
  b.edit(tr => tr.delete(inside(tr.doc, "Draft plan", 5), inside(tr.doc, "Draft plan", 10)));
  const tr = sync();
  expect(tr.doc.content.content.map(n => n.textContent)).toEqual(["Costs!", "Draft"]);
  expect(mapTarget(passage, transactionMapping(tr), tr.doc)).toBeNull();
});

test.each([false, true])("a peer surrounding the passage with punctuation preserves the words' positions (unwrap: %s)", unwrap => {
  const words = "we utilize maps.", wrapped = `(${words})`;
  const { a, b, sync } = pair(`${unwrap ? wrapped : words}\n\nAnchor`), range = blockAt(a.doc, unwrap ? wrapped : words);
  if (unwrap) {
    b.edit(tr => tr.delete(range.to - 2, range.to - 1));
    b.edit(tr => tr.delete(range.from + 1, range.from + 2));
  } else {
    b.edit(tr => tr.insertText(")", range.to - 1));
    b.edit(tr => tr.insertText("(", range.from + 1));
  }
  const tr = sync(), map = transactionMapping(tr);
  expect(mapTarget(range, map, tr.doc)).toEqual(blockAt(tr.doc, unwrap ? words : wrapped));
  for (let i = 1; i < words.length; i++) {
    const result = map.mapResult(range.from + 1 + Number(unwrap) + i);
    expect(result.deleted).toBe(false);
    expect(result.pos).toBe(range.from + 1 + Number(!unwrap) + i);
  }
});

test("typing the same words as an unchanged neighbour keeps the edited passage on its own block", () => {
  const { a, b, sync } = pair("Draft\n\nDraft.");
  const range = blockAt(a.doc, "Draft"), neighbour = a.doc.lastChild;
  b.edit(tr => tr.insertText(".", range.to - 1));
  const tr = sync();
  expect(tr.doc.lastChild).toBe(neighbour);
  expect(mapTarget(range, transactionMapping(tr), tr.doc)).toEqual({ from: 0, to: tr.doc.firstChild!.nodeSize });
});

// shortcut: a block removed and replaced in its slot within one update reads as an edit, because the editor's before and after are identical; upgrade by passing the binding's block identities to the mapper if writers report a suggestion following a replaced paragraph
test("typing a period and replacing the paragraph in its slot with the same result look like the same edit", () => {
  const run = (replace: boolean) => {
    const { a, b, sync } = pair("Draft\n\nAnchor"), range = blockAt(a.doc, "Draft"), start = b.seen.length;
    if (replace) {
      b.edit(tr => tr.delete(range.from, range.to));
      b.edit(tr => tr.insert(0, para("Draft.")));
    } else b.edit(tr => tr.insertText(".", range.to - 1));
    const tr = sync(), slot = blockAt(tr.doc, "Draft.");
    const own = new Mapping(b.seen.slice(start).flatMap(edit => edit.mapping.maps));
    expect(mapTarget(range, own, tr.doc)).toEqual(replace ? null : slot);
    expect(tr.doc.lastChild).toBe(tr.before.lastChild);
    expect(mapTarget(range, transactionMapping(tr), tr.doc)).toEqual(slot);
    return [tr.before.toJSON(), tr.doc.toJSON(), tr.steps.map(step => step.toJSON())];
  };
  expect(run(false)).toEqual(run(true));
});

test("the map is computed once per transaction and only for the binding's own transactions", () => {
  const { a, b, sync } = pair(source);
  b.edit(tr => tr.insertText("X", inside(tr.doc, "LeftRight", 4)));
  const remote = sync();
  expect(transactionMapping(remote)).toBe(transactionMapping(remote));
  expect(transactionMapping(remote)).not.toBe(remote.mapping);
  a.edit(tr => tr.insertText("Y", inside(tr.doc, "First.", 0)));
  const local = a.seen.at(-1)!;
  expect(transactionMapping(local)).toBe(local.mapping);
});

const para = (text: string) => schema.node("paragraph", null, text ? schema.text(text) : undefined);
const doc = (...blocks: Node[]) => schema.node("doc", null, blocks);
const kept = (before: Node, after: Node, block: Node) => {
  const from = blockAt(before, block.textContent).from;
  let to = -1;
  after.forEach((node, offset) => { if (node === block) to = offset; });
  const map = changeMap(before, after);
  for (let i = 0; i <= block.nodeSize; i++) expect(map.mapResult(from + i).pos).toBe(to + i);
};

test("appendix F: an object found twice never anchors, and the unchanged block keeps its place", () => {
  const p = para("Repeated."), x = para("Unchanged."), y = para("Added.");
  kept(doc(p, x, p), doc(p, x, p, y), x);
  kept(doc(p, x, p), doc(x, p), x);
  // Found by the random run through the binding: a rebuilt block and an equal new one just before an unchanged block.
  kept(doc(para("S"), x), doc(para("S"), para("S"), x), x);
});

test("an adjacent cut requires the surviving inline marks and a unique source", () => {
  const marked = schema.node("paragraph", null, schema.text("One", [schema.mark("bold")]));
  for (const [before, after] of [
    [doc(para("One!"), para("Two!")), doc(marked, para("Two"))],
    [doc(para("SameS."), para("Same.")), doc(para("S"), para("ame."))], // delete the first, split the second
  ] as const) {
    expect(mapTarget(blockAt(before, before.firstChild!.textContent), new Mapping([changeMap(before, after)]), after)).toBeNull();
  }
});

// Appendix F's twin, and the same twin beside another changed block: a deleted passage never lands on an identical
// neighbour, so Accept can never act on the twin; while the twin keeps its object, the passage is reported deleted too.
test.each([
  ["the twin rebuilt", (twin: Node) => [twin.type.create(null, twin.content)]],
  ["the twin kept as the same object", (twin: Node) => [twin]],
  ["the twin rebuilt beside an edited block", (twin: Node) => [twin.type.create(null, twin.content), para("Edited more.")]],
] as const)("a deleted passage never maps onto an identical neighbour: %s", (_, rest) => {
  const title = schema.node("heading", { level: 1 }, schema.text("Notes")), end = para("End."), passage = para("Same words."), twin = para("Same words.");
  const tail = rest(twin), before = doc(title, passage, twin, ...(tail.length > 1 ? [para("Edited.")] : []), end), after = doc(title, ...tail, end);
  const range = { from: title.nodeSize, to: title.nodeSize + passage.nodeSize };
  const mapped = mapTarget(range, new Mapping([changeMap(before, after)]), after);
  expect(mapped).toBeNull();
  for (let pos = range.from + 1; pos < range.to - 1; pos++) {
    const result = changeMap(before, after).mapResult(pos);
    expect(result.deleted || after.resolve(result.pos).parent.textContent !== "Same words.").toBe(true);
  }
});

// Before/after alone cannot distinguish a rebuilt original from a unique exact copy made while editing the original.
test("an edited passage and a copy of its old text arriving together anchor on the copy", () => {
  const before = doc(para("Old words.")), after = doc(para("Edited words."), para("Old words."));
  expect(mapTarget(blockAt(before, "Old words."), new Mapping([changeMap(before, after)]), after)).toEqual(blockAt(after, "Old words."));
});

// Appendix F's random check, on documents built the way the binding builds them: unchanged blocks are the same objects,
// changed or rebuilt ones are new, and a copying drag can put one object in twice.
test("random edits: unchanged blocks keep every position; elsewhere a position is deleted or keeps a neighbour", () => {
  let seed = 7;
  const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const words = ["Same.", "Same.", "Other words.", "x", "", "Long line of text."];
  let checkedKept = 0, checkedOther = 0;
  for (let round = 0; round < 4000; round++) {
    const before = doc(...Array.from({ length: 1 + random(7) }, () => para(words[random(words.length)]!)));
    const blocks: Node[] = [];
    before.forEach(node => {
      const roll = random(10);
      if (roll < 4) blocks.push(node);
      else if (roll === 4) blocks.push(node, node);
      else if (roll === 5) blocks.push(para(node.textContent));
      else if (roll === 6) { const t = node.textContent, at = random(t.length + 1); blocks.push(para(t.slice(0, at) + "Q" + t.slice(at))); }
      else if (roll === 7) blocks.push(para(words[random(words.length)]!), node);
      // 8 and 9 delete the block.
    });
    if (!blocks.length) blocks.push(para(""));
    const after = doc(...blocks), map = changeMap(before, after);
    const once = (d: Node) => { const seen = new Map<Node, number>(); d.forEach(n => seen.set(n, (seen.get(n) ?? 0) + 1)); return seen; };
    const inBefore = once(before), inAfter = once(after);
    before.forEach((node, offset) => {
      let to = -1;
      after.forEach((other, at) => { if (other === node) to = at; });
      const anchored = inBefore.get(node) === 1 && inAfter.get(node) === 1;
      for (let i = 1; i < node.nodeSize; i++) {
        const result = map.mapResult(offset + i);
        if (anchored) { expect(result.pos).toBe(to + i); checkedKept++; continue; }
        if (result.deleted || i === 1) continue;
        const $a = before.resolve(offset + i), $b = after.resolve(result.pos);
        const near = (side: -1 | 1, $: typeof $a) => side < 0 ? $.parent.textContent.slice($.parentOffset - 1, $.parentOffset) : $.parent.textContent.slice($.parentOffset, $.parentOffset + 1);
        expect(near(-1, $a) === near(-1, $b) || near(1, $a) === near(1, $b)).toBe(true);
        checkedOther++;
      }
    });
  }
  expect(checkedKept).toBeGreaterThan(10_000);
  expect(checkedOther).toBeGreaterThan(1_000);
});

// The same through the real binding: random edits by B, delivered to A in batches. A passage in a block B did not touch
// keeps its exact range; a deleted passage must never widen onto the other writer's different words.
test("random binding batches keep untouched passages and never put a deleted passage on other words", () => {
  let seed = 11;
  const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const vocabulary = ["Same.", "Other.", "Third words."];
  let untouched = 0;
  for (let round = 0; round < 60; round++) {
    const { a, b, sync } = pair(Array.from({ length: 6 }, () => vocabulary[random(3)]).join("\n\n"));
    for (let batch = 0; batch < 8; batch++) {
      const start = a.doc, truth = new Mapping();
      for (let edit = 0; edit < 1 + random(3); edit++) {
        const tr = b.view.state.tr, count = tr.doc.childCount, index = random(count);
        let from = 0;
        for (let i = 0; i < index; i++) from += tr.doc.child(i).nodeSize;
        const node = tr.doc.child(index), kind = random(5);
        if (kind === 0) tr.insertText(vocabulary[random(3)]!.slice(0, 1), from + 1 + random(node.content.size + 1));
        else if (kind === 1 && count > 1) tr.delete(from, from + node.nodeSize);
        else if (kind === 2) tr.insert(from, para(vocabulary[random(3)]!));
        else if (kind === 3 && node.content.size > 1) tr.split(from + 1 + 1 + random(node.content.size - 1));
        else tr.insertText("Z", from + 1);
        if (!tr.docChanged) continue;
        b.view.dispatch(tr);
        truth.appendMapping(tr.mapping);
      }
      if (b.doc.eq(a.doc)) continue;
      const tr = sync(), ours = new Mapping([changeMap(tr.before, tr.doc)]);
      let offset = 0;
      start.forEach((node, at) => {
        const range = { from: offset, to: offset + node.nodeSize }, real = mapTarget(range, truth, tr.doc), mapped = mapTarget(range, ours, tr.doc);
        offset += node.nodeSize;
        // B's own steps are the truth: a block it did not change stays put.
        if (real && textOf(tr.doc, real) === node.textContent && tr.doc.nodeAt(real.from) === node) { expect(mapped).toEqual(real); untouched++; }
        if (!real && mapped) {
          expect(textOf(tr.doc, mapped), `history ${round}, batch ${batch}, offset ${at}`).toBe(node.textContent);
          // Deleted, yet readable at the mapped place: only when that text was nowhere else among the rebuilt blocks.
          let twins = 0;
          start.forEach((other, i) => { if (i !== at && other.eq(node) && !tr.doc.content.content.includes(other)) twins++; });
          expect(twins).toBe(0);
        }
      });
      expect(a.doc.eq(b.doc)).toBe(true);
    }
  }
  expect(untouched).toBeGreaterThan(500);
});
