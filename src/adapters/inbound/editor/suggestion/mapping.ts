import { Fragment, type Node } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { Mapping, StepMap } from "@tiptap/pm/transform";
import { bindingTransaction } from "../collaboration/binding";

// The Yjs binding applies another writer's update, and this writer's own undo and redo, as one step that replaces every
// changed top-level block and every block between them (ENG-8 §8.2). Mapped through that step, a passage inside it is lost.
// This rebuilds a fine position map from the documents before and after the change.
export function changeMap(before: Node, after: Node): StepMap {
  const ranges: number[] = [];
  let pos = 0;
  // Touching ranges become one: a position between them must map past both, and a step map stops at the first.
  const push = (from: number, oldSize: number, newSize: number) => {
    const at = ranges.length - 3;
    if (at >= 0 && ranges[at]! + ranges[at + 1]! === from) ranges.splice(at + 1, 2, ranges[at + 1]! + oldSize, ranges[at + 2]! + newSize);
    else ranges.push(from, oldSize, newSize);
  };
  // Pair the blocks whose key is found once on each side, in order; `between` compares what lies between two pairs.
  function align(a: readonly Node[], b: readonly Node[], key: (node: Node) => unknown, between: (a: readonly Node[], b: readonly Node[]) => void) {
    const once = (list: readonly Node[]) => {
      const seen = new Map<unknown, number>();
      list.forEach((node, index) => { const k = key(node); seen.set(k, seen.has(k) ? -1 : index); });
      return seen;
    };
    const inA = once(a), inB = once(b);
    let i = 0, j = 0;
    a.forEach((node, index) => {
      const k = key(node), at = inB.get(k) ?? -1;
      if (inA.get(k) !== index || at < j) return;
      between(a.slice(i, index), b.slice(j, at));
      pos += node.nodeSize; i = index + 1; j = at + 1;
    });
    between(a.slice(i), b.slice(j));
  }
  function diff(a: readonly Node[], b: readonly Node[]) {
    // Equal blocks still unpaired here are repeated or moved, so which one became which is unknown: replace them whole.
    // Otherwise a deleted passage could land on an identical neighbour (ENG-8 appendix F) and Accept act on it.
    let p = 0, q = 0;
    while (p < a.length && p < b.length && a[p]!.eq(b[p]!)) p++;
    while (q < a.length - p && q < b.length - p && a[a.length - 1 - q]!.eq(b[b.length - 1 - q]!)) q++;
    const size = (nodes: readonly Node[]) => Fragment.from(nodes).size;
    if (p) push(pos, size(a.slice(0, p)), size(b.slice(0, p)));
    pos += size(a.slice(0, p));
    const old = Fragment.from(a.slice(p, a.length - q)), next = Fragment.from(b.slice(p, b.length - q));
    const start = old.findDiffStart(next);
    if (start !== null) {
      let { a: endA, b: endB } = old.findDiffEnd(next)!;
      const overlap = start - Math.min(endA, endB);
      if (overlap > 0) { endA += overlap; endB += overlap; }
      push(pos + start, endA - start, endB - start);
    }
    pos += old.size;
    if (q) push(pos, size(a.slice(a.length - q)), size(b.slice(b.length - q)));
    pos += size(a.slice(a.length - q));
  }
  // Blocks the change did not touch are the same objects on both sides. Only an object found once on each side anchors:
  // code or a copying drag can put one object in twice. Between those, a rebuilt block anchors by content found once there.
  align(before.content.content, after.content.content, node => node, (a, b) => align(a, b, node => JSON.stringify(node.toJSON()), diff));
  return new StepMap(ranges);
}

const rebuilt = new WeakMap<Transaction, Mapping>();
// The map that a passage, its marks and an in-flight request follow through one transaction, computed once for all three.
export function transactionMapping(tr: Transaction): Mapping {
  if (!tr.docChanged || !bindingTransaction(tr)) return tr.mapping;
  let mapping = rebuilt.get(tr);
  if (!mapping) rebuilt.set(tr, mapping = new Mapping([changeMap(tr.before, tr.doc)]));
  return mapping;
}
