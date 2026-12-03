import { randomUUID } from "node:crypto";
import { expect, test, vi } from "vitest";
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
  const relay = makeCollaborationRelay(), abort = new AbortController();
  try {
    const watcher = (await relay.get(new Request(url(2)), at())).body!.getReader();
    await watcher.read();
    const old = (await relay.get(new Request(url(), { signal: abort.signal }), at())).body!.getReader();
    await old.read();
    await relay.get(new Request(url()), at());
    expect((await old.read()).done).toBe(true);
    abort.abort();
    await relay.post(post({ type: "presence", update: "AA==" }), at());
    expect(new TextDecoder().decode((await watcher.read()).value)).toContain("event: presence");
    expect((await (await relay.get(snapshot(), at())).json()).presence).toEqual(["AA=="]);
  } finally { relay.stop(); }
});

test("capacity is bounded without evicting held state; an empty disconnected room frees its slot", async () => {
  const relay = makeCollaborationRelay(), message = seed("retained"), held = at(), empty = at(randomUUID());
  try {
    for (let i = 0; i < 32; i++) expect((await relay.get(new Request(url(i)), held)).status).toBe(200);
    expect((await relay.get(new Request(url(32)), held)).status).toBe(503);
    const spare = await relay.get(new Request(url()), empty);
    for (let i = 0; i < 126; i++) expect((await relay.post(post(message), at(randomUUID()))).status).toBe(201);
    const waiting = at(randomUUID());
    expect((await relay.post(post(message), waiting)).status).toBe(503);
    await spare.body!.cancel();
    expect((await relay.post(post(message), waiting)).status).toBe(201);
    expect((await relay.post(post(message), held)).status).toBe(201);
  } finally { relay.stop(); }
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

test("re-evaluating the server module keeps its seeded room and does not add signal listeners", async () => {
  const relay = serverCollaborationRelay(), address = at(randomUUID()), listeners = process.listenerCount("SIGTERM");
  const first = seed("survived hot reload");
  await relay.post(post(first), address);
  vi.resetModules();
  const reloaded = (await import("../../../src/adapters/inbound/http/collaboration")).serverCollaborationRelay();
  expect((await (await reloaded.get(snapshot(), address)).json()).update).toBe(first.update);
  expect(process.listenerCount("SIGTERM")).toBe(listeners);
});
