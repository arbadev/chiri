// After `npm run build`: node --experimental-eventsource tests/adapters/collaboration-runtime.ts
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import * as Y from "yjs";

/** Also used against the standalone image, with docker stop instead of a local signal. */
export async function checkLiveRelay(origin: string, stop: () => Promise<void>, limitMs: number) {
  const signal = AbortSignal.timeout(40_000), page = await fetch(origin, { signal });
  assert.equal(page.status, 200);
  await page.arrayBuffer();
  const room = `${origin}/api/collaboration/${randomUUID()}`, url = `${room}?client=1`;
  const a = new EventSource(url), b = new EventSource(`${room}?client=2`), doc = new Y.Doc();
  const next = (source: EventSource, event: string) => once(source, event, { signal });
  const post = async (type: string, update: Uint8Array) => {
    const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, signal,
      body: JSON.stringify({ type, lineage: "runtime-check", update: Buffer.from(update).toString("base64") }) });
    assert.deepEqual(await response.json(), { ok: true });
    return response.status;
  };
  const idle = new AbortController();
  try {
    const [first, second, unread] = await Promise.all([next(a, "hello"), next(b, "hello"),
      fetch(`${room}?client=3`, { signal: AbortSignal.any([signal, idle.signal]) })]);
    assert.equal(unread.status, 200);
    for (const [event] of [first, second]) assert.deepEqual(JSON.parse(event.data), { lineage: null, update: null, presence: [] });
    const started = next(b, "hello");
    assert.equal(await post("seed", Y.encodeStateAsUpdate(doc)), 201);
    await started;
    doc.getText().insert(0, "test update");
    const update = Y.encodeStateAsUpdate(doc), delivered = next(b, "update");
    assert.equal(await post("update", update), 200);
    assert.equal(JSON.parse((await delivered)[0].data).update, Buffer.from(update).toString("base64"));
    const disconnected = Promise.all([next(a, "error"), next(b, "error")]);
    const start = performance.now();
    await stop();
    const ms = Math.round(performance.now() - start);
    assert.ok(ms < limitMs, `stop took ${ms} ms (limit ${limitMs})`);
    await disconnected;
    assert.equal(unread.bodyUsed, false);
    return ms;
  } finally { a.close(); b.close(); doc.destroy(); idle.abort(); }
}

async function checkNext(mode: "dev" | "start") {
  const child = spawn(process.execPath, [resolve("node_modules/next/dist/bin/next"), mode, "--hostname", "127.0.0.1", "--port", "0"], {
    detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, DATABASE_URL: "", SUGGESTION_PROVIDER: "fake", NEXT_TELEMETRY_DISABLED: "1" },
  });
  const exited = once(child, "exit"), ready = Promise.withResolvers<string>();
  let log = "";
  function record(chunk: Buffer) {
    log += chunk.toString();
    const origin = /http:\/\/127\.0\.0\.1:\d+/.exec(log)?.[0];
    if (origin) ready.resolve(origin);
  }
  child.stdout.on("data", record); child.stderr.on("data", record);
  const timeout = (ms: number) => delay(ms, null, { ref: false }).then(() => { throw new Error(`next ${mode} timed out`); });
  try {
    const origin = await Promise.race([ready.promise, timeout(30_000), exited.then(() => { throw new Error("server exited before ready"); })]);
    const ms = await checkLiveRelay(origin, async () => {
      process.kill(-child.pid!, "SIGTERM");
      await Promise.race([exited, timeout(5_000)]);
    }, mode === "start" ? 1_000 : 5_000);
    assert.doesNotMatch(log, /Yjs was already imported/i);
    console.log(`next ${mode}: two streams joined, update delivered, no duplicate Yjs warning; stopped in ${ms} ms`);
  } finally {
    if (child.exitCode === null && child.signalCode === null) { process.kill(-child.pid!, "SIGKILL"); await exited; }
  }
}
if (import.meta.main) { await checkNext("start"); await checkNext("dev"); }
