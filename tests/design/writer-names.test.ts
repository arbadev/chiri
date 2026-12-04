import { expect, it } from "vitest";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from "y-protocols/awareness";
import * as Y from "yjs";
import { bindManuscript, type Binding } from "../../src/adapters/inbound/editor/collaboration/binding";
import { Manuscript } from "../../src/adapters/inbound/editor/collaboration/manuscript";
import { cleanName, fits, inks, roster } from "../../src/adapters/inbound/editor/collaboration/writers";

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

// A room as the relay's snapshot would leave it: one awareness state per writer, ids from 100.
function room(users: Array<{ name?: unknown; color?: string }>) {
  const awareness = new Awareness(new Y.Doc());
  users.forEach((user, i) => awareness.states.set(100 + i, { user }));
  return awareness;
}

it("a writer with no name is a guest, told apart by number, and writers who chose a name come first", () => {
  const alone = room([{ color: inks.green }]);
  expect(roster(alone)).toEqual([{ id: 100, name: "Guest", tone: "green", label: "Guest", named: false }]);
  // A name that is blank after cleaning is no name; a literal "Guest" is a name that shares the placeholder's, so all three are numbered.
  const crowd = room([{ color: inks.blue }, { name: " \u0001 ", color: inks.plum }, { name: "Guest", color: inks.teal }, { name: "Mina", color: inks.rose }]);
  expect(roster(crowd).map(({ label, named, tone }) => [label, named, tone])).toEqual([
    ["Guest (3)", true, "teal"], ["Mina", true, "rose"], ["Guest (1)", false, "blue"], ["Guest (2)", false, "plum"],
  ]);
  // An unknown ink still gets one; an ill-typed name is none.
  expect(roster(room([{ name: 42, color: "#abcdef" }]))[0]).toMatchObject({ label: "Guest", tone: "blue", named: false });
  alone.destroy(); crowd.destroy();
});

it("the writers that fit are the most that leave room for +N, and +N is needed only when some are left out", () => {
  expect(fits([], 500, 8, 40)).toBe(0);
  expect(fits([50, 50], 108, 8, 40)).toBe(2); // Both fit, so no +N.
  expect(fits([50, 50], 107, 8, 40)).toBe(1); // One short: the second goes, and +N takes its place.
  expect(fits([50, 50], 97, 8, 40)).toBe(0); // Not even one writer with +N: all are in the list.
  expect(fits([30, 30, 30], 106, 8, 100)).toBe(3); // The last writer needs only its own width, not +N's.
  expect(fits([30, 30, 30], 105, 8, 100)).toBe(0);
  for (let room = 0; room < 400; room += 7) expect(fits([60, 44, 80, 52, 70], room + 7, 8, 40)).toBeGreaterThanOrEqual(fits([60, 44, 80, 52, 70], room, 8, 40)); // More room never shows fewer.
});
