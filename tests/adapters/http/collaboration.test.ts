import { randomUUID } from "node:crypto";
import { expect, test, vi } from "vitest";
import { Awareness, encodeAwarenessUpdate } from "y-protocols/awareness";
import * as Y from "yjs";
import { makeCollaborationRelay, serverCollaborationRelay } from "../../../src/adapters/inbound/http/collaboration";

const id = "48946451-b9ac-4e77-8ec5-9f95a7903275";
const at = (documentId = id) => ({ params: Promise.resolve({ documentId }) });
const url = (client = 1) => `http://relay.test/api/collaboration/${id}?client=${client}`;
const post = (data: unknown, client = 1) => new Request(url(client), {
  method: "POST", body: JSON.stringify(data), headers: { "Content-Type": "application/json" },
});
const snapshot = () => new Request(url(), { headers: { Accept: "application/json" } });
const seed = (text: string) => {
  const doc = new Y.Doc();
  try {
    doc.getText().insert(0, text);
    return { type: "seed", lineage: "history", update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64") };
  } finally { doc.destroy(); }
};
const blank = { lineage: null, update: null, presence: [] };
const presenceOf = (a: Awareness) => ({ type: "presence", update: Buffer.from(encodeAwarenessUpdate(a, [a.clientID])).toString("base64") });

test("bounds and decodes JSON, base64 and Yjs before changing the room; errors never echo input", async () => {
  const relay = makeCollaborationRelay(), message = seed("private document marker");
  for (const data of [null, {}, { ...message, type: "unknown" }, { ...message, lineage: "" },
    { ...message, update: "not!base64" }, { ...message, update: "/w==" }, { ...message, lineage: "a".repeat(4 * 1024 * 1024) }]) {
    const response = await relay.post(post(data), at());
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "InvalidRequest" });
    expect(await (await relay.get(snapshot(), at())).json()).toEqual(blank);
  }
  expect((await relay.post(post(message), at())).status).toBe(201);
  const refusal = await relay.post(post({ ...message, lineage: "other" }), at());
  expect(refusal.status).toBe(409);
  expect(await refusal.json()).toEqual({ error: "LineageMismatch" });
  const oversized = seed("x".repeat(2 * 1024 * 1024));
  expect((await relay.post(post(oversized), at())).status).toBe(413);
  expect((await (await relay.get(snapshot(), at())).json()).update).toBe(message.update);
});

test("the history budget includes JSON escaping so every admitted snapshot can rejoin", async () => {
  const relay = makeCollaborationRelay(), lineage = "\n".repeat(1024 * 1024 - 128);
  const initial = { ...seed("draft"), lineage };
  try {
    expect((await relay.post(post(initial), at())).status).toBe(201);
    const next = { ...seed("more".repeat(128)), type: "update", lineage };
    expect((await relay.post(post(next), at())).status).toBe(413);
    const reader = (await relay.get(new Request(url(2)), at())).body!.getReader();
    const hello = new TextDecoder().decode((await reader.read()).value);
    expect(hello).toContain("event: hello");
    expect(JSON.parse(hello.split("data: ")[1]!)).toEqual({ lineage, update: initial.update, presence: [] });
  } finally { relay.stop(); }
});

test("document ids and client ids are validated and rooms stay isolated", async () => {
  const relay = makeCollaborationRelay();
  for (const method of [relay.get, relay.post]) {
    expect((await method(post(seed("draft")), at("invalid"))).status).toBe(400);
    for (const query of ["", "?client=", "?client=NaN", "?client=4.3"]) {
      expect((await method(new Request(`http://relay.test/${query}`), at())).status).toBe(400);
    }
  }
  const message = seed("only in this room");
  await relay.post(post(message), at(id.toUpperCase()));
  expect((await (await relay.get(snapshot(), at())).json()).update).toBe(message.update);
  expect(await (await relay.get(snapshot(), at(randomUUID()))).json()).toEqual(blank);
});

test("a replaced stream's late abort cannot erase its replacement or announce a false leave", async () => {
  const relay = makeCollaborationRelay(), abort = new AbortController(), doc = new Y.Doc();
  const presence = presenceOf(new Awareness(doc)), writerUrl = url(doc.clientID);
  try {
    const watcher = (await relay.get(new Request(url(doc.clientID + 1)), at())).body!.getReader();
    await watcher.read();
    const old = (await relay.get(new Request(writerUrl, { signal: abort.signal }), at())).body!.getReader();
    await old.read();
    await relay.get(new Request(writerUrl), at());
    expect((await old.read()).done).toBe(true);
    abort.abort();
    await relay.post(post(presence, doc.clientID), at());
    expect(new TextDecoder().decode((await watcher.read()).value)).toContain("event: presence");
    expect((await (await relay.get(snapshot(), at())).json()).presence).toEqual([presence.update]);
  } finally { doc.destroy(); relay.stop(); }
});

test("a late join receives only the newest valid presence of each writer", async () => {
  const relay = makeCollaborationRelay(), doc = new Y.Doc(), a = new Awareness(doc);
  const old = presenceOf(a);
  a.setLocalState({ cursor: 3 });
  const current = presenceOf(a);
  try {
    await relay.get(new Request(url(a.clientID)), at());
    for (const event of [current, old]) expect((await relay.post(post(event, a.clientID), at())).status).toBe(200);
    for (const event of [{ ...old, update: "AA==" }, { ...old, update: "AQ==" }]) {
      expect((await relay.post(post(event, a.clientID), at())).status).toBe(400);
    }
    expect((await relay.post(post(old, a.clientID + 1), at())).status).toBe(400);
    expect((await (await relay.get(snapshot(), at())).json()).presence).toEqual([current.update]);
    const removal = { type: "presence", update: Buffer.from(encodeAwarenessUpdate(a, [a.clientID], new Map())).toString("base64") };
    for (const event of [removal, current]) await relay.post(post(event, a.clientID), at());
    expect((await (await relay.get(snapshot(), at())).json()).presence).toEqual([]);
  } finally { doc.destroy(); relay.stop(); }
});

test("capacity refuses a new room when all rooms have clients; an empty disconnected room frees its slot", async () => {
  const relay = makeCollaborationRelay(), message = seed("retained"), held = at(), empty = at(randomUUID());
  try {
    const active = (await relay.get(new Request(url(0)), held)).body!.getReader();
    await active.read();
    for (let i = 1; i < 32; i++) expect((await relay.get(new Request(url(i)), held)).status).toBe(200);
    expect((await relay.get(new Request(url(32)), held)).status).toBe(503);
    const spare = await relay.get(new Request(url()), empty);
    for (let i = 0; i < 126; i++) {
      const live = at(randomUUID());
      expect((await relay.post(post(message), live)).status).toBe(201);
      expect((await relay.get(new Request(url()), live)).status).toBe(200);
    }
    const waiting = at(randomUUID());
    expect((await relay.post(post(message), waiting)).status).toBe(503);
    await spare.body!.cancel();
    expect((await relay.post(post(message), waiting)).status).toBe(201);
    expect((await relay.post(post(message), held)).status).toBe(201);
    expect(new TextDecoder().decode((await active.read()).value)).toContain(message.update);
  } finally { relay.stop(); }
});

// SEC-2: Next answers a HEAD with the GET handler and never reads or cancels the body, so a HEAD must take no place.
type Relay = ReturnType<typeof makeCollaborationRelay>;
const head = (relay: Relay, client: number, place = at()) => relay.get(new Request(url(client), { method: "HEAD" }), place);
async function joins(relay: Relay, place = at()) {
  const reply = await relay.get(new Request(url(99)), place);
  expect(reply.status).toBe(200);
  await reply.body!.cancel();
}

test("32 HEADs to one document leave its room open to a writer; a HEAD gets the stream's headers and no body", async () => {
  const relay = makeCollaborationRelay();
  try {
    for (let client = 1; client <= 32; client++) await head(relay, client);
    await joins(relay);
    const reply = await head(relay, 1);
    expect([reply.status, reply.headers.get("Content-Type"), reply.body]).toEqual([200, "text/event-stream", null]);
  } finally { relay.stop(); }
});

test("128 HEADs across new documents open no room, so a new document still joins", async () => {
  const relay = makeCollaborationRelay();
  try {
    for (let i = 0; i < 128; i++) await head(relay, 1, at(randomUUID()));
    await joins(relay, at(randomUUID()));
  } finally { relay.stop(); }
});

test("only pressure evicts the least recently used disconnected seed; a guest waits and the holder reseeds every token once", async () => {
  const relay = makeCollaborationRelay(), first = at(randomUUID()), second = at(randomUUID()), msg = seed("seed"), browser = new Y.Doc();
  try {
    Y.applyUpdate(browser, Buffer.from(msg.update, "base64"));
    for (const place of [first, second]) expect((await relay.post(post(msg), place)).status).toBe(201);
    for (let i = 0; i < 126; i++) expect((await relay.get(new Request(url()), at(randomUUID()))).status).toBe(200);
    // Read the earlier seed most recently. While not under pressure neither is forgotten.
    expect((await (await relay.get(snapshot(), second)).json()).update).toBe(msg.update);
    expect((await (await relay.get(snapshot(), first)).json()).update).toBe(msg.update);
    expect((await relay.get(new Request(url()), at(randomUUID()))).status).toBe(200);
    expect((await (await relay.get(snapshot(), first)).json()).update).toBe(msg.update);
    const guest = (await relay.get(new Request(url(2)), second)).body!.getReader();
    const hello = async () => JSON.parse(new TextDecoder().decode((await guest.read()).value).split("data: ")[1]!);
    expect(await hello()).toEqual(blank);
    browser.getText().insert(4, " offline");
    const restored = { ...msg, update: Buffer.from(Y.encodeStateAsUpdate(browser)).toString("base64") };
    expect((await relay.post(post(restored), second)).status).toBe(201);
    const copy = new Y.Doc();
    try {
      Y.applyUpdate(copy, Buffer.from((await hello()).update, "base64"));
      expect(copy.getText().toString()).toBe("seed offline");
    } finally { copy.destroy(); }
  } finally { browser.destroy(); relay.stop(); }
});

test("stopping closes live streams and subsequent GETs are empty streams with Connection: close", async () => {
  const relay = makeCollaborationRelay();
  const stream = (await relay.get(new Request(url()), at())).body!.getReader();
  expect(new TextDecoder().decode((await stream.read()).value)).toContain("event: hello");
  relay.stop();
  expect((await stream.read()).done).toBe(true);
  const stopping = await relay.get(new Request(url()), at());
  expect(stopping.status).toBe(200);
  expect(stopping.headers.get("Content-Type")).toBe("text/event-stream");
  expect(stopping.headers.get("Connection")).toBe("close");
  expect(await stopping.text()).toBe("");
  expect((await relay.post(post(seed("late")), at())).status).toBe(503);
});

test("shutdown discards an unread subscriber's queued frames instead of waiting for the reader", async () => {
  const relay = makeCollaborationRelay(), reader = (await relay.get(new Request(url(2)), at())).body!.getReader();
  await reader.read();
  expect((await relay.post(post(seed("buffered edit")), at())).status).toBe(201);
  relay.stop();
  await expect(reader.read()).rejects.toMatchObject({ name: "AbortError" });
});

test("re-evaluating the server module keeps its seeded room and does not add signal listeners", async () => {
  const relay = serverCollaborationRelay(), address = at(randomUUID()), listeners = process.listenerCount("SIGTERM");
  const first = seed("survived hot reload");
  await relay.post(post(first), address);
  vi.resetModules();
  const reloaded = (await import("../../../src/adapters/inbound/http/collaboration")).serverCollaborationRelay();
  expect((await (await reloaded.get(snapshot(), address)).json()).update).toBe(first.update);
  expect(process.listenerCount("SIGTERM")).toBe(listeners);
});
