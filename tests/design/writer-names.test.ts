import { expect, it } from "vitest";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from "y-protocols/awareness";
import * as Y from "yjs";
import { bindManuscript, type Binding } from "../../src/adapters/inbound/editor/collaboration/binding";
import { Manuscript } from "../../src/adapters/inbound/editor/collaboration/manuscript";
import { cleanName, fieldName, fits, inks, roster, spots } from "../../src/adapters/inbound/editor/collaboration/writers";

it("names are bounded plain text, even when a peer ignores the name field", () => {
  expect(cleanName(" <b>Quill</b> ")).toBe("<b>Quill</b>");
  expect(cleanName("\u202eA\u0000\u007fB\u2029 ")).toBe("AB");
  expect(cleanName("🌱".repeat(1000))).toBe("🌱".repeat(16));
  for (const value of ["", " \n ", {}, null, 42]) expect(cleanName(value)).toBe("");
});

it("the name field holds no more than the name keeps, counted the same way, so nothing is cut on save", () => {
  expect(fieldName("Alexandria Winterfield")).toBe("Alexandria Winte");
  expect(fieldName("🌱".repeat(17))).toBe("🌱".repeat(16)); // Sixteen characters, not sixteen UTF-16 units.
  // What the name drops does not count: leading spaces, control and format characters, line and paragraph separators.
  expect(fieldName(`  \u200b${"a".repeat(16)}b`)).toBe(`  \u200b${"a".repeat(16)}`);
  expect(fieldName("a\u2029".repeat(20))).toBe(`${"a\u2029".repeat(15)}a`);
  // Within the budget the field is left alone, a space typed between two words included.
  for (const value of ["", " \n ", "Ana ", "Mina", "a".repeat(16)]) expect(fieldName(value)).toBe(value);
  for (const value of ["Alexandria Winterfield", "🌱".repeat(40), `\u0000\u0000${"x".repeat(30)}`, " <b>Moss</b> very long name"]) {
    expect(cleanName(fieldName(value))).toBe(cleanName(value)); // Saving what the field holds keeps the same name.
    expect(fieldName(fieldName(value))).toBe(fieldName(value)); // And the field is not cut twice.
  }
});

it("carets at one spot read as one flag, led by the first in page order", () => {
  expect(spots([])).toEqual([]);
  expect(spots([{ x: 40, y: 587 }, { x: 40, y: 587 }])).toEqual([0, 0]);
  // A letter apart is another spot; a third writer at the first spot joins it wherever it comes in the page.
  expect(spots([{ x: 370, y: 457 }, { x: 387, y: 457 }, { x: 370, y: 457 }])).toEqual([0, 1, 0]);
  expect(spots([{ x: 40, y: 100 }, { x: 40, y: 129 }])).toEqual([0, 1]); // The same x on the next line.
  // Sub-pixel layout is one spot, and a run of near points follows its first.
  expect(spots([{ x: 10, y: 10 }, { x: 10.6, y: 10 }, { x: 11.2, y: 10 }])).toEqual([0, 0, 0]);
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
