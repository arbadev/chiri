import { expect, test } from "vitest";
import * as Y from "yjs";
import { Manuscript } from "../../../src/adapters/inbound/editor/collaboration/manuscript";

const append = (copy: Manuscript, text: string) => {
  const paragraph = copy.doc.getXmlFragment("default").get(1) as Y.XmlElement;
  const content = paragraph.get(0) as Y.XmlText;
  content.insert(content.length, text);
};

test("steps a server stored after the writer let them go leave the text, and stay out when the stored history returns", () => {
  const live = Manuscript.seed("# Proposal\n\nOriginal words.");
  // The Accept's steps, staged on a copy as the editor does, and the server's history once that write landed.
  const stored = Manuscript.fromBytes(live.held.state);
  append(stored, " Accepted.");
  const steps = Y.encodeStateAsUpdate(stored.doc, Y.encodeStateVector(live.doc));
  const retract = live.retraction(steps);
  append(live, " Typed meanwhile.");
  retract();
  const checkpoint = Manuscript.read(live.snapshot().sync);
  checkpoint.merge(stored.held);
  expect(checkpoint.snapshot().markdown).toBe("# Proposal\n\nOriginal words. Typed meanwhile."); checkpoint.destroy();
  live.publishRetraction(steps);
  expect(live.snapshot().markdown).toBe("# Proposal\n\nOriginal words. Typed meanwhile.");
  expect(live.merge(stored.held)).toBe(true);
  expect(live.snapshot().markdown).toBe("# Proposal\n\nOriginal words. Typed meanwhile.");
  // Another writer that merges both histories ends with the same text.
  const other = Manuscript.fromBytes(stored.held.state);
  expect(other.merge(live.held)).toBe(true);
  expect(other.snapshot().markdown).toBe(live.snapshot().markdown);
  for (const copy of [live, stored, other]) copy.destroy();
});

test.each([false, true])("a replaced passage keeps typing inside it after withdrawal; steps already relayed: %s", relayed => {
  const live = Manuscript.seed("# Proposal\n\nMy old words."), stored = Manuscript.fromBytes(live.held.state);
  const passage = (copy: Manuscript) => (copy.doc.getXmlFragment("default").get(1) as Y.XmlElement).get(0) as Y.XmlText;
  stored.doc.transact(() => { passage(stored).delete(3, 3); passage(stored).insert(3, "new"); });
  const steps = Y.encodeStateAsUpdate(stored.doc, Y.encodeStateVector(live.doc)), retract = live.retraction(steps);
  passage(live).insert(4, "X"); // Through the middle of the characters this Accept replaces.
  if (relayed) live.merge(stored.held);
  retract(); live.publishRetraction(steps);
  live.merge(stored.held);
  stored.merge(live.held);
  for (const copy of [live, stored]) { expect(copy.snapshot().markdown).toBe("# Proposal\n\nMy oXld words."); copy.destroy(); }
});
