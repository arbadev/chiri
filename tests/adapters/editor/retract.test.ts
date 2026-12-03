import { EditorState } from "@tiptap/pm/state";
import { initProseMirrorDoc, undo, ySyncPlugin, yUndoPlugin } from "@tiptap/y-tiptap";
import { Effect } from "effect";
import { expect, test } from "vitest";
import * as Y from "yjs";
import { Manuscript } from "../../../src/adapters/inbound/editor/collaboration/manuscript";
import { saveSharedAccept } from "../../../src/adapters/inbound/editor/collaboration/shared-accept";
import { manuscriptSchema } from "../../../src/adapters/inbound/editor/markdown/extensions";
import { makeInMemoryRepository } from "../../../src/adapters/outbound/document/in-memory";
import { DocumentRepository } from "../../../src/application/ports/document-repository";
import { RepositoryError } from "../../../src/domain/errors";
import { Revision } from "../../../src/domain/model";
import { document as fixture } from "../../fixtures/eng-2";

const words = "My old words.", base = { ...fixture, markdown: words }, accepted = Symbol("confirmed local accept");
const letters = (m: Manuscript) => (m.doc.getXmlFragment("default").get(0) as Y.XmlElement).get(0) as Y.XmlText;
function editor(m: Manuscript) {
  const fragment = m.doc.getXmlFragment("default");
  return EditorState.create({ doc: initProseMirrorDoc(fragment, manuscriptSchema).doc,
    plugins: [ySyncPlugin(fragment), yUndoPlugin({ trackedOrigins: [accepted] })] });
}

test.each([false, true])("a never-stored Accept that only deletes cannot undo the peer’s same deletion (reopen: %s)", reopen => {
  const a = Manuscript.seed(words), b = Manuscript.fromBytes(a.held.state), server = Manuscript.fromBytes(a.held.state);
  const before = a.snapshot(), staged = a.stage(editor(a).tr.delete(5, 6)), release = a.deferEcho(staged.update);
  expect(staged.copy.snapshot().markdown).toBe("My od words.");
  letters(b).delete(4, 1); server.merge(b.held); a.merge(b.held);
  expect(a.snapshot()).toEqual(before);
  const view = reopen ? Manuscript.read(a.snapshot().sync) : a;
  release(); view.merge(server.held); server.merge(view.held);
  for (const copy of new Set([a, b, view, server])) { expect(copy.snapshot().markdown).toBe("My od words."); copy.destroy(); }
  staged.copy.destroy();
});

test.each([false, true])("a checkpoint while an uncommitted replacement waits contains neither it nor an inverse (peer replaces too: %s)", replace => {
  const a = Manuscript.seed(words), b = Manuscript.fromBytes(a.held.state), before = a.snapshot();
  const staged = a.stage(editor(a).tr.insertText("new", 4, 7));
  expect(staged.copy.snapshot().markdown).toBe("My new words."); expect(a.snapshot()).toEqual(before);
  const reopened = Manuscript.read(a.snapshot().sync); a.destroy(); staged.copy.destroy();
  letters(b).delete(4, 1); if (replace) letters(b).insert(4, "X");
  reopened.merge(b.held); b.merge(reopened.held);
  for (const copy of [b, reopened]) { expect(copy.snapshot().markdown).toBe(replace ? "My oXd words." : "My od words."); copy.destroy(); }
});

test.each([false, true])("a confirmed replacement has one Undo even when echoed before its reply: %s", echoed => {
  const a = Manuscript.seed(words), state = editor(a), b = Manuscript.fromBytes(a.held.state);
  const staged = a.stage(state.tr.insertText("new", 4, 7)), release = a.deferEcho(staged.update);
  // Another writer's unrelated typing is not held for our HTTP reply.
  letters(b).insert(words.length, " B typed."); a.merge(b.held); expect(a.snapshot().markdown).toBe(`${words} B typed.`);
  if (echoed) { b.merge(staged.copy.held); a.merge(b.held); expect(a.snapshot().markdown).toBe(`${words} B typed.`); }
  Y.applyUpdate(a.doc, staged.update, accepted); release(); a.merge(staged.copy.held); b.merge(a.held);
  expect(b.snapshot().markdown).toBe("My new words. B typed."); expect(undo(state)).toBe(true); b.merge(a.held);
  for (const copy of [a, b]) { expect(copy.snapshot().markdown).toBe(`${words} B typed.`); copy.destroy(); } staged.copy.destroy();
});

for (const outcome of ["acknowledged", "stored, reply lost", "not stored, reply lost", "fence loses to delayed PUT"] as const) {
  test(`confirm the result from the store without resending the staged steps: ${outcome}`, async () => {
    const a = Manuscript.seed(words), state = editor(a), staged = a.stage(state.tr.insertText("new", 4, 7));
    const repo = makeInMemoryRepository(); Effect.runSync(repo.create(base)); Effect.runSync(repo.saveEntry(base, a.snapshot().sync, base.revision));
    let puts = 0, checks = 0;
    const next = saveSharedAccept(base, a, staged, () => true, () => true, () => Y.applyUpdate(a.doc, staged.update, accepted), () => checks++);
    const result = await Effect.runPromise(Effect.result(next.pipe(Effect.provideService(DocumentRepository, { ...repo,
      saveEntry: (doc, bytes, at) => Effect.gen(function*() {
        puts++;
        if (puts === 1 && outcome !== "acknowledged") {
          if (outcome === "stored, reply lost") yield* repo.saveEntry(doc, bytes, at);
          return yield* Effect.fail(new RepositoryError());
        }
        if (puts === 2) {
          expect(doc.markdown).toBe(words); expect(bytes).toBe(a.snapshot().sync);
          if (outcome === "fence loses to delayed PUT") yield* repo.saveEntry({ ...doc, markdown: "My new words." }, staged.copy.snapshot().sync, at);
        }
        return yield* repo.saveEntry(doc, bytes, at);
      }),
    }))));
    expect(checks).toBe(outcome === "acknowledged" ? 0 : 1);
    const stored = Effect.runSync(repo.getEntry(base.id)), refused = outcome === "not stored, reply lost";
    expect(result._tag).toBe(refused ? "Failure" : "Success"); expect(puts).toBe(refused || outcome === "fence loses to delayed PUT" ? 2 : 1);
    expect(stored.document.revision).toBe(base.revision + 1); expect(stored.document.markdown).toBe(refused ? words : "My new words.");
    expect(a.snapshot().markdown).toBe(stored.document.markdown); a.destroy(); staged.copy.destroy();
  });
}

test.each(["acknowledged", "stored but unanswered", "peer already deleted"] as const)("a deletion has a local Undo only when attributed: %s", async outcome => {
  const a = Manuscript.seed(words), state = editor(a), staged = a.stage(state.tr.delete(5, 6)), repo = makeInMemoryRepository();
  Effect.runSync(repo.create(base)); Effect.runSync(repo.saveEntry(base, a.snapshot().sync, base.revision));
  if (outcome === "peer already deleted") {
    const peer = Manuscript.fromBytes(a.held.state); letters(peer).delete(4, 1);
    const { markdown, sync } = peer.snapshot();
    Effect.runSync(repo.saveEntry({ ...base, markdown, revision: Revision.make(base.revision + 1) }, sync, base.revision)); peer.destroy();
  }
  let owned: boolean | undefined;
  const operation = saveSharedAccept(base, a, staged, () => true, () => true, own => {
    owned = own; if (own) Y.applyUpdate(a.doc, staged.update, accepted); a.merge(staged.copy.held);
  }, () => {});
  await Effect.runPromise(operation.pipe(Effect.provideService(DocumentRepository, { ...repo,
    saveEntry: (doc, bytes, at) => repo.saveEntry(doc, bytes, at).pipe(Effect.flatMap(stored =>
      outcome === "stored but unanswered" ? Effect.fail(new RepositoryError()) : Effect.succeed(stored))),
  })));
  expect(owned).toBe(outcome === "acknowledged"); expect(a.snapshot().markdown).toBe("My od words.");
  undo(state); expect(a.snapshot().markdown).toBe(owned ? words : "My od words."); a.destroy(); staged.copy.destroy();
});

test.each([false, true])("a damaged recovery read after a lost reply never sends the submitted change again (advanced: %s)", async advanced => {
  const a = Manuscript.seed(words), staged = a.stage(editor(a).tr.insertText("new", 4, 7)), repo = makeInMemoryRepository();
  Effect.runSync(repo.create(base)); Effect.runSync(repo.saveEntry(base, a.snapshot().sync, base.revision));
  let reads = 0, proposals = 0, shown = false;
  const save = saveSharedAccept(base, a, staged, () => true, () => true, () => { shown = true; }, () => {});
  const result = await Effect.runPromise(Effect.result(save.pipe(Effect.provideService(DocumentRepository, { ...repo,
    getEntry: id => Effect.map(repo.getEntry(id), entry => ++reads === 2 ? { sync: "AAAA", document: advanced
      ? { ...entry.document, revision: Revision.make(base.revision + 1) } : entry.document } : entry),
    saveEntry: (doc, sync, at) => Effect.suspend(() => doc.markdown !== words && ++proposals === 1
      ? Effect.fail(new RepositoryError()) : repo.saveEntry(doc, sync, at)),
  }))));
  expect(proposals).toBe(1); expect(result).toMatchObject({ _tag: "Failure", failure: { _tag: advanced ? "RevisionConflict" : "RepositoryError" } });
  expect(shown).toBe(false);
  expect(Effect.runSync(repo.getEntry(base.id)).document.markdown).toBe(words); a.destroy(); staged.copy.destroy();
});

// shortcut: ordinary Undo restores everything the Accept removed, including a character the other writer deleted meanwhile, because the sync library records that a character is deleted but not by whom; upgrade if the editor needs independent delete intent.
test("ordinary Undo before receiving a peer's overlapping replacement restores the shared deletion but keeps their insertion", () => {
  const a = Manuscript.seed(words), b = Manuscript.fromBytes(a.held.state), state = editor(a);
  const { copy: stored, update } = a.stage(state.tr.insertText("new", 4, 7));
  expect(stored.snapshot().markdown).toBe("My new words."); Y.applyUpdate(a.doc, update, accepted);
  const before = stored.held.state; letters(b).delete(4, 1); stored.merge(b.held); expect(stored.held.state).toEqual(before);
  letters(b).insert(4, "X"); stored.merge(b.held); expect(b.snapshot().markdown).toBe("My oXd words.");
  expect(undo(state)).toBe(true); a.merge(stored.held); stored.merge(a.held); b.merge(stored.held);
  for (const copy of [a, b, stored]) { expect(copy.snapshot().markdown).toBe("My oldX words."); copy.destroy(); }
});
