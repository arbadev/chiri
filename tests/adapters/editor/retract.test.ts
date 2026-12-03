import { EditorState } from "@tiptap/pm/state";
import { initProseMirrorDoc, undo, ySyncPlugin, yUndoPlugin } from "@tiptap/y-tiptap";
import { Effect } from "effect";
import { expect, test } from "vitest";
import * as Y from "yjs";
import { Manuscript } from "../../../src/adapters/inbound/editor/collaboration/manuscript";
import { manuscriptSchema } from "../../../src/adapters/inbound/editor/markdown/extensions";
import { document as base } from "../../fixtures/eng-2";

const append = (copy: Manuscript, text: string) => {
  const paragraph = copy.doc.getXmlFragment("default").get(1) as Y.XmlElement;
  const content = paragraph.get(0) as Y.XmlText;
  content.insert(content.length, text);
};

test("steps a server stored after the writer let them go leave the text, and stay out when the stored history returns", () => {
  const live = Manuscript.seed("# Proposal\n\nOriginal words.");
  // The Accept's steps, staged on a copy as the editor does, and the server's history once that write landed.
  const stored = Manuscript.fromBytes(live.held.state);
  append(stored, " Accepted.");
  const steps = Y.encodeStateAsUpdate(stored.doc, Y.encodeStateVector(live.doc));
  append(live, " Typed meanwhile.");
  live.withdraw(steps);
  const checkpoint = Manuscript.read(live.snapshot().sync);
  checkpoint.merge(stored.held);
  expect(checkpoint.snapshot().markdown).toBe("# Proposal\n\nOriginal words. Typed meanwhile."); checkpoint.destroy();
  live.publishRetraction();
  expect(live.snapshot().markdown).toBe("# Proposal\n\nOriginal words. Typed meanwhile.");
  expect(live.merge(stored.held)).toBe(true);
  expect(live.snapshot().markdown).toBe("# Proposal\n\nOriginal words. Typed meanwhile.");
  // Another writer that merges both histories ends with the same text.
  const other = Manuscript.fromBytes(stored.held.state);
  expect(other.merge(live.held)).toBe(true);
  expect(other.snapshot().markdown).toBe(live.snapshot().markdown);
  for (const copy of [live, stored, other]) copy.destroy();
});

test.each([false, true])("a replaced passage keeps typing inside it; confirmed by a relay update before its reply: %s", relayed => {
  const live = Manuscript.seed("# Proposal\n\nMy old words."), stored = Manuscript.fromBytes(live.held.state);
  const passage = (copy: Manuscript) => (copy.doc.getXmlFragment("default").get(1) as Y.XmlElement).get(0) as Y.XmlText;
  stored.doc.transact(() => { passage(stored).delete(3, 3); passage(stored).insert(3, "new"); });
  const steps = Y.encodeStateAsUpdate(stored.doc, Y.encodeStateVector(live.doc));
  passage(live).insert(4, "X"); // Through the middle of the characters this Accept replaces.
  live.withdraw(steps);
  if (relayed) {
    const stop = live.watchFor(steps, () => { stop(); live.publishRetraction(); });
    live.merge(stored.held);
  } else live.publishRetraction();
  live.merge(stored.held);
  stored.merge(live.held);
  for (const copy of [live, stored]) { expect(copy.snapshot().markdown).toBe("# Proposal\n\nMy oXld words."); copy.destroy(); }
});

test.each([false, true])("withdrawing a replacement never revives letters the writer deleted, reject first: %s", rejectFirst => {
  const live = Manuscript.seed("My old words."), stored = Manuscript.fromBytes(live.held.state);
  const text = (copy: Manuscript) => (copy.doc.getXmlFragment("default").get(0) as Y.XmlElement).get(0) as Y.XmlText;
  stored.doc.transact(() => { text(stored).delete(3, 3); text(stored).insert(3, "new"); });
  const steps = Y.encodeStateAsUpdate(stored.doc, Y.encodeStateVector(live.doc));
  if (rejectFirst) live.withdraw(steps);
  live.doc.transact(() => { text(live).delete(4, 1); text(live).insert(4, "X"); });
  if (!rejectFirst) live.withdraw(steps);
  const checkpoint = Manuscript.read(live.snapshot().sync);
  checkpoint.merge(stored.held);
  const stop = live.watchFor(steps, () => { stop(); live.publishRetraction(); });
  live.merge(stored.held); stored.merge(live.held);
  for (const copy of [live, stored, checkpoint]) { expect(copy.snapshot().markdown).toBe("My oXd words."); copy.destroy(); }
});

test("a lost Accept reply, a relayed confirmation and a reload during the ordinary save restore each letter once", () => {
  const live = Manuscript.seed("My old words."), server = Manuscript.fromBytes(live.held.state);
  const text = (copy: Manuscript) => (copy.doc.getXmlFragment("default").get(0) as Y.XmlElement).get(0) as Y.XmlText;
  server.doc.transact(() => { text(server).delete(3, 3); text(server).insert(3, "new"); });
  const steps = Y.encodeStateAsUpdate(server.doc, Y.encodeStateVector(live.doc));
  const stop = live.watchFor(steps, () => { stop(); live.publishRetraction(); });
  live.doc.transact(() => { text(live).delete(4, 1); text(live).insert(4, "X"); });
  live.withdraw(steps);
  const previousCheckpoint = live.snapshot();
  Effect.runSync(live.save({ backup: () => Effect.void, adopt: () => Effect.succeed(base), save: (_, history) => Effect.sync(() => {
    expect(history.mergeRecord(server.snapshot().sync)).toBe(true);
    const written = history.snapshot(), reopened = Manuscript.read(written.sync);
    // The ordinary write committed. Before its reply A reloads, or B relays the earlier Accept to the still-live A.
    expect(reopened.mergeRecord(previousCheckpoint.sync)).toBe(true);
    expect(reopened.mergeRecord(live.snapshot().sync)).toBe(true);
    expect(reopened.snapshot().markdown).toBe("My oXd words."); reopened.destroy();
    live.merge(server.held); server.mergeRecord(written.sync);
    return base;
  }) }, base, () => true, false));
  server.merge(live.held);
  for (const copy of [live, server]) { expect(copy.snapshot().markdown).toBe("My oXd words."); copy.destroy(); }
});

test("a text-neutral withdrawal with no stored Accept wins a real revision check before forgetting the pending write", () => {
  const live = Manuscript.seed("# Proposal\n\nOriginal."), draft = Manuscript.fromBytes(live.held.state);
  const prior = live.snapshot(), settled: boolean[] = [];
  append(draft, " Accepted.");
  const steps = Y.encodeStateAsUpdate(draft.doc, Y.encodeStateVector(live.doc));
  const stop = live.watchFor(steps, landed => { settled.push(landed); stop(); });
  live.withdraw(steps);
  Effect.runSync(live.save({ backup: () => Effect.void, adopt: () => Effect.succeed(base), save: (_, history) => Effect.sync(() => {
    expect(history.mergeRecord(prior.sync)).toBe(true);
    expect(history.snapshot().markdown).toBe(prior.markdown);
    expect(history.snapshot().sync).not.toBe(prior.sync); // saveMerged cannot take its no-write shortcut.
    expect(settled).toEqual([]);
    return base;
  }) }, base, () => true, false));
  expect(settled).toEqual([false]); expect(live.snapshot().markdown).toBe(prior.markdown);
  live.destroy(); draft.destroy();
});

// shortcut: withdrawing or undoing an accepted change restores everything that change removed, including a character the other writer deleted meanwhile, because the sync library records that a character is deleted but not by whom; upgrade by keeping the original character identities for an Accept that is still waiting for its acknowledgement
test.each(["withdraw", "ordinary Undo"])("%s before receiving a peer's overlapping replacement restores the shared deletion but keeps their insertion", choice => {
  const a = Manuscript.seed("My old words."), b = Manuscript.fromBytes(a.held.state);
  const fragment = a.doc.getXmlFragment("default"), accepted = Symbol("confirmed local accept");
  const state = EditorState.create({ doc: initProseMirrorDoc(fragment, manuscriptSchema).doc,
    plugins: [ySyncPlugin(fragment), yUndoPlugin({ trackedOrigins: [accepted] })] });
  const { copy: stored, update } = a.stage(state.tr.insertText("new", 4, 7));
  expect(stored.snapshot().markdown).toBe("My new words.");
  if (choice === "ordinary Undo") Y.applyUpdate(a.doc, update, accepted);

  // B replaces the still-visible l with X. Its deletion alone adds no evidence to the already committed Accept.
  const before = stored.held.state, text = (b.doc.getXmlFragment("default").get(0) as Y.XmlElement).get(0) as Y.XmlText;
  text.delete(4, 1); stored.merge(b.held);
  expect(stored.held.state).toEqual(before);
  text.insert(4, "X"); stored.merge(b.held);
  expect(b.snapshot().markdown).toBe("My oXd words.");

  if (choice === "ordinary Undo") expect(undo(state)).toBe(true); // The collaboration editor's Mod-Z command.
  else {
    a.withdraw(update);
    const stop = a.watchFor(update, () => { stop(); a.publishRetraction(); });
  }
  a.merge(stored.held); stored.merge(a.held); b.merge(stored.held);
  for (const copy of [a, b, stored]) { expect(copy.snapshot().markdown).toBe("My oldX words."); copy.destroy(); }
});
