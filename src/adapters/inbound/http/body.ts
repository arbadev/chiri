import { InvalidRequest } from "../../../domain/errors";

// Six fully JSON-escaped 100k strings plus their instructions and the envelope fit in 4 MiB.
const maxBodyBytes = 4 * 1024 * 1024;
export async function readBody(request: Request): Promise<unknown> {
  const type = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (!request.body || type !== "application/json") throw new InvalidRequest({ field: "body" });
  const reader = request.body.getReader(), decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, text = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      bytes += value.byteLength;
      if (bytes > maxBodyBytes) throw new InvalidRequest({ field: "body" });
      text += decoder.decode(value, { stream: true });
    }
  } catch (e) {
    void reader.cancel().catch(() => {});
    throw e;
  } finally { reader.releaseLock(); }
}
