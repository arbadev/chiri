import { Clock, Effect } from "effect";
import { describe, expect, test } from "vitest";
import { makeDocumentHandlers } from "../../../src/adapters/inbound/http/documents";
import { makeHttpRepository } from "../../../src/adapters/outbound/document/http";
import { makeInMemoryRepository } from "../../../src/adapters/outbound/document/in-memory";
import { MAX_MARKDOWN_LENGTH } from "../../../src/domain/limits";
import { documentRepositoryContract } from "../../contract/document-repository";
import { document, otherId } from "../../fixtures/eng-2";

const address = (documentId: string) => ({ params: Promise.resolve({ documentId }) });
const post = (text: string, type = "application/json") => new Request("http://chiri.test/api/documents", {
  method: "POST", headers: { "content-type": type }, body: text,
});
function server(clock?: Clock.Clock) {
  const store = makeInMemoryRepository();
  const stamped = <A, E>(op: Effect.Effect<A, E>) => clock ? op.pipe(Effect.provideService(Clock.Clock, clock)) : op;
  const handlers = makeDocumentHandlers(Effect.succeed({ ...store,
    create: doc => stamped(store.create(doc)), save: (doc, rev) => stamped(store.save(doc, rev)),
  }));
  const client = () => makeHttpRepository((url, options) => {
    const request = new Request(new URL(String(url), "http://chiri.test"), options);
    const id = new URL(request.url).pathname.split("/")[3];
    return id ? request.method === "PUT" ? handlers.save(request, address(id)) : handlers.get(request, address(id))
      : request.method === "POST" ? handlers.create(request) : handlers.list(request);
  });
  return { client, handlers, store };
}
documentRepositoryContract("HTTP to document handlers", clock => server(clock).client(), clock => {
  const { client } = server(clock);
  return [client(), client()];
});

describe("document routes", () => {
  test.each([
    ["bad id", { ...document, id: "not-an-id" }], ["negative revision", { ...document, revision: -1 }],
    ["oversized markdown", { ...document, markdown: "x".repeat(MAX_MARKDOWN_LENGTH + 1) }],
    ["non-text markdown", { ...document, markdown: 0 }], ["unrepresentable text", { ...document, markdown: "a\0b" }],
    ["unpaired surrogate", { ...document, markdown: "\ud800" }],
  ])("rejects %s without writing", async (_name, body) => {
    const { handlers, store } = server();
    expect((await handlers.create(post(JSON.stringify(body)))).status).toBe(400);
    expect(await Effect.runPromise(store.list())).toEqual([]);
  });
  test("rejects non-JSON, malformed JSON and an oversized byte stream before writing", async () => {
    const { handlers, store } = server();
    for (const request of [post(JSON.stringify(document), "text/plain"), post("{"), post(" ".repeat(4 * 1024 * 1024) + JSON.stringify(document))]) {
      expect((await handlers.create(request)).status).toBe(400);
    }
    expect(await Effect.runPromise(store.list())).toEqual([]);
  });
  test("validates the address, body id and expected revision before saving", async () => {
    const { handlers, store } = server();
    await Effect.runPromise(store.create(document));
    const payload = { document: { ...document, markdown: "new", revision: document.revision + 1 }, expectedRevision: document.revision };
    expect((await handlers.get(post(""), address("invalid"))).status).toBe(400);
    expect((await handlers.save(post(JSON.stringify(payload)), address(otherId))).status).toBe(400);
    expect((await handlers.save(post(JSON.stringify({ ...payload, expectedRevision: 1.5 })), address(document.id))).status).toBe(400);
    expect(await Effect.runPromise(store.get(document.id))).toEqual(document);
  });
  test("a backend failure discloses no details; mutable responses forbid caching", async () => {
    const { get } = makeDocumentHandlers(Effect.die(new Error("private connection details")));
    const response = await get(post(""), address(document.id));
    expect(response.status).toBe(503);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ error: { _tag: "RepositoryError" } });
  });
  test("offline, proxy errors and malformed or wrong-id successes are unavailable, not missing", async () => {
    const responses = [() => Promise.reject(new Error("offline")), () => Promise.resolve(new Response("Not Found", { status: 404 })),
      () => Promise.resolve(Response.json({ error: { _tag: "DocumentNotFound" } }, { status: 500 })),
      () => Promise.resolve(Response.json({})), () => Promise.resolve(Response.json({ ...document, id: otherId }))];
    for (const send of responses) expect((await Effect.runPromise(Effect.flip(makeHttpRepository(send).get(document.id))))._tag).toBe("RepositoryError");
  });
});
