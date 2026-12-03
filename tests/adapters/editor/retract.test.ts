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
  append(live, " Typed meanwhile.");
  live.retract(steps);
  expect(live.snapshot().markdown).toBe("# Proposal\n\nOriginal words. Typed meanwhile.");
  expect(live.merge(stored.held)).toBe(true);
  expect(live.snapshot().markdown).toBe("# Proposal\n\nOriginal words. Typed meanwhile.");
  // Another writer that merges both histories ends with the same text.
  const other = Manuscript.fromBytes(stored.held.state);
  expect(other.merge(live.held)).toBe(true);
  expect(other.snapshot().markdown).toBe(live.snapshot().markdown);
  for (const copy of [live, stored, other]) copy.destroy();
});
