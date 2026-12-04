import { Effect, Stream } from "effect";
import { createDecoder, readVarUint } from "lib0/decoding";
import { applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";
import type { CollaborationChannel, CollaborationTransport } from "../../../../application/ports/collaboration-transport";
import { ClientId, type Held, type Outgoing } from "../../../../domain/collaboration";
import type { DocumentId } from "../../../../domain/model";
import type { Binding } from "./binding";
import { Manuscript, received } from "./manuscript";

export type Connection = "connecting" | "connected" | "reconnecting" | "offline" | "waiting" | "separate";
// A missing or damaged copy listens without publishing. Adoption remounts the editor and joins with its new client id.
export function joinRoom(transport: typeof CollaborationTransport.Service, id: DocumentId, binding: Binding | null,
  damaged: { markdown: string; checkpoint: string | null } | null, replace: (next: Manuscript, separate: boolean) => Promise<void>, state: (connection: Connection) => void) {
  const client = ClientId.make(binding?.copy.doc.clientID ?? crypto.getRandomValues(new Uint32Array(1))[0]!);
  let channel: CollaborationChannel | undefined, connected = false, replacing = false, offline = false;
  let scope = new AbortController(), retry: ReturnType<typeof setTimeout> | undefined, backoff = 250;
  let timer = binding ? setTimeout(() => { offline = true; state("offline"); }, 5000) : undefined;
  function lost() {
    connected = false;
    if (scope.signal.aborted) return;
    if (!binding) return state("waiting");
    if (!offline) state("reconnecting");
    timer ??= setTimeout(() => { offline = true; state("offline"); }, 5000);
  }
  function rejoin() {
    if (scope.signal.aborted) return;
    lost(); scope.abort(); channel = undefined;
    retry = setTimeout(() => { scope = new AbortController(); open(); }, backoff);
    backoff = Math.min(8000, backoff * 2);
  }
  async function send(message: Outgoing) {
    const { signal } = scope;
    if (!channel || signal.aborted || replacing) return;
    const result = await Effect.runPromise(Effect.result(channel.send(message)), { signal }).catch(() => null);
    if (!result || signal.aborted || result._tag === "Success") return;
    if (result.failure._tag === "LineageMismatch") {
      try { await joined(result.failure.held); } catch { rejoin(); }
    } else rejoin(); // A failed POST needn't have closed the stream.
  }
  async function joined(held: Held) {
    if (scope.signal.aborted || replacing) return;
    if (!held && !binding && damaged === null) { state("waiting"); return; }
    if ((!binding && (held || damaged !== null)) || (held && binding && held.lineage !== binding.copy.lineage)) {
      const remote = held && Manuscript.fromBytes(held.state, held.lineage);
      let checkpoint: Manuscript | null = null;
      if (damaged?.checkpoint) { try { checkpoint = Manuscript.read(damaged.checkpoint); } catch { /* Already backed up. */ } }
      const separate = !!held && (!!binding || (!!checkpoint && checkpoint.lineage !== held.lineage));
      if (remote && checkpoint) { remote.merge(checkpoint.held); checkpoint.destroy(); }
      const next = remote ?? checkpoint ?? Manuscript.seed(damaged!.markdown);
      replacing = true;
      try { await replace(next, separate); }
      catch { replacing = false; lost(); }
      return;
    }
    if (!binding) return;
    if (held) {
      const checked = Manuscript.fromBytes(held.state, held.lineage);
      try { binding.copy.merge(checked.held); } finally { checked.destroy(); }
    }
    connected = true;
    const { lineage, state: bytes } = binding.copy.held;
    await send(held ? { _tag: "update", lineage, update: bytes } : { _tag: "start", lineage, state: bytes });
    if (connected && !replacing && !scope.signal.aborted) {
      clearTimeout(timer); timer = undefined; offline = false; backoff = 250;
      state("connected");
      // When this stream closed the relay forgot this writer and the others dropped it on `left`, but each keeps its last
      // clock and ignores an announcement that repeats it. Renew it, so a writer who rejoins is shown before they next move.
      binding.awareness.setLocalState(binding.awareness.getLocalState());
    }
  }
  const update = (update: Uint8Array, origin: unknown) => {
    if (connected && binding && origin !== received) void send({ _tag: "update", lineage: binding.copy.lineage, update });
  };
  // Only the latest caret matters. Never queue a connection-consuming POST for every keystroke.
  let postingPresence = false, presenceChanged = false;
  function presence() {
    if (!binding || !connected || replacing || scope.signal.aborted) return;
    if (postingPresence) { presenceChanged = true; return; }
    postingPresence = true; presenceChanged = false;
    void send({ _tag: "presence", update: encodeAwarenessUpdate(binding.awareness, [client]) }).finally(() => {
      postingPresence = false;
      if (presenceChanged) presence();
    });
  }
  const localPresence = (_changes: unknown, origin: unknown) => { if (origin === "local") void presence(); };
  binding?.copy.doc.on("update", update);
  binding?.awareness.on("update", localPresence);
  function open() { Effect.runFork(Effect.scoped(Effect.gen(function*() {
    channel = yield* transport.connect(id, client);
    yield* Stream.runForEach(channel.events, event => Effect.promise(async () => {
      if (scope.signal.aborted || replacing) return;
      try {
        switch (event._tag) {
          case "joined":
            if (binding) {
              const absent = new Set(binding.awareness.getStates().keys());
              absent.delete(client);
              for (const bytes of event.presence) {
                // The relay's snapshot carries one awareness entry per connected writer.
                const frame = createDecoder(bytes);
                if (readVarUint(frame) !== 1) throw new Error("Expected one writer per presence update");
                absent.delete(readVarUint(frame));
                applyAwarenessUpdate(binding.awareness, bytes, received);
              }
              removeAwarenessStates(binding.awareness, [...absent], received);
              binding.chooseName(true);
            }
            return await joined(event.held);
          case "reconnecting": return lost();
          case "update": if (binding && connected) binding.copy.receive(event.update); return;
          case "presence": if (binding) { applyAwarenessUpdate(binding.awareness, event.update, received); binding.chooseName(false); } return;
          case "left": if (binding) removeAwarenessStates(binding.awareness, [event.clientId], received); return;
        }
      } catch { rejoin(); }
    }));
  })), { signal: scope.signal }); }
  open();
  return () => {
    clearTimeout(timer); clearTimeout(retry); scope.abort();
    binding?.copy.doc.off("update", update);
    binding?.awareness.off("update", localPresence);
  };
}
