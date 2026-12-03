import { Effect } from "effect";
import type { SyncStore } from "../../../../application/documents";
import type { Document } from "../../../../domain/model";
import type { Transaction } from "@tiptap/pm/state";
import { initProseMirrorDoc, prosemirrorToYDoc, updateYFragment, yXmlFragmentToProsemirrorJSON } from "@tiptap/y-tiptap";
import * as Y from "yjs";
import { Lineage, type Held } from "../../../../domain/collaboration";
import { canonicalMarkdown } from "../markdown/blocks";
import { manuscriptMarkdown, manuscriptSchema } from "../markdown/extensions";

const field = "default";
export const received = Symbol("received"), fromDisk = Symbol("confirmed storage merge");
const textOf = (doc: Y.Doc) => manuscriptSchema.nodeFromJSON(yXmlFragmentToProsemirrorJSON(doc.getXmlFragment(field)));
const encode = (bytes: Uint8Array) => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
};

/** One history. The lineage travels inside its bytes, including in the tab checkpoint. */
export class Manuscript {
  private duringAccept: ((bytes: Uint8Array) => void) | undefined;
  private constructor(readonly doc: Y.Doc, readonly lineage: Lineage) {}

  static seed(markdown: string) {
    const node = markdown.trim() ? manuscriptSchema.nodeFromJSON(manuscriptMarkdown.parse(markdown))
      : manuscriptSchema.topNodeType.create(null, manuscriptSchema.nodes.heading!.create({ level: 1 }));
    const doc = prosemirrorToYDoc(node, field), lineage = Lineage.make(doc.guid);
    doc.getMap("chiri").set("lineage", lineage);
    return new Manuscript(doc, lineage);
  }

  static fromBytes(bytes: Uint8Array, expected?: Lineage) {
    const doc = new Y.Doc();
    try {
      Y.applyUpdate(doc, bytes);
      const name: unknown = doc.getMap("chiri").get("lineage");
      if (typeof name !== "string" || !name || (expected && name !== expected)) throw Error("Unreadable sync lineage");
      textOf(doc).check();
      return new Manuscript(doc, Lineage.make(name));
    } catch (error) { doc.destroy(); throw error; }
  }

  static read(record: string) { return Manuscript.fromBytes(Uint8Array.from(atob(record), ch => ch.charCodeAt(0))); }
  destroy() { this.doc.destroy(); }
  get held(): NonNullable<Held> { return { lineage: this.lineage, state: Y.encodeStateAsUpdate(this.doc) }; }
  snapshot() { return { markdown: canonicalMarkdown(textOf(this.doc), manuscriptMarkdown), sync: encode(this.held.state) }; }
  mergeRecord(record: string) {
    try {
      const other = Manuscript.read(record);
      try { return this.merge(other.held); } finally { other.doc.destroy(); }
    } catch { return false; }
  }
  merge(other: NonNullable<Held>, origin = received) {
    if (other.lineage !== this.lineage) return false;
    if (origin !== fromDisk || !this.contains(other.state)) this.receive(other.state, origin);
    return true;
  }
  matchesMarkdown(markdown: string) {
    const rendered = canonicalMarkdown(textOf(this.doc), manuscriptMarkdown);
    if (rendered === markdown) return true;
    // Adding history to a legacy row deliberately preserves its original Markdown spelling.
    try { return rendered === canonicalMarkdown(manuscriptSchema.nodeFromJSON(manuscriptMarkdown.parse(markdown)), manuscriptMarkdown); }
    catch { return false; }
  }
  contains(update: Uint8Array) { return Y.snapshotContainsUpdate(Y.snapshot(this.doc), update); }
  receive(bytes: Uint8Array, origin = received) {
    if (origin === received && this.duringAccept) this.duringAccept(bytes);
    else Y.applyUpdate(this.doc, bytes, origin);
  }
  // Only the store confirms the Accept. A peer's reconnect snapshot can contain both its echo and unrelated typing.
  deferEcho(update: Uint8Array) {
    const base = this.held.state, proposed = new Y.Doc(), visible = new Y.Doc(), peers = new Y.Doc();
    for (const fork of [proposed, visible, peers]) Y.applyUpdate(fork, base);
    Y.applyUpdate(proposed, update);
    // The first fork emits only what is new beyond the proposal (including deletions). The second emits only
    // what integrates without it. Neither its missing dependencies nor any proposed bytes enter the tab checkpoint.
    proposed.on("update", bytes => Y.applyUpdate(visible, bytes));
    visible.on("update", bytes => Y.applyUpdate(this.doc, bytes, received));
    const local = (bytes: Uint8Array, origin: unknown) => {
      if (origin !== received) { Y.applyUpdate(visible, bytes); Y.applyUpdate(proposed, bytes); }
    };
    this.doc.on("update", local);
    this.duringAccept = bytes => { Y.applyUpdate(peers, bytes); Y.applyUpdate(proposed, bytes); };
    return () => {
      this.duringAccept = undefined; this.doc.off("update", local);
      this.receive(Y.encodeStateAsUpdate(peers)); // Release only what the peers really sent, never the private proposal.
      for (const fork of [proposed, visible, peers]) fork.destroy();
    };
  }

  // Keep a competing tab's merge private until the write succeeds. Refusal must leave the live draft alone.
  save(store: SyncStore, base: Document, current: () => boolean, exit: boolean) {
    const fork = Manuscript.fromBytes(this.held.state);
    return store.save(base, fork, current, exit)
      .pipe(Effect.tap(() => Effect.sync(() => this.merge(fork.held, fromDisk))),
        Effect.tapErrorTag("RevisionConflict", () => store.backup(this.snapshot())), Effect.ensuring(Effect.sync(() => fork.doc.destroy())));
  }

  // Stage the actual steps on the same character identities, not a re-parse of the proposed Markdown.
  stage(transaction: Transaction) {
    const copy = Manuscript.fromBytes(this.held.state), fragment = copy.doc.getXmlFragment(field);
    const { doc, meta } = initProseMirrorDoc(fragment, transaction.doc.type.schema);
    try {
      if (!doc.eq(transaction.before)) throw Error("Accept no longer starts at the current text");
      const target = transaction.steps.reduce((node, step) => {
        const next = step.apply(node);
        if (!next.doc) throw Error("Accept no longer applies");
        return next.doc;
      }, doc);
      updateYFragment(copy.doc, fragment, target, meta);
      return { copy, update: Y.encodeStateAsUpdate(copy.doc, Y.encodeStateVector(this.doc)) };
    } catch (error) { copy.doc.destroy(); throw error; }
  }
}
