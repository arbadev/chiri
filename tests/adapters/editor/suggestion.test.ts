import { readFileSync } from "node:fs";
import { MarkdownManager } from "@tiptap/markdown";
import { Fragment, Node, Slice } from "@tiptap/pm/model";
import { ReplaceStep, Transform } from "@tiptap/pm/transform";
import { getSchema } from "@tiptap/react";
import { Effect } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { copy } from "../../../src/adapters/inbound/editor/copy";
import { canonicalMarkdown, markdownBlocks } from "../../../src/adapters/inbound/editor/markdown/blocks";
import { extensions } from "../../../src/adapters/inbound/editor/markdown/extensions";
import { postSuggestion } from "../../../src/adapters/inbound/editor/suggestion/client";
import { diffDecorations, mapTarget } from "../../../src/adapters/inbound/editor/suggestion/decorations";
import { precedingKey } from "../../../src/adapters/inbound/editor/suggestion/flow";
import { wireSession, type Attempt } from "../../../src/adapters/inbound/editor/suggestion/session";
import { applySuggestion } from "../../../src/domain/document";
import { GeneratorRateLimited } from "../../../src/domain/errors";
import type { Session } from "../../../src/domain/session";
import { document, otherId, request, suggestion, target } from "../../fixtures/eng-2";

const schema = getSchema(extensions), manager = new MarkdownManager({ extensions });
const parse = (md: string) => schema.nodeFromJSON(manager.parse(md));

test.each(["stale.notice", "error.misconfigured", "provider.claude", "provider.openrouter", "provider.unconfigured",
  "ask.open.tooltip", "noChange.further", "failed.back", "suggestion.group"] as const)("%s matches the approved writer-facing explanation", key => {
  const spec = readFileSync(new URL("../../../SPEC.md", import.meta.url), "utf8");
  expect(spec.split("\n").find(line => line.startsWith(`| \`${key}\` |`))).toBe(`| \`${key}\` | ${copy[key]} |`);
});

test("a proposed transform decorates words and formatted insertions, not document content", () => {
  const doc = parse(document.markdown);
  const range = { from: doc.firstChild!.nodeSize, to: doc.firstChild!.nodeSize + doc.child(1).nodeSize };
  const replacement = parse("Deadlines are __essential__.");
  const normalized = canonicalMarkdown(replacement, manager);
  const diff = diffDecorations(doc, range, replacement.content).find();
  expect(diff.filter(d => d.spec.kind === "delete").map(d => doc.textBetween(d.from, d.to)).join("")).toBe("very important");
  const inserted = diff.filter(d => d.spec.kind === "insert");
  expect(inserted).toHaveLength(1);
  expect(inserted[0]!.spec.content.firstChild.toJSON()).toMatchObject({ type: "text", text: "essential", marks: [{ type: "bold" }] });
  expect(canonicalMarkdown(doc, manager)).toBe(document.markdown);
  const accepted = new Transform(doc).replaceWith(range.from, range.to, replacement.content);
  const domain = Effect.runSync(applySuggestion(document, { ...suggestion, replacement: normalized }));
  expect(accepted.steps).toHaveLength(1);
  expect(canonicalMarkdown(accepted.doc, manager)).toBe(domain.markdown);
  expect(domain.revision).toBe(document.revision + 1);
});

test.each([["Hello", "**Hello**", "insert"], ["# Hello", "## Hello", "delete-block"], ["Title", "Title\n\n- Added", "insert"]])(
  "format-only and structural changes are visible: %s → %s", (original, proposal, kind) => {
    const doc = parse(original), content = parse(proposal).content;
    const diff = diffDecorations(doc, { from: 0, to: doc.content.size }, content);
    expect(diff.find().map(d => d.spec.kind)).toContain(kind);
    const insert = diff.find().find(d => d.spec.kind === "insert")!;
    if (proposal.includes("- Added")) expect(insert.spec.content.firstChild.type.name).toBe("bulletList");
    expect(canonicalMarkdown(doc, manager)).toBe(original);
  },
);

test("mixed formatting and prose suggestions do not mark unchanged paragraphs as edits", () => {
  const doc = parse("A very long intro.\n\nKeep me.\n\nFinal");
  const changed = parse("A long intro.\n\nKeep me.\n\n- Final");
  const diff = diffDecorations(doc, { from: 0, to: doc.content.size }, changed.content).find();
  const removed = diff.filter(d => d.spec.kind.startsWith("delete")).sort((a, b) => a.from - b.from).map(d => doc.textBetween(d.from, d.to));
  expect(removed).toEqual(["very ", "Final"]);
});

test.each([["📖", "📚"], ["👩‍💻", "👩‍🚀"], ["e", "é"]])("insertions and deletions render whole graphemes: %s → %s", (a, b) => {
  const doc = parse(`# Field notes ${a}`);
  const diff = diffDecorations(doc, { from: 0, to: doc.content.size }, parse(`# Field notes ${b}`).content).find();
  const del = diff.find(d => d.spec.kind === "delete")!, ins = diff.find(d => d.spec.kind === "insert")!;
  expect(doc.textBetween(del.from, del.to)).toBe(a);
  expect(ins.spec.content.firstChild.text).toBe(b);
});

test.each([
  ["We are able to make use of the seed shelf by the kitchen door this spring. A number of neighbors have left beans and peas in small paper bags. Take a handful in order to start a row of your own.",
    "We can use the seed shelf by the kitchen door this spring. Several neighbors have left beans and peas in small paper bags. Take a handful to start a row of your own.", "are able to make use of", "can use"],
  ["We are able to make use of the seed shelf by the kitchen door this spring. A number of neighbors have left beans and peas in small paper bags. Take a handful in order to start a row of your own.",
    "We can use the seed shelf by the kitchen door this spring.", " A number of neighbors have left beans and peas in small paper bags. Take a handful in order to start a row of your own.", "can use"],
  ["We utilize local maps. Bring a compass.", "We use local maps.", " Bring a compass.", "use"],
  ["She said, “We utilize local maps.” Then she added, “Bring a compass.”", "She said, “We use local maps.”", " Then she added, “Bring a compass.”", "use"],
])("diff marks leave the shared word space and the kept sentence's full stop alone: %s → %s", (original, replacement, deletion, insertion) => {
  const doc = parse(original);
  const diff = diffDecorations(doc, { from: 0, to: doc.content.size }, parse(replacement).content).find();
  expect(diff.filter(d => d.spec.kind === "delete").map(d => doc.textBetween(d.from, d.to))).toContain(deletion);
  expect(diff.filter(d => d.spec.kind === "insert").map(d => d.spec.content.firstChild.text)).toContain(insertion);
});

const bags = "A number of neighbors have left beans and peas in small paper bags.", peas = "Several neighbors have left beans and peas.";
test.each([
  [bags, peas, "delete", ["A number of", " in small paper bags"]],
  [peas, bags, "insert", ["A number of", " in small paper bags"]],
  ["We kept a number of items: peas. Take the the cat.", "We kept some items: peas. Take the cat.", "delete", ["a number of", " the"]],
  ["A small steel shelf", "A steel shelf", "delete", ["small "]],
  ["A steel shelf", "A small steel shelf", "insert", ["small "]],
  ["A s**mall s**teel shelf", "A steel shelf", "delete", ["mall s"]],
  ["colour", "color", "delete", ["u"]],
  ["We can't can peas.", "We can peas.", "delete", ["can't "]],
  ["We can peas.", "We can’t can peas.", "insert", ["can’t "]],
  ["甲豆乙豆丙。", "甲豆丙。", "delete", ["乙豆"]],
] as const)("%s → %s draws the %s at word boundaries when possible", (original, proposal, kind, expected) => {
  const doc = parse(original);
  const diff = diffDecorations(doc, { from: 0, to: doc.content.size }, parse(proposal).content).find();
  expect(diff.filter(d => d.spec.kind === kind).map(d => kind === "delete"
    ? doc.textBetween(d.from, d.to) : d.spec.content.textBetween(0, d.spec.content.size))).toEqual(expected);
});

// These are the existing grapheme-safe marks, including their exact endpoints in the document.
test.each([
  ["", "🇺🇸🇨🇦", "🇺🇨🇦", ""],
  ["", "🇺🇸🇨🇦", "🇨🇦", ""],
  ["A é", "cho é", "", "lan."],
  ["A🫛s", "mall s", "", "teel shelf"],
  ["Great!", " Great!", "", "👍"],
  ["Great!", "", " Great!", "👍"],
  ["", "가 개", "개", ""],
  ["", "개", "가 개", ""],
  ["가", "b 가", "", "c"],
  ["가", "", "b 가", "c"],
])("preserves graphemes around %s[%s → %s]%s", (prefix, removed, inserted, suffix) => {
  const doc = parse(prefix + removed + suffix), next = parse(prefix + inserted + suffix);
  const marks = diffDecorations(doc, { from: 0, to: doc.content.size }, next.content).find();
  const from = 1 + prefix.length, to = from + removed.length;
  expect(marks.map(d => [d.from, d.to, d.spec.kind === "delete" ? doc.textBetween(d.from, d.to) : d.spec.content.textBetween(0, d.spec.content.size)])).toEqual(
    [...(removed ? [[from, to, removed]] : []), ...(inserted ? [[to, to, inserted]] : [])],
  );
  for (const run of [removed, inserted]) {
    const segments = new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(prefix + run + suffix);
    for (const at of [prefix.length, prefix.length + run.length]) expect(segments.containing(at)?.index ?? at).toBe(at);
  }
});

test("appending a list item does not cross out or repeat the existing list", () => {
  const doc = parse("- Paper\n- A pencil"), next = parse("- Paper\n- A pencil\n- Eraser");
  const diff = diffDecorations(doc, { from: 0, to: doc.content.size }, next.content).find();
  expect(diff).toHaveLength(1);
  expect(diff[0]!.spec.content.firstChild.type.name).toBe("listItem");
  expect(diff[0]!.spec.content.firstChild.textContent).toBe("Eraser");
});

test("two separated bullet insertions leave every unchanged item unmarked", () => {
  const doc = parse("- Paper\n- Pencil"), next = parse("- Paper\n- Eraser\n- Pencil\n- Ruler");
  const diff = diffDecorations(doc, { from: 0, to: doc.content.size }, next.content).find().sort((a, b) => a.from - b.from);
  expect(diff.map(d => [d.spec.kind, d.spec.content?.firstChild.textContent])).toEqual([["insert", "Eraser"], ["insert", "Ruler"]]);
  expect(doc.textBetween(diff[0]!.to, diff[1]!.from)).toBe("Pencil");
});

test("moving the first of 300 paragraphs to the end highlights only the moved paragraph", () => {
  const rows = Array.from({ length: 300 }, (_, i) => `Section ${i}`);
  const doc = parse(rows.join("\n\n")), next = parse([...rows.slice(1), rows[0]].join("\n\n"));
  const diff = diffDecorations(doc, { from: 0, to: doc.content.size }, next.content).find();
  expect(diff.map(d => d.spec.kind).sort()).toEqual(["delete-block", "insert"]);
});

test("a moved repeated note does not mark 130 unchanged headings as replacements", () => {
  const rows = Array.from({ length: 130 }, (_, i) => [`# Task ${i}`, "Notes"]).flat();
  const doc = parse(rows.join("\n\n")), next = parse([rows.at(-1), ...rows.slice(0, -1)].join("\n\n"));
  const edits = diffDecorations(doc, { from: 0, to: doc.content.size }, next.content).find();
  expect(edits.map(d => d.spec.kind).sort()).toEqual(["delete-block", "insert"]);
  expect(edits.map(d => d.spec.content?.textBetween(0, d.spec.content.size) ?? doc.textBetween(d.from, d.to))).toEqual(["Notes", "Notes"]);
});

test("moving one unique heading past a repeated section still marks only the heading", () => {
  const notes = Array(300).fill("Notes"), doc = parse(["# Heading", ...notes].join("\n\n"));
  const edits = diffDecorations(doc, { from: 0, to: doc.content.size }, parse([...notes, "# Heading"].join("\n\n")).content).find();
  expect(edits.map(d => d.spec.kind).sort()).toEqual(["delete-block", "insert"]);
});

test("inserting a repeated paragraph between changed endpoints leaves every task intact", () => {
  const rows = Array.from({ length: 150 }, (_, i) => [`Task ${i}`, "Notes"]).flat();
  const doc = parse(["Start", ...rows, "End"].join("\n\n")), next = parse(["# Start", "Notes", ...rows, "# End"].join("\n\n"));
  const edits = diffDecorations(doc, { from: 0, to: doc.content.size }, next.content).find();
  expect(edits.map(d => d.spec.kind).sort()).toEqual(["delete-block", "delete-block", "insert", "insert", "insert"]);
});

test("a long structural diff keeps its unchanged middle without comparing every pair of paragraphs", () => {
  const count = 1000, middle = Math.floor(count / 2);
  const original = Array.from({ length: count }, (_, i) => `Line ${i}`);
  const doc = parse(original.join("\n\n")), next = parse(original.map((s, i) => i === middle ? s : `# ${s}`).join("\n\n"));
  const eq = Node.prototype.eq;
  let comparisons = 0;
  Node.prototype.eq = function (other) { comparisons++; return eq.call(this, other); };
  try {
    const diff = diffDecorations(doc, { from: 0, to: doc.content.size }, next.content).find();
    expect(diff.filter(d => d.spec.kind === "delete-block")).toHaveLength(count - 1);
    expect(comparisons).toBeLessThan(32 * count);
  } finally { Node.prototype.eq = eq; }
});

test("target boundaries follow preceding insertions and never migrate to a neighbour after deletion", () => {
  const doc = parse("First\n\nSecond\n\nThird");
  const from = doc.firstChild!.nodeSize, to = from + doc.child(1).nodeSize;
  const tr = new Transform(doc).insert(from, parse("Before").content);
  const range = mapTarget({ from, to }, tr.mapping, tr.doc)!;
  expect(tr.doc.textBetween(range.from, range.to)).toBe("Second");
  const gone = new Transform(tr.doc).delete(range.from, range.to);
  expect(mapTarget(range, gone.mapping, gone.doc)).toBeNull();
  const overwritten = new Transform(tr.doc).replaceWith(range.from, range.to, parse("Unrelated").content);
  expect(mapTarget(range, overwritten.mapping, overwritten.doc)).toBeNull();
});

test("a block proposed at the passage start stays with it when paragraphs are pasted just above", () => {
  const doc = parse("Above.\n\nWe utilize words.\n\nEnd.");
  const range = { from: doc.firstChild!.nodeSize, to: doc.firstChild!.nodeSize + doc.child(1).nodeSize };
  const diff = diffDecorations(doc, range, parse("Added first.\n\nWe utilize words.").content);
  // A multi-paragraph paste at the end of "Above." replaces that paragraph's closing token, ending exactly at the passage.
  const pasted = new Slice(Fragment.from([schema.nodes.paragraph!.create(), ...parse("Pasted one.\n\nPasted two.").content.content]), 1, 0);
  const tr = new Transform(doc).step(new ReplaceStep(range.from - 1, range.from, pasted));
  const moved = mapTarget(range, tr.mapping, tr.doc)!;
  expect(tr.doc.textBetween(moved.from, moved.to)).toBe("We utilize words.");
  expect(diff.map(tr.mapping, tr.doc).find().filter(d => d.spec.kind === "insert").map(d => d.from)).toEqual([moved.from]);
});

test("blocks before a passage change its Markdown only through the key that decides when to recheck it", () => {
  const text = (value: string) => schema.nodes.paragraph!.create(null, schema.text(value));
  const kinds = [text("Text."), schema.nodes.paragraph!.create(), ...["# Title", "- item", "1. item", "> quote", "```\ncode\n```", "---"].map(md => parse(md).firstChild!)];
  const contexts: Node[][] = [[]];
  for (let length = 1; length <= 3; length++) {
    for (const context of contexts.filter(c => c.length === length - 1)) for (const kind of kinds) contexts.push([...context, kind]);
  }
  const mismatches: string[] = [];
  for (const passage of [...kinds, text("  Starts indented."), text("1) Looks numbered.")]) {
    const seen = new Map<string, string>();
    for (const context of contexts) {
      const doc = schema.topNodeType.create(null, [...context, passage]);
      const key = JSON.stringify(precedingKey(doc, context.length)), markdown = markdownBlocks(doc, manager).at(-1)!.markdown;
      if (!seen.has(key)) seen.set(key, markdown);
      else if (seen.get(key) !== markdown) mismatches.push(`${passage.type.name} after ${key}: ${JSON.stringify(seen.get(key))} vs ${JSON.stringify(markdown)}`);
    }
  }
  expect(mismatches).toEqual([]);
});

test("the session starts one request per generating entry, aborts, ignores late answers and preserves refine history", () => {
  const states: Session[] = [];
  const calls: { attempt: Attempt; signal: AbortSignal }[] = [];
  const { dispatch, current } = wireSession(s => states.push(s), (attempt, signal) => calls.push({ attempt, signal }));
  dispatch({ _tag: "ask", target });
  dispatch({ _tag: "submit", instruction: "Improve", requestId: "a" });
  dispatch({ _tag: "cancel" });
  dispatch({ _tag: "ask", target });
  dispatch({ _tag: "submit", instruction: "Improve", requestId: "b" });
  dispatch({ _tag: "received", requestId: "a", document, suggestion });
  expect(current()._tag).toBe("generating");
  expect(calls[0]?.signal.aborted).toBe(true);
  dispatch({ _tag: "received", requestId: "b", document, suggestion });
  dispatch({ _tag: "refine", instruction: "shorter", requestId: "c" });
  dispatch({ _tag: "documentChanged" });
  expect(calls).toHaveLength(3);
  expect(calls[2]?.attempt).toMatchObject({ target, history: [{ instruction: suggestion.instruction, replacement: suggestion.replacement }] });
  dispatch({ _tag: "failure", requestId: "c", error: new GeneratorRateLimited() });
  dispatch({ _tag: "dismiss" });
  expect(states.at(-1)).toEqual({ _tag: "stale", suggestion });
});

afterEach(() => vi.unstubAllGlobals());

test.each([{ documentId: otherId }, { baseRevision: 4 }, { target: { from: 0, to: suggestion.original.length } }])(
  "client rejects a valid envelope stamped for a different request", async fields => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ suggestion: { ...suggestion, ...fields } })));
    expect(await Effect.runPromise(Effect.result(postSuggestion(request, new AbortController().signal)))).toMatchObject({ failure: { _tag: "InvalidGeneratorOutput" } });
  },
);

test("client rejects a valid six-unit edit instead of the empty line requested", async () => {
  const range = { from: 2, to: 8 }, markdown = "\n\n&nbsp;";
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ suggestion: { ...suggestion, target: range, original: "&nbsp;" } })));
  expect(await Effect.runPromise(Effect.flip(postSuggestion({ ...request, target: { ...range, emptyLine: true }, markdown }, new AbortController().signal)))).toMatchObject({ _tag: "InvalidGeneratorOutput" });
});

test.each(["markdown", "instruction", "target"])("the client preserves the rejected %s field", async field => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: { _tag: "InvalidRequest", message: `Invalid ${field}.` } }, { status: 400 })));
  expect(await Effect.runPromise(Effect.flip(postSuggestion(request, new AbortController().signal)))).toMatchObject({ _tag: "InvalidRequest", field });
});

test.each([[429, "GeneratorRateLimited"], [503, "GeneratorUnavailable"]] as const)("upstream HTTP %s without an envelope remains a transport failure", async (status, tag) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("upstream response", { status })));
  expect(await Effect.runPromise(Effect.flip(postSuggestion(request, new AbortController().signal)))).toMatchObject({ _tag: tag });
});

test("a lost response body is a transport failure, malformed JSON is invalid output", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(new Response(new ReadableStream({ start(c) { c.error(new TypeError("disconnected")); } })))
    .mockResolvedValueOnce(new Response("not JSON"));
  vi.stubGlobal("fetch", fetcher);
  for (const tag of ["GeneratorUnavailable", "InvalidGeneratorOutput"]) {
    expect(await Effect.runPromise(Effect.flip(postSuggestion(request, new AbortController().signal)))).toMatchObject({ _tag: tag });
  }
});

test("client sends the abort signal and decodes both envelopes without exposing raw network errors", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ suggestion }))
    .mockResolvedValueOnce(Response.json({ error: { _tag: "NoChangeSuggested", message: "unchanged", rationale: "why" } }, { status: 422 }))
    .mockResolvedValueOnce(Response.json({ suggestion: false })).mockRejectedValueOnce(new Error("private details"));
  vi.stubGlobal("fetch", fetch);
  const signal = new AbortController().signal;
  const send = () => Effect.runPromise(Effect.result(postSuggestion(request, signal)));
  expect(await send()).toMatchObject({ success: suggestion });
  expect(fetch.mock.calls[0]).toEqual(["/api/suggestions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request), signal }]);
  expect(await send()).toMatchObject({ failure: { _tag: "NoChangeSuggested", rationale: "why" } });
  expect(await send()).toMatchObject({ failure: { _tag: "InvalidGeneratorOutput" } });
  expect(await send()).toMatchObject({ failure: { _tag: "GeneratorUnavailable" } });
});
