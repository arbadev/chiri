import { Manuscript } from "./manuscript";

export { mergeUpdates } from "yjs";
export const openHistory = Manuscript.read;

export function seedRecord(markdown: string) {
  const copy = Manuscript.seed(markdown);
  try { return copy.snapshot().sync; } finally { copy.doc.destroy(); }
}
