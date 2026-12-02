import { MarkdownManager } from "@tiptap/markdown";
import { getSchema } from "@tiptap/react";
import { expect, test } from "vitest";
import { copy } from "../../../src/adapters/inbound/editor/copy";
import { fold, listing, savedWhen, titledMarkdown } from "../../../src/adapters/inbound/editor/documents/listing";
import { extensions } from "../../../src/adapters/inbound/editor/markdown/extensions";
import type { DocumentSummary } from "../../../src/application/ports/document-repository";
import { DocumentId } from "../../../src/domain/model";
import { documentOpening, documentTitle } from "../../../src/domain/title";

const summary = (n: number, title: string | null, opening = "", savedAt: number | null = 10_000 - n): DocumentSummary =>
  ({ id: DocumentId.make(`00000000-0000-4000-8000-${String(n).padStart(12, "0")}`), title, opening, savedAt });
const seeds = summary(1, "A shelf for spare seeds", "We are able to make use of the seed shelf.");
const swap = summary(2, "Seed swap", "We utilize very clear words.");
const cafe = summary(3, "Café list", "Beans.");
const untitled = summary(4, null, "Bring envelopes and a pen that works in the cold.");
const blank = summary(5, null, "");
const all = [seeds, swap, cafe, untitled, blank];
const titles = (rows: readonly DocumentSummary[]) => rows.map(row => row.title ?? row.opening);

test("the slip lists the other documents: the one the writer came from first, then as list() gives them; never this one or the blank sheet", () => {
  const { others, mark, line, here } = listing(all, seeds, cafe.id, "");
  expect(titles(others)).toEqual(["Café list", "Seed swap", untitled.opening]);
  expect([mark, line, here]).toEqual([0, null, true]);
  expect(titles(listing(all, seeds, null, "").others)).toEqual(["Seed swap", "Café list", untitled.opening]);
  // On a sheet with no document, every document but the blank one.
  expect(titles(listing(all, null, null, "").others)).toEqual(["A shelf for spare seeds", "Seed swap", "Café list", untitled.opening]);
});

test("the field finds a name, or an untitled document's first words, case and accents aside; a titled one is not found by its words", () => {
  expect(titles(listing(all, null, null, "SEED").others)).toEqual(["A shelf for spare seeds", "Seed swap"]);
  expect(titles(listing(all, null, null, "cafe").others)).toEqual(["Café list"]);
  expect(titles(listing(all, null, null, "  envelopes ").others)).toEqual([untitled.opening]);
  expect(listing(all, null, null, "clear words").others).toEqual([]);
  expect(fold("Ça Ü ñ É")).toBe("ca u n e");
});

test("a typed name no document has becomes New document “name”, marked only once a key reaches it", () => {
  const none = listing(all, seeds, null, "Letter to the council");
  expect(none).toMatchObject({ others: [], named: "Letter to the council", line: copy["documents.none"], mark: null });
  const some = listing(all, seeds, null, "Seed");
  expect(some).toMatchObject({ named: "Seed", line: null, mark: 0 });
  // A name a document already has, this one included, is no new document's.
  expect(listing(all, seeds, null, "seed SWAP").named).toBeNull();
  expect(listing(all, seeds, null, "a shelf for spare seeds")).toMatchObject({ named: null, line: null, others: [] });
  expect(listing(all, seeds, null, "cafe list").named).toBeNull();
  expect(listing(all, seeds, null, "   ").named).toBeNull();
});

test("a name typed whole marks that document, even when a newer one also holds the words", () => {
  const notes = summary(6, "Seed swap notes", "", 20_000);
  expect(titles(listing([notes, ...all], seeds, null, "seed swap").others)).toEqual(["Seed swap notes", "Seed swap"]);
  expect(listing([notes, ...all], seeds, null, "SEED SWAP")).toMatchObject({ mark: 1, named: null });
  expect(listing([notes, ...all], seeds, null, "seed sw")).toMatchObject({ mark: 0, named: "seed sw" });
  // The open document's own name, typed whole, marks nothing: there is nowhere for Enter to go.
  expect(listing([notes, ...all], swap, null, "seed swap")).toMatchObject({ mark: null, named: null });
  expect(titles(listing([notes, ...all], swap, null, "seed swap").others)).toEqual(["Seed swap notes"]);
});

test("the line says what there is: no others, nothing at all, a list that cannot be read or is loading, or nothing yet", () => {
  expect(listing([seeds], seeds, null, "")).toMatchObject({ others: [], line: copy["documents.noOthers"], mark: 0 });
  expect(listing([blank], blank, null, "")).toMatchObject({ here: false, line: copy["documents.empty"], mark: 0 });
  expect(listing([], null, null, "")).toMatchObject({ line: copy["documents.empty"], mark: 0 });
  expect(listing("unreadable", seeds, null, "")).toMatchObject({ others: [], line: copy["documents.unreadable"], mark: 0 });
  expect(listing("loading", seeds, null, "")).toMatchObject({ others: [], line: copy["documents.loading"], mark: null });
  // Before the list arrives nothing is marked, so a quick Enter cannot start a document in place of switching back.
  expect(listing("waiting", seeds, null, "")).toMatchObject({ others: [], line: null, mark: null });
});

test("a save time reads as people say it, in the reader's locale", () => {
  const now = new Date(2026, 11, 2, 15, 30).getTime(), at = (...parts: [number, number, number, number, number]) => new Date(...parts).getTime();
  expect(savedWhen(null, now)).toBe(copy["documents.undated"]);
  expect(savedWhen(now - 30_000, now)).toBe(copy["documents.justNow"]);
  expect(savedWhen(now + 5_000, now)).toBe(copy["documents.justNow"]);
  expect(savedWhen(at(2026, 11, 2, 9, 5), now)).toBe(new Date(at(2026, 11, 2, 9, 5)).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }));
  expect(savedWhen(at(2026, 11, 1, 23, 59), now)).toBe(copy["documents.yesterday"]);
  expect(savedWhen(at(2026, 10, 28, 12, 0), now)).toBe(new Date(at(2026, 10, 28, 12, 0)).toLocaleDateString(undefined, { weekday: "long" }));
  expect(savedWhen(at(2026, 10, 20, 12, 0), now)).toBe(new Date(at(2026, 10, 20, 12, 0)).toLocaleDateString(undefined, { day: "numeric", month: "short" }));
  expect(savedWhen(at(2025, 11, 20, 12, 0), now)).toBe(new Date(at(2025, 11, 20, 12, 0)).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }));
});

test("a document named from the slip is written as the editor writes it, and its title is the name, whatever the name holds", () => {
  const schema = getSchema(extensions), manager = new MarkdownManager({ extensions });
  expect(titledMarkdown("Letter to the council", schema, manager)).toBe("# Letter to the council\n\n");
  for (const name of ["Letter to the council", "Issue #", "C# ##", "*not bold* and _not_ `code`", "[not a link](x)", "café 😀 & <tag>", "1. not a list"]) {
    const markdown = titledMarkdown(name, schema, manager);
    expect([documentTitle(markdown), documentOpening(markdown)], markdown).toEqual([name, ""]);
    const parsed = schema.nodeFromJSON(manager.parse(markdown));
    expect(parsed.childCount, markdown).toBe(2);
    expect([parsed.firstChild!.type.name, parsed.firstChild!.textContent, parsed.lastChild!.type.name, parsed.lastChild!.content.size]).toEqual(["heading", name, "paragraph", 0]);
  }
});
