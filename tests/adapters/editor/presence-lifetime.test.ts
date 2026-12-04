import { expect, test, vi } from "vitest";

// y-protocols reads the clock through lib0/time, which keeps the Date.now it found when it loaded. The clock must be fake
// before anything imports it, or advancing time here would move nothing.
vi.useFakeTimers();
const { applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } = await import("y-protocols/awareness");
const { bindManuscript } = await import("../../../src/adapters/inbound/editor/collaboration/binding");
const { Manuscript } = await import("../../../src/adapters/inbound/editor/collaboration/manuscript");

// The relay is the authority on who is connected. A peer that renews nothing (a hidden window runs its timers once a minute)
// is still connected, so y-protocols' 30 s timeout must not remove it; only the relay's `left` or a rejoin snapshot does.
test("a peer that renews nothing for ten minutes stays listed, and goes at once when the relay says it left", () => {
  const a = bindManuscript(Manuscript.seed("Words."), false), b = bindManuscript(Manuscript.seed("Words."), false);
  try {
    a.chooseName(true); b.chooseName(true);
    const peer = b.awareness.clientID;
    applyAwarenessUpdate(a.awareness, encodeAwarenessUpdate(b.awareness, [peer]), "relay");
    expect(a.awareness.getStates().has(peer)).toBe(true);
    // a's check runs every three seconds; nothing from b reaches a meanwhile. Without the pin b is gone after thirty.
    vi.advanceTimersByTime(30_000); expect(a.awareness.getStates().has(peer)).toBe(true);
    vi.advanceTimersByTime(570_000); expect(a.awareness.getStates().has(peer)).toBe(true);
    // A renewal from the peer is still applied: its state changes reach a as before.
    b.rename("Mina");
    applyAwarenessUpdate(a.awareness, encodeAwarenessUpdate(b.awareness, [peer]), "relay");
    expect(a.awareness.getStates().get(peer)?.user.name).toBe("Mina");
    vi.advanceTimersByTime(600_000); expect(a.awareness.getStates().has(peer)).toBe(true);
    // What `left` does, and what a rejoin snapshot does for a writer who is absent from it.
    removeAwarenessStates(a.awareness, [peer], "relay");
    expect(a.awareness.getStates().has(peer)).toBe(false);
  } finally { a.destroy(); b.destroy(); }
});

test("this writer's own presence is still renewed on its fifteen-second timer", () => {
  const a = bindManuscript(Manuscript.seed("Words."), false);
  try {
    const renewed = vi.fn();
    a.awareness.on("update", (_changes: unknown, origin: unknown) => { if (origin === "local") renewed(); });
    vi.advanceTimersByTime(14_000); expect(renewed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(4_000); expect(renewed).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(15_000); expect(renewed).toHaveBeenCalledTimes(2); // And again: only remote states are held.
  } finally { a.destroy(); }
});
