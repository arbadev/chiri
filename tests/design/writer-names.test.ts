import { expect, it } from "vitest";
import { applyAwarenessUpdate, encodeAwarenessUpdate } from "y-protocols/awareness";
import { bindManuscript, type Binding } from "../../src/adapters/inbound/editor/collaboration/binding";
import { Manuscript } from "../../src/adapters/inbound/editor/collaboration/manuscript";
import { cleanName, inks, roster } from "../../src/adapters/inbound/editor/collaboration/writers";

it("names are bounded plain text, even when a peer ignores the name field", () => {
  expect(cleanName(" <b>Quill</b> ")).toBe("<b>Quill</b>");
  expect(cleanName("\u202eA\u0000\u007fB\u2029 ")).toBe("AB");
  expect(cleanName("🌱".repeat(1000))).toBe("🌱".repeat(16));
  for (const value of ["", " \n ", {}, null, 42]) expect(cleanName(value)).toBe("");
});

it("the first six writers get different inks; a seventh reuses ink, never another person's identity", () => {
  const bindings: Binding[] = [];
  try {
    for (let i = 0; i < 7; i++) {
      const b = bindManuscript(Manuscript.seed("Words."), false);
      for (const p of bindings) applyAwarenessUpdate(b.awareness, encodeAwarenessUpdate(p.awareness, [p.awareness.clientID]), "peer");
      bindings.push(b); b.chooseName(true);
    }
    const peers = roster(bindings[6]!.awareness);
    expect(peers).toHaveLength(7);
    expect(new Set(peers.map(p => p.tone))).toEqual(new Set(Object.keys(inks)));
    expect(new Set(peers.map(p => p.label)).size).toBe(7);
    expect(peers.filter(p => / \([12]\)$/.test(p.label))).toHaveLength(2);
    const observer = bindings[6]!.awareness;
    for (const [i, name] of ["Robin", "Robin", "Robin (1)"].entries()) {
      const peer = bindings[i]!.awareness;
      peer.setLocalStateField("user", { ...peer.getLocalState()!.user, name });
      applyAwarenessUpdate(observer, encodeAwarenessUpdate(peer, [peer.clientID]), "peer");
    }
    expect(roster(observer).filter(p => p.name.startsWith("Robin")).map(p => p.label).sort()).toEqual(["Robin (1)", "Robin (2)", "Robin (3)"]);
  } finally { bindings.forEach(b => b.destroy()); }
});
