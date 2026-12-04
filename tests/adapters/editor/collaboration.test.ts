import { Effect, Stream } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import * as Y from "yjs";
import { bindManuscript } from "../../../src/adapters/inbound/editor/collaboration/binding";
import { fromDisk, Manuscript } from "../../../src/adapters/inbound/editor/collaboration/manuscript";
import { joinRoom, type Connection } from "../../../src/adapters/inbound/editor/collaboration/room";
import { inks, roster } from "../../../src/adapters/inbound/editor/collaboration/writers";
import { seedRecord } from "../../../src/adapters/inbound/editor/collaboration/seed";
import { makeInMemoryRepository } from "../../../src/adapters/outbound/document/in-memory";
import { makeInMemoryHub } from "../../../src/adapters/outbound/collaboration/in-memory";
import { syncStorage, tabCheckpoint } from "../../../src/adapters/outbound/document/local-storage";
import { saveMerged } from "../../../src/application/documents";
import { openCurrentDocument, openSessionDocument } from "../../../src/composition/browser";
import { TransportUnavailable } from "../../../src/domain/collaboration";
import { RevisionConflict } from "../../../src/domain/errors";
import { document as base } from "../../fixtures/eng-2";

const id = base.id, key = `chiri:document:${id}`;
const cleanups: Array<() => void> = [];
afterEach(() => { while (cleanups.length) cleanups.pop()!(); });
const memory = (): Storage => {
  const entries = new Map<string, string>();
  return { get length() { return entries.size; }, key: i => [...entries.keys()][i] ?? null,
    getItem: name => entries.get(name) ?? null, setItem: (name, text) => { entries.set(name, text); },
    removeItem: name => { entries.delete(name); }, clear: () => entries.clear() };
};
const hub = () => makeInMemoryHub((a, b) => Y.mergeUpdates([a, b]));
const append = (copy: Manuscript, text: string) => {
  const paragraph = copy.doc.getXmlFragment("default").get(0) as Y.XmlElement;
  const content = paragraph.get(0) as Y.XmlText;
  content.insert(content.length, text);
};
// Use the real join, store and editor binding on the fake relay. A new binding models the new editor at adoption.
function visitor(relay: Pick<ReturnType<typeof hub>, "transport">, store: Storage, local: Manuscript | null, damaged: Parameters<typeof joinRoom>[3] = null) {
  let binding = local && bindManuscript(local), state: Connection | null = null, separate = false, mounts = 0;
  if (binding) cleanups.push(binding.destroy);
  let stop = () => {};
  const open = () => {
    stop = joinRoom(relay.transport, id, binding, damaged, async (next, different) => {
      const old = binding;
      const result = await Effect.runPromise(Effect.result(syncStorage(store, id).adopt(next, old ? () => old.copy.snapshot() : null, () => true)));
      if (result._tag === "Failure") { next.doc.destroy(); throw Error("backup refused"); }
      stop();
      binding = bindManuscript(next); cleanups.push(binding.destroy);
      mounts++; separate = different;
      open();
    }, value => { state = value; });
    cleanups.push(stop);
  };
  open();
  return { get copy() { return binding?.copy; }, get state() { return state; }, get mounts() { return mounts; },
    get separate() { return separate; }, get awareness() { return binding?.awareness; } };
}
const until = (check: () => void) => vi.waitFor(check, { interval: 2, timeout: 1500 });

test("a stored deletion opens a handoff transaction, its acknowledgement does not", () => {
  const a = Manuscript.seed("Words!"), b = Manuscript.read(a.snapshot().sync);
  cleanups.push(() => a.destroy(), () => b.destroy());
  const before = vi.fn(); a.doc.on("beforeTransaction", tr => { if (tr.origin === fromDisk) before(); });
  const paragraph = b.doc.getXmlFragment("default").get(0) as Y.XmlElement;
  (paragraph.get(0) as Y.XmlText).delete(5, 1);
  expect(a.merge(b.held, fromDisk)).toBe(true);
  expect(a.snapshot().markdown).toBe("Words");
  expect(a.merge(b.held, fromDisk)).toBe(true);
  expect(before).toHaveBeenCalledTimes(1);
});

test("legacy migration seeds once inside the lock; old Markdown never rolls back newer sync or a tab checkpoint", async () => {
  const disk = memory(), tab = memory();
  disk.setItem(key, JSON.stringify({ ...base, savedAt: 7, markdown: "Old bytes" }));
  const seed = vi.fn(seedRecord);
  const open = () => Effect.runPromise(openCurrentDocument("unrelated", () => disk, () => tab, id, seed));
  await Promise.all([open(), open()]);
  expect(seed).toHaveBeenCalledTimes(1);
  const before = JSON.parse(disk.getItem(key)!);
  expect(before).toEqual({ ...base, markdown: "Old bytes", savedAt: 7, sync: expect.any(String) });
  const peer = Manuscript.read(before.sync); cleanups.push(() => peer.doc.destroy());
  append(peer, " + the peer sentence");
  disk.setItem(key, JSON.stringify({ ...before, sync: peer.snapshot().sync }));
  append(peer, " + the tab sentence");
  Effect.runSync(tabCheckpoint(tab, id).write({ ...base, markdown: peer.snapshot().markdown }, peer.snapshot().sync));
  const reopened = await open();
  if (!("sync" in reopened) || !reopened.sync) throw Error("not bound");
  const reader = Manuscript.read(reopened.sync.record!); cleanups.push(() => reader.doc.destroy());
  expect(reader.snapshot().markdown).toBe("Old bytes + the peer sentence");
  expect(reader.mergeRecord(reopened.sync.draftRecord!)).toBe(true);
  expect(reader.snapshot().markdown).toBe("Old bytes + the peer sentence + the tab sentence");
  expect(seed).toHaveBeenCalledTimes(1);
  const relay = hub(), guest = visitor(relay, memory(), null);
  visitor(relay, disk, reader);
  await until(() => expect(guest.copy?.snapshot().markdown).toBe(reader.snapshot().markdown));
});

test("a guest with no copy waits without writing, then mounts a fresh editor on the holder's history", async () => {
  const relay = hub(), empty = memory(), guest = visitor(relay, empty, null);
  await until(() => expect(guest.state).toBe("waiting"));
  expect([guest.copy, guest.mounts, empty.length]).toEqual([undefined, 0, 0]);
  const holder = visitor(relay, memory(), Manuscript.seed("First writer"));
  await until(() => expect([guest.state, guest.mounts]).toEqual(["connected", 1]));
  expect(guest.copy!.lineage).toBe(holder.copy!.lineage);
  append(guest.copy!, "!" );
  await until(() => expect(holder.copy!.snapshot().markdown).toBe("First writer!"));
  // Neither writer has chosen a name, so none is published: each browser prints the guest placeholder, and the inks differ.
  await until(() => expect(new Set([...guest.awareness!.getStates().values()].map(value => `${value.user.name}|${value.user.color}`))).toEqual(new Set([`|${inks.blue}`, `|${inks.green}`])));
  expect(roster(guest.awareness!).map(writer => writer.label)).toEqual(["Guest (1)", "Guest (2)"]);
});

test("a writer who rejoins is shown again before they next move: the others dropped them on left and ignore a repeated clock", async () => {
  const relay = hub(), a = Manuscript.seed("Both"), watcher = visitor(relay, memory(), a);
  const mover = bindManuscript(Manuscript.read(a.snapshot().sync)); cleanups.push(mover.destroy);
  const join = () => joinRoom(relay.transport, id, mover, null, async () => { throw Error("one history"); }, () => {});
  const shown = () => watcher.awareness!.getStates().has(mover.awareness.clientID);
  let stop = join(); cleanups.push(() => stop());
  await until(() => expect(shown()).toBe(true));
  stop(); // This writer's page lets go of its stream: hidden with the browser's limit reached, or a dropped connection.
  await until(() => expect(shown()).toBe(false)); // The relay said left.
  stop = join(); // It comes back and is idle.
  await until(() => expect(shown()).toBe(true));
});

test("while a caret is in flight the peer still edits, then sees only the latest pending caret", async () => {
  const relay = hub(), a = Manuscript.seed("Both"), peer = visitor(relay, memory(), Manuscript.read(a.snapshot().sync));
  const resume = Promise.withResolvers<void>(); let hold = false, posts = 0;
  const local = visitor({ transport: { connect: (id, client) => relay.transport.connect(id, client).pipe(Effect.map(channel => ({
    ...channel, send: message => {
      if (hold && message._tag === "presence") {
        posts++; return Effect.promise(() => resume.promise).pipe(Effect.flatMap(() => channel.send(message)));
      }
      return channel.send(message);
    },
  }))) } }, memory(), a);
  await until(() => expect([local.state, peer.state]).toEqual(["connected", "connected"]));
  hold = true; local.awareness!.setLocalStateField("position", 1);
  await until(() => expect(posts).toBe(1));
  for (let i = 2; i <= 20; i++) local.awareness!.setLocalStateField("position", i);
  append(peer.copy!, "-peer");
  try { await until(() => expect(a.snapshot().markdown).toBe("Both-peer")); expect(posts).toBe(1); }
  finally { resume.resolve(); }
  await until(() => expect(peer.awareness!.getStates().get(a.doc.clientID)?.position).toBe(20));
  expect(posts).toBe(2);
});

test("same-history holders merge on join and on the second start after a relay restart", async () => {
  const relay = hub(), a = Manuscript.seed("Common"), b = Manuscript.read(a.snapshot().sync);
  append(a, "-A"); append(b, "-B");
  visitor(relay, memory(), a); visitor(relay, memory(), b);
  await until(() => expect(a.snapshot()).toEqual(b.snapshot()));
  relay.forget(id);
  append(a, "-C"); append(b, "-D");
  await until(() => expect(a.snapshot()).toEqual(b.snapshot()));
  for (const token of ["Common", "-A", "-B", "-C", "-D"]) expect(a.snapshot().markdown.split(token)).toHaveLength(2);
});

test("a refused send with a healthy stream rejoins and exchanges both writers' offline keys", async () => {
  const relay = hub(), a = Manuscript.seed("Both"), b = Manuscript.read(a.snapshot().sync);
  let refuse = false;
  const first = visitor({ transport: { connect: (id, client) => relay.transport.connect(id, client).pipe(Effect.map(channel => ({
    ...channel, send: message => {
      if (refuse && message._tag === "update") { refuse = false; return Effect.fail(new TransportUnavailable()); }
      return channel.send(message);
    },
  }))) } }, memory(), a);
  const peer = visitor(relay, memory(), b);
  await until(() => expect([first.state, peer.state]).toEqual(["connected", "connected"]));
  refuse = true; append(a, "-A");
  await until(() => expect(first.state).toBe("reconnecting"));
  append(b, "-B");
  await until(() => expect([first.state, a.snapshot()]).toEqual(["connected", b.snapshot()]));
  for (const token of ["Both", "-A", "-B"]) expect(a.snapshot().markdown.split(token)).toHaveLength(2);
});

test("a matching envelope around unrelated history must not change the live copy", async () => {
  const relay = hub(), a = Manuscript.seed("Mine"), other = Manuscript.seed("Unrelated");
  cleanups.push(() => other.destroy());
  const holder = visitor(relay, memory(), Manuscript.read(a.snapshot().sync));
  await until(() => expect(holder.state).toBe("connected"));
  let invalid = true;
  const reader = visitor({ transport: { connect: (id, client) => relay.transport.connect(id, client).pipe(Effect.map(channel => ({
    ...channel, events: Stream.map(channel.events, event => {
      if (event._tag !== "joined" || !event.held || !invalid) return event;
      invalid = false; return { ...event, held: { ...event.held, state: other.held.state } };
    }),
  }))) } }, memory(), a);
  await until(() => expect(reader.state).toBe("reconnecting"));
  expect([a.snapshot().markdown, holder.copy!.snapshot().markdown]).toEqual(["Mine", "Mine"]);
  append(a, "-A"); append(holder.copy!, "-B");
  await until(() => expect([reader.state, a.snapshot()]).toEqual(["connected", holder.copy!.snapshot()]));
  for (const word of ["Mine", "-A", "-B"]) expect(a.snapshot().markdown.split(word)).toHaveLength(2);
});

test.each([true, false])("separate histories never merge; replace only after the backup succeeds: %s", async allowed => {
  const relay = hub(), shared = visitor(relay, memory(), Manuscript.seed("Already shared"));
  await until(() => expect(shared.state).toBe("connected"));
  const store = memory(), mine = Manuscript.seed("Private words");
  store.setItem(key, JSON.stringify({ ...base, ...mine.snapshot() }));
  append(mine, " still typing");
  const set = store.setItem;
  store.setItem = (key, value) => { if (!allowed && key.includes(":backup:")) throw Error("Full"); set(key, value); };
  const joined = visitor(relay, store, mine);
  if (allowed) {
    await until(() => expect(joined.mounts).toBe(1));
    expect(joined.separate).toBe(true);
    expect(joined.copy?.snapshot()).toEqual(shared.copy!.snapshot());
    expect(Array.from({ length: store.length }, (_, i) => store.key(i)!).filter(k => k.includes(":backup:"))
      .map(k => JSON.parse(store.getItem(k)!).markdown)).toContain("Private words still typing");
  } else {
    await until(() => expect(joined.state).toBe("reconnecting"));
    expect(joined.mounts).toBe(0);
    expect(joined.copy!.snapshot().markdown).toBe("Private words still typing");
    expect(JSON.parse(store.getItem(key)!).markdown).toBe("Private words");
  }
  expect(shared.copy!.snapshot().markdown).toBe("Already shared");
});

test.each([true, false])("a damaged record is backed up verbatim, then uses the relay in preference to Markdown: holder=%s", async held => {
  const relay = hub(), disk = memory(), raw = JSON.stringify({ ...base, markdown: "Readable", sync: "damaged" });
  disk.setItem(key, raw);
  if (held) { const peer = visitor(relay, memory(), Manuscript.seed("From relay")); await until(() => expect(peer.state).toBe("connected")); }
  expect(() => Manuscript.read("damaged")).toThrow();
  await Effect.runPromise(syncStorage(disk, id).backup());
  const guest = visitor(relay, disk, null, { markdown: "Readable", checkpoint: null });
  await until(() => expect(guest.state).toBe("connected"));
  const keys = Array.from({ length: disk.length }, (_, i) => disk.key(i)!);
  expect(keys.filter(k => k.includes(":backup:")).map(k => disk.getItem(k))).toEqual([raw]);
  expect(guest.copy!.snapshot().markdown).toBe(held ? "From relay" : "Readable");
});

test.each([true, false])("a damaged primary recovers the latest tab history even when its Markdown is older: relay holder=%s", async held => {
  const relay = hub(), disk = memory(), a = Manuscript.seed("Base"), tab = Manuscript.read(a.snapshot().sync);
  cleanups.push(() => tab.destroy());
  if (held) { const holder = visitor(relay, memory(), a); await until(() => expect(holder.state).toBe("connected")); append(a, "-A"); }
  else cleanups.push(() => a.destroy());
  append(tab, "-B");
  disk.setItem(key, JSON.stringify({ ...base, markdown: "Old", sync: "broken" }));
  const guest = visitor(relay, disk, null, { markdown: "Old", checkpoint: tab.snapshot().sync });
  await until(() => expect(guest.state).toBe("connected"));
  const restored = guest.copy!;
  expect(restored.lineage).toBe(tab.lineage);
  for (const token of held ? ["Base", "-A", "-B"] : ["Base", "-B"]) expect(restored.snapshot().markdown.split(token)).toHaveLength(2);
  expect(restored.snapshot().markdown).not.toContain("Old");
});

test("normal and immediate exit saves merge disk history; a different lineage is backed up, not overwritten", async () => {
  const disk = memory(), store = syncStorage(disk, id), a = Manuscript.seed("Base"), b = Manuscript.read(a.snapshot().sync);
  cleanups.push(() => { a.doc.destroy(); b.doc.destroy(); });
  disk.setItem(key, JSON.stringify({ ...base, ...a.snapshot() }));
  append(a, "-A"); append(b, "-B");
  await Effect.runPromise(a.save(store, base, () => true, false));
  const last = Effect.runSync(b.save(store, base, () => true, true));
  expect(last.revision).toBe(base.revision + 2);
  expect(last.markdown).toBe(b.snapshot().markdown);
  for (const token of ["Base", "-A", "-B"]) expect(last.markdown.split(token)).toHaveLength(2);
  const other = Manuscript.seed("Other history"), raw = disk.getItem(key);
  cleanups.push(() => other.doc.destroy());
  expect((await Effect.runPromise(Effect.flip(other.save(store, base, () => true, false))))._tag).toBe("RevisionConflict");
  expect(disk.getItem(key)).toBe(raw);
  expect(Array.from({ length: disk.length }, (_, i) => disk.key(i)!).filter(k => k.includes(":backup:")).map(k => disk.getItem(k))).toContain(raw);
  expect(other.snapshot().markdown).toBe("Other history");
});

test("two offline exits interleaved immediately before setItem keep both writers on reopen", async () => {
  const disk = memory(), scratch = memory(), store = syncStorage(disk, id), a = Manuscript.seed("Base"), b = Manuscript.read(a.snapshot().sync);
  cleanups.push(() => { a.doc.destroy(); b.doc.destroy(); });
  disk.setItem(key, JSON.stringify({ ...base, ...a.snapshot() }));
  append(a, "-A"); append(b, "-B");
  let otherExited = false;
  const put = disk.setItem;
  const exitB = () => { otherExited = true; Effect.runSync(b.save(store, base, () => true, true)); };
  disk.setItem = (name, value) => {
    if (!otherExited && (name === key || name.startsWith(`${key}:exit:`))) exitB(); // Another process finishes its save after A's last compare.
    put(name, value);
  };
  Effect.runSync(a.save(store, base, () => true, true));
  if (!otherExited) exitB();
  const reopened = await Effect.runPromise(openCurrentDocument("unused", () => disk, () => scratch, id, seedRecord));
  if (!("sync" in reopened) || !reopened.sync?.record) throw Error("no reopened history");
  const visible = Manuscript.read(reopened.sync.record); cleanups.push(() => visible.doc.destroy());
  for (const token of ["Base", "-A", "-B"]) expect(visible.snapshot().markdown.split(token)).toHaveLength(2);
});

test("an exit racing a normal writer leaves the canonical write and its exit checkpoint recoverable", async () => {
  const disk = memory(), store = syncStorage(disk, id), a = Manuscript.seed("Base"), b = Manuscript.read(a.snapshot().sync);
  cleanups.push(() => { a.destroy(); b.destroy(); });
  disk.setItem(key, JSON.stringify({ ...base, ...a.snapshot() })); append(a, "-A"); append(b, "-B");
  let interleaved = false;
  const put = disk.setItem;
  disk.setItem = (name, value) => {
    if (name === key && !interleaved) { interleaved = true; Effect.runSync(b.save(store, base, () => true, true)); }
    put(name, value);
  };
  await Effect.runPromise(a.save(store, base, () => true, false));
  expect(interleaved).toBe(true);
  const reopened = await Effect.runPromise(store.prepare(seedRecord, Manuscript.read));
  for (const token of ["Base", "-A", "-B"]) expect(reopened.document.markdown.split(token)).toHaveLength(2);
  expect(disk.length).toBe(1);
});

test("folds keep foreign and damaged exits verbatim, and a failed primary write cannot delete a covered exit", async () => {
  const disk = memory(), store = syncStorage(disk, id), a = Manuscript.seed("Base"), other = Manuscript.seed("Separate");
  cleanups.push(() => { a.destroy(); other.destroy(); });
  disk.setItem(key, JSON.stringify({ ...base, ...a.snapshot() })); append(a, "-A");
  Effect.runSync(a.save(store, base, () => true, true));
  const bad = `{"id":"${id}","revision":1,"markdown":"private","sync":42}`;
  const foreign = JSON.stringify({ ...base, ...other.snapshot() });
  disk.setItem(`${key}:exit:broken`, bad); disk.setItem(`${key}:exit:foreign`, foreign);
  const put = disk.setItem;
  disk.setItem = (name, value) => { if (name === key) throw Error("Full"); put(name, value); };
  await expect(Effect.runPromise(store.prepare(seedRecord, Manuscript.read))).rejects.toThrow();
  const keys = () => Array.from({ length: disk.length }, (_, i) => disk.key(i)!);
  expect(keys().filter(k => k.includes(":exit:"))).toHaveLength(3);
  disk.setItem = put;
  const entry = await Effect.runPromise(store.prepare(seedRecord, Manuscript.read));
  expect(entry.document.markdown).toBe("Base-A");
  expect(keys().filter(k => k.includes(":exit:"))).toEqual([]);
  expect(keys().filter(k => k.includes(":backup:")).map(k => disk.getItem(k))).toEqual(expect.arrayContaining([bad, foreign]));
});

test("when the primary is damaged an intact exit checkpoint is the browser's history, not a Markdown seed", async () => {
  const disk = memory(), store = syncStorage(disk, id), a = Manuscript.seed("Original"); cleanups.push(() => a.destroy());
  disk.setItem(key, JSON.stringify({ ...base, ...a.snapshot() })); append(a, "-last words");
  Effect.runSync(a.save(store, base, () => true, true));
  const broken = JSON.stringify({ ...base, markdown: "Old", sync: "broken" }); disk.setItem(key, broken);
  const entry = await Effect.runPromise(store.prepare(seedRecord, Manuscript.read));
  expect(entry).toMatchObject({ recovered: true, document: { markdown: "Original-last words" }, sync: a.snapshot().sync });
  const keys = Array.from({ length: disk.length }, (_, i) => disk.key(i)!);
  expect(keys.some(k => k.includes(":exit:"))).toBe(false);
  expect(keys.filter(k => k.includes(":backup:")).map(k => disk.getItem(k))).toContain(broken);
});

test("a surviving tab checkpoint is the local copy even when the primary disappeared", async () => {
  const disk = memory(), tab = memory(), draft = Manuscript.seed("My only words"); cleanups.push(() => draft.destroy());
  Effect.runSync(tabCheckpoint(tab, id).write({ ...base, markdown: "outdated Markdown" }, draft.snapshot().sync));
  const opened = await Effect.runPromise(openCurrentDocument("unrelated", () => disk, () => tab, id, seedRecord));
  expect(opened).toMatchObject({ sync: { record: draft.snapshot().sync, missing: false } });
});

test.each(["malformed+tab", "legacy+exit", "legacy+tab", "malformed+exit"])("public open recovers the existing lineage before considering old Markdown: %s", async variant => {
  const disk = memory(), tab = memory(), draft = Manuscript.seed("Base"); cleanups.push(() => draft.destroy());
  append(draft, "-newest");
  const raw = variant.startsWith("legacy") ? JSON.stringify({ ...base, markdown: "Old" }) : "not JSON";
  disk.setItem(key, raw);
  const pending = variant.endsWith("tab"), source = pending ? tab : disk, name = pending ? `chiri:pending:${id}` : `${key}:exit:last`;
  source.setItem(name, JSON.stringify({ ...base, markdown: "Old", sync: draft.snapshot().sync }));
  const remove = source.removeItem;
  source.removeItem = k => {
    if (k === name) expect(JSON.parse(disk.getItem(key)!)).toMatchObject({ markdown: "Base-newest", sync: draft.snapshot().sync });
    remove(k);
  };
  const seed = vi.fn(seedRecord);
  const open = () => Effect.runPromise(openCurrentDocument("unrelated", () => disk, () => tab, id, seed));
  // Refusing the primary write must never clear the last copy, including when the old envelope is unreadable.
  const put = disk.setItem;
  disk.setItem = (k, value) => { if (k === key) throw Error("Full"); put(k, value); };
  await Effect.runPromise(Effect.result(openCurrentDocument("unrelated", () => disk, () => tab, id, seed)));
  expect(disk.getItem(key)).toBe(raw);
  expect(JSON.parse(source.getItem(name)!)).toMatchObject({ sync: draft.snapshot().sync });
  disk.setItem = put;
  expect(await open()).toMatchObject({ recovered: true, document: { id, markdown: "Base-newest" }, sync: { record: draft.snapshot().sync } });
  expect(seed).not.toHaveBeenCalled();
  expect(Array.from({ length: disk.length }, (_, i) => disk.key(i)!).filter(k => k.includes(":backup:")).map(k => disk.getItem(k))).toContain(raw);
  if (pending) expect(JSON.parse(tab.getItem(name)!)).toMatchObject({ sync: draft.snapshot().sync }); // Still there for the editor to acknowledge.
  else expect(disk.getItem(name)).toBeNull();
  expect(await Effect.runPromise(openCurrentDocument("unrelated", () => disk, memory, id, seed))).toMatchObject({
    document: { markdown: "Base-newest" }, sync: { record: draft.snapshot().sync },
  });
});

test.each([true, false])("a malformed tab-only draft does not become an empty room or a new starter: at address=%s", async at => {
  const disk = memory(), tab = memory(), pending = `chiri:pending:${id}`, seed = vi.fn(seedRecord);
  disk.setItem("chiri:current-document", id); tab.setItem(pending, "{broken");
  const open = () => openSessionDocument("unrelated", () => disk, () => tab, undefined, at ? id : undefined, seed);
  for (let i = 0; i < 2; i++) {
    expect(await Effect.runPromise(Effect.result(open()))).toMatchObject({ failure: { _tag: "RepositoryError" } });
    expect(disk.getItem(key)).toBeNull(); expect(tab.getItem(pending)).toBe("{broken");
    expect(tab.length).toBe(2); expect(seed).not.toHaveBeenCalled();
  }
  // Only a successful open of another local history may retire the damaged active key. Keep the original backup.
  disk.setItem(key, JSON.stringify({ ...base, sync: seedRecord(base.markdown) }));
  expect(await Effect.runPromise(open())).toMatchObject({ document: base, recovered: true });
  expect(tab.getItem(pending)).toBeNull(); expect(tab.length).toBe(1); expect(tab.getItem(tab.key(0)!)).toBe("{broken");
});

test.each([true, false])("a no-write open merges the tab and every readable exit without changing a stored byte: at address=%s", async at => {
  const disk = memory(), tab = memory(), original = Manuscript.seed("Base"); cleanups.push(() => original.destroy());
  const raw = JSON.stringify({ ...base, ...original.snapshot() }); disk.setItem(key, raw); disk.setItem("chiri:current-document", id);
  const checkpoints = new Map<string, string>();
  for (const token of ["-tab", "-first", "-last"]) {
    const next = Manuscript.read(original.snapshot().sync); append(next, token);
    const name = token === "-tab" ? `chiri:pending:${id}` : `${key}:exit:${token}`;
    const value = JSON.stringify({ ...base, markdown: "Old", sync: next.snapshot().sync }); next.destroy();
    checkpoints.set(name, value); (token === "-tab" ? tab : disk).setItem(name, value);
  }
  const seed = vi.fn(seedRecord);
  const opened = await Effect.runPromise(openSessionDocument("unrelated", () => disk, () => tab,
    { unavailable: true, memory: makeInMemoryRepository() }, at ? id : undefined, seed));
  if (!("sync" in opened) || !opened.sync?.record) throw Error("no recovered history");
  const mine = Manuscript.read(opened.sync.record), relay = hub(), guest = visitor(relay, memory(), null);
  visitor(relay, disk, mine);
  await until(() => expect(guest.copy?.snapshot()).toEqual(mine.snapshot()));
  expect(mine.lineage).toBe(original.lineage);
  for (const token of ["Base", "-tab", "-first", "-last"]) expect(mine.snapshot().markdown.split(token)).toHaveLength(2);
  expect(disk.getItem(key)).toBe(raw); expect(seed).not.toHaveBeenCalled();
  for (const [name, value] of checkpoints) expect((name.includes(":pending:") ? tab : disk).getItem(name)).toBe(value);
});

test("a full exit journal refuses the next writer without removing any previous checkpoint", () => {
  const disk = memory(), store = syncStorage(disk, id), a = Manuscript.seed("Base"); cleanups.push(() => a.destroy());
  const before = JSON.stringify({ ...base, ...a.snapshot() }); disk.setItem(key, before);
  for (let i = 0; i < 32; i++) disk.setItem(`${key}:exit:${i}`, before);
  append(a, "-A");
  expect(Effect.runSync(Effect.flip(a.save(store, base, () => true, true)))._tag).toBe("RepositoryError");
  expect(disk.length).toBe(33); expect(disk.getItem(key)).toBe(before); expect(a.snapshot().markdown).toBe("Base-A");
});

test("a retry rechecks the write guard and never tries a fourth time", () => {
  const write = vi.fn(() => Effect.fail(new RevisionConflict()));
  const history = { mergeRecord: () => true, snapshot: () => ({ markdown: "Next", sync: "next" }) };
  const attempt = (current: () => boolean) => Effect.runSync(Effect.flip(saveMerged(base, history, Effect.succeed({ document: base, sync: "prior" }), write, current)));
  expect(attempt(() => true)._tag).toBe("RevisionConflict");
  expect(write).toHaveBeenCalledTimes(3);
  write.mockClear();
  expect(attempt(() => write.mock.calls.length === 0)._tag).toBe("StaleSuggestion");
  expect(write).toHaveBeenCalledTimes(1);
});
