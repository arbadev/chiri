import { expect, type APIRequestContext } from "@playwright/test";
import { Manuscript } from "../../src/adapters/inbound/editor/collaboration/manuscript";

// Read the durable history, not the relay. Its text must agree with the ordinary document at the same revision.
export async function storedHistory(request: APIRequestContext, id: string) {
  const response = await request.get(`/api/documents/${id}?history`);
  expect(response.status()).toBe(200);
  const { markdown, revision, sync } = await response.json() as { markdown: string; revision: number; sync: string };
  const copy = Manuscript.read(sync);
  try { expect(copy.snapshot().markdown).toBe(markdown); return { markdown, revision, lineage: copy.lineage }; }
  finally { copy.destroy(); }
}
