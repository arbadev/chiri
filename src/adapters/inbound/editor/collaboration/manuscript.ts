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
  private correction: { steps: Uint8Array; cached?: { base: Uint8Array; undo: Uint8Array } } | undefined;
  private watching: { inspect(bytes: Uint8Array): void; ruledOut(): void } | undefined;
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
  private get checkpoint() {
    const base = this.held.state, correction = this.correction;
    if (!correction) return base;
    // Repeated checkpoints of the same draft must carry the very same restored character IDs.
    const cached = correction.cached;
    if (cached && base.length === cached.base.length && base.every((byte, i) => byte === cached.base[i])) return cached.undo;
    const fork = Manuscript.fromBytes(base), origin = Symbol("retracted");
    const steps = new Y.UndoManager(fork.doc.getXmlFragment(field), { trackedOrigins: new Set([origin]) });
    try {
      Y.applyUpdate(fork.doc, correction.steps, origin); steps.undo();
      const undo = fork.held.state; correction.cached = { base, undo }; return undo;
    }
    finally { steps.destroy(); fork.destroy(); }
  }
  snapshot() { return { markdown: canonicalMarkdown(textOf(this.doc), manuscriptMarkdown), sync: encode(this.checkpoint) }; }
  mergeRecord(record: string) {
    try {
      const other = Manuscript.read(record);
      try { return this.merge(other.held); } finally { other.doc.destroy(); }
    } catch { return false; }
  }
  merge(other: NonNullable<Held>, origin = received) {
    if (other.lineage !== this.lineage) return false;
    this.receive(other.state, origin);
    return true;
  }
  receive(bytes: Uint8Array, origin = received) {
    this.watching?.inspect(bytes);
    Y.applyUpdate(this.doc, bytes, origin);
  }

  // A peer's save can bring our submitted Accept back before its HTTP reply. Confirm it as our own undoable edit
  // before the binding displays the peer's changes. Never infer a confirmation just from matching Markdown.
  watchFor(update: Uint8Array, settle: (landed: boolean) => void) {
    const probe = Manuscript.fromBytes(this.held.state);
    this.watching = {
      inspect(bytes) {
        Y.applyUpdate(probe.doc, bytes);
        if (Y.snapshotContainsUpdate(Y.snapshot(probe.doc), update)) settle(true);
      },
      ruledOut: () => { this.correction = undefined; settle(false); },
    };
    return () => { this.watching = undefined; probe.destroy(); };
  }

  // The view does not contain the staged update: prepare the inverse *before* integrating any evidence of it.
  // Apply the writer's latest edits first. A character they too deleted must not be resurrected by undoing the Accept.
  withdraw(update: Uint8Array) { this.correction = { steps: update }; }

  publishRetraction() {
    const confirmed = this.correction?.steps;
    if (!confirmed) return;
    const undo = this.checkpoint; this.correction = undefined;
    // Let the binding map the confirmed replacement and its undo separately; a text-identical update can hide a lost overlay.
    this.receive(confirmed, fromDisk); this.receive(undo, fromDisk);
  }

  // Keep a competing tab's merge private until the write succeeds. Refusal must leave the live draft alone.
  save(store: SyncStore, base: Document, current: () => boolean, exit: boolean) {
    const fork = Manuscript.fromBytes(this.held.state);
    // A read after a lost reply is evidence too. Settle the Accept on the live copy once, *before* writing.
    // Sending a private checkpoint's undo would give storage and the relay two different IDs for the restored letters.
    const watching = this.watching;
    const history = watching ? {
      snapshot: () => fork.snapshot(),
      mergeRecord: (record: string) => {
        if (!fork.mergeRecord(record)) return false;
        this.watching?.inspect(fork.held.state);
        fork.merge(this.held);
        // A text-neutral Reject still needs a real CAS: after it wins the older PUT cannot arrive later.
        if (this.watching === watching) fork.doc.getMap("chiri").set("saveFence", true);
        return true;
      },
    } : fork;
    return store.save(base, history, current, exit)
      .pipe(Effect.tap(() => Effect.sync(() => {
        if (watching && this.watching === watching) watching.ruledOut();
        this.merge(fork.held, fromDisk);
      })),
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
