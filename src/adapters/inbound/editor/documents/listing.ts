import type { MarkdownManager } from "@tiptap/markdown";
import type { Schema } from "@tiptap/pm/model";
import type { DocumentSummary } from "../../../../application/ports/document-repository";
import { copy } from "../copy";
import { canonicalMarkdown } from "../markdown/blocks";

type Named = Pick<DocumentSummary, "title" | "opening">;
// The document on screen as it stands, or null on a sheet that holds none.
export type Current = (Named & { readonly id: string }) | null;
// Before the list arrives the slip shows nothing of it; past 150 ms, that it is loading.
export type Found = ReadonlyArray<DocumentSummary> | "waiting" | "loading" | "unreadable";

// The list is on its way: before 150 ms, then while it shows that it is loading.
export const arriving = (found: Found) => found === "waiting" || found === "loading";
// Case and accents aside: "cafe" finds "Café".
export const fold = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// An empty document is the one blank sheet: never listed, and New document goes back to it.
export const isBlank = ({ title, opening }: Named) => title === null && opening === "";
// What a row shows of a document, and what the field finds it by: its title, or an untitled document's first words.
const shown = ({ title, opening }: Named) => title ?? opening;

/**
 * The slip's list for a query: the other documents (the one the writer came from first, then newest first, as list()
 * gives them), the name New document would take, the line that says what there is, and the row marked to begin with.
 */
export function listing(found: Found, current: Current, cameFrom: string | null, query: string, shared = false) {
  const asked = fold(query.trim()), all = typeof found === "string" ? [] : found;
  const listed = all.filter(document => !isBlank(document) && document.id !== current?.id);
  const others = listed.filter(document => fold(shown(document)).includes(asked))
    .sort((a, b) => Number(b.id === cameFrom) - Number(a.id === cameFrom));
  // A typed name becomes a new document's only when no document, this one included, has it already.
  const names = [...listed, ...(current ? [current] : [])].flatMap(({ title }) => title === null ? [] : [fold(title)]);
  const named = asked && !names.includes(asked) ? query.trim() : null;
  const here = current !== null && !isBlank(current);
  const line = found === "unreadable" || "unreadable" in all ? copy[shared ? "documents.sharedUnreadable" : "documents.unreadable"] : found === "loading" ? copy["documents.loading"]
    : found === "waiting" || others.length ? null
    : asked ? (here && fold(shown(current)).includes(asked) ? null : copy["documents.none"])
    : here ? copy["documents.noOthers"] : copy["documents.empty"];
  // Enter switches back, goes to the document whose name was typed whole, or starts the one new document there is to
  // start. A typed name that matches nothing marks nothing, so a new document from it takes a deliberate arrow key; the
  // open document's own name marks nothing, since Enter has nowhere to go; and nothing is marked until the list is in,
  // so Ctrl/⌘ O and a quick Enter never start a document in place of switching back.
  const exact = others.findIndex(document => fold(shown(document)) === asked);
  const itself = !!asked && exact < 0 && current !== null && fold(shown(current)) === asked;
  const mark = arriving(found) || (asked && !others.length) || itself ? null : Math.max(0, exact);
  return { others, named, here, line, mark };
}

const day = 86_400_000;
const midnight = (time: Date) => new Date(time.getFullYear(), time.getMonth(), time.getDate()).getTime();

// When a document was saved, in the reader's locale: within a minute, today's time, yesterday, a weekday within the week,
// then day and month, with the year once it differs.
export function savedWhen(savedAt: number | null, now = Date.now()) {
  if (savedAt === null) return copy["documents.undated"];
  if (now - savedAt < 60_000) return copy["documents.justNow"];
  const then = new Date(savedAt), today = new Date(now), days = Math.round((midnight(today) - midnight(then)) / day);
  if (days <= 0) return then.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (days === 1) return copy["documents.yesterday"];
  if (days < 7) return then.toLocaleDateString(undefined, { weekday: "long" });
  return then.toLocaleDateString(undefined, { day: "numeric", month: "short", ...then.getFullYear() !== today.getFullYear() && { year: "numeric" } });
}

// A document named from the slip, written as the editor writes it: the name as its title, and an empty first line below.
export function titledMarkdown(name: string, schema: Schema, manager: MarkdownManager) {
  const { doc, heading, paragraph } = schema.nodes;
  return canonicalMarkdown(doc!.create(null, [heading!.create({ level: 1 }, schema.text(name)), paragraph!.create()]), manager);
}
