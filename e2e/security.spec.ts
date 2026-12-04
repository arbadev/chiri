import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Response } from "@playwright/test";
import { connected, editor, original, pair } from "./collaboration-helpers";

// SEC-2: the fixes a writer or a browser would notice. The rules themselves are unit and contract tests.
const protections = { "x-frame-options": "DENY", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
const unprotected = (seen: [string, Record<string, string>][]) => seen.flatMap(([url, headers]) =>
  Object.entries(protections).some(([key, value]) => headers[key] !== value) || "x-powered-by" in headers ? [url] : []);
const head = (request: APIRequestContext, id: string, client = 1) => request.head(`/api/collaboration/${id}?client=${client}`);

test("every page, asset, event stream and API response carries the browser protections and does not announce Next.js", async ({ page, request, baseURL }) => {
  const responses: Response[] = [];
  page.on("response", response => { if (response.url().startsWith(baseURL!)) responses.push(response); });
  await page.goto("/");
  await connected(page);
  const types = responses.map(response => response.request().resourceType());
  expect(types).toEqual(expect.arrayContaining(["document", "script", "eventsource", "fetch"]));
  const id = randomUUID(), room = `/api/collaboration/${id}?client=1`;
  const api = [
    await request.get(`/d/${id}`), await request.get("/no-such-page"), await request.get("/api/models"),
    await request.get("/api/documents"), await request.get(`/api/documents/${id}`), await request.put(`/api/documents/${id}`, { data: {} }),
    await request.post("/api/suggestions", { data: {} }), await request.get(room, { headers: { Accept: "application/json" } }),
    await head(request, id), await request.post(room, { data: {} }), await request.fetch(room, { method: "OPTIONS" }),
  ];
  expect(unprotected([
    ...await Promise.all(responses.map(async response => [response.url(), await response.allHeaders()] as [string, Record<string, string>])),
    ...api.map(response => [response.url(), response.headers()] as [string, Record<string, string>]),
  ])).toEqual([]);
});

test("a writer still joins and co-edits a document after 32 HEAD requests to its room", async ({ page: a, browser, request, baseURL }) => {
  const id = randomUUID();
  for (let client = 1; client <= 32; client++) expect((await head(request, id, client)).status()).toBe(200);
  const guest = await browser.newContext();
  try {
    const { b } = await pair(a, guest, baseURL, original, id);
    await a.keyboard.type("A is here. ");
    await expect(editor(b)).toContainText("A is here.");
    await b.keyboard.type("B too. ");
    await expect(editor(a)).toContainText("B too.");
  } finally { await guest.close(); }
});

test("a new document still joins after HEAD requests to 128 other documents' rooms", async ({ page: a, browser, request, baseURL }) => {
  for (let i = 0; i < 128; i++) expect((await head(request, randomUUID())).status()).toBe(200);
  const guest = await browser.newContext();
  try {
    const { b } = await pair(a, guest, baseURL);
    await b.keyboard.type("Joined. ");
    await expect(editor(a)).toContainText("Joined.");
  } finally { await guest.close(); }
});
