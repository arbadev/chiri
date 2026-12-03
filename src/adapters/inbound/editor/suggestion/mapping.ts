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
  // Pair the blocks whose key is found once on each side, in order.
  function anchors(a: readonly Node[], b: readonly Node[], key: (node: Node) => unknown) {
    const once = (list: readonly Node[]) => {
      const seen = new Map<unknown, number>();
      list.forEach((node, index) => { const k = key(node); seen.set(k, seen.has(k) ? -1 : index); });
      return seen;
    };
    const inA = once(a), inB = once(b);
    const pairs = new Map<number, number>();
    let last = -1;
    for (const [k, i] of inA) {
      const j = inB.get(k) ?? -1;
      if (i >= 0 && j > last) { pairs.set(i, j); last = j; }
    }
    return pairs;
  }
  function align(a: readonly Node[], b: readonly Node[], pairs: ReadonlyMap<number, number>, between: (a: readonly Node[], b: readonly Node[]) => void) {
    let i = 0, j = 0;
    for (const [left, right] of pairs) {
      between(a.slice(i, left), b.slice(j, right));
      pos += a[left]!.nodeSize; i = left + 1; j = right + 1;
    }
    between(a.slice(i), b.slice(j));
  }
  const a = before.content.content, b = after.content.content, unchanged = anchors(a, b, node => node);
  // Only blocks the binding didn't keep can be the source of a rebuilt twin, including one from another gap.
  const priorText = new Set(a.filter((_, i) => !unchanged.has(i)).map(node => node.textContent));
  function paired(a: Node, b: Node, adjacent = false) {
    if (a.eq(b)) return false; // Unpaired equal blocks are ambiguous twins.
    const x = a.textContent, y = b.textContent;
    // A rebuilt twin from elsewhere is not evidence that this paragraph was edited into it.
    if (x !== y && priorText.has(y)) return false;
    const n = Math.min(x.length, y.length);
    let head = 0, tail = 0;
    while (head < n && x[head] === y[head]) head++;
    while (tail < n - head && x[x.length - tail - 1] === y[y.length - tail - 1]) tail++;
    // One insertion or deletion, or some surviving writing; matching wrappers and punctuation alone prove nothing.
    if (adjacent) return x.length > 0 && head + tail === x.length;
    return head + tail === n || /[\p{L}\p{N}]/u.test(x.slice(0, head) + x.slice(x.length - tail));
  }
  function diff(a: readonly Node[], b: readonly Node[]) {
    if (!a.length && !b.length) return;
    // Pair blocks before comparing characters: even unrelated paragraphs share their wrapper and often a full stop.
    if (a.length > 1 && a.length === b.length && new Set(a.map(n => n.textContent)).size === a.length &&
        new Set(b.map(n => n.textContent)).size === b.length && a.every((node, i) => paired(node, b[i]!, true))) {
      a.forEach((node, i) => diff([node], [b[i]!]));
      return;
    }
    const old = Fragment.from(a), next = Fragment.from(b);
    const lone = a.length === 1 && b.length === 1;
    const splitOrJoin = !lone && a.length > 0 && b.length > 0 && (a.length === 1 || b.length === 1) &&
      [...a, ...b].every(node => node.isTextblock && node.sameMarkup(a[0]!)) &&
      a.map(node => node.textContent).join("") === b.map(node => node.textContent).join("");
    if (!splitOrJoin && !(lone && paired(a[0]!, b[0]!))) {
      push(pos, old.size, next.size); pos += old.size; return;
    }
    const start = old.findDiffStart(next);
    if (start !== null) {
      let { a: endA, b: endB } = old.findDiffEnd(next)!;
      const overlap = start - Math.min(endA, endB);
      if (overlap > 0) { endA += overlap; endB += overlap; }
      push(pos + start, endA - start, endB - start);
    }
    pos += old.size;
  }
  // Blocks the change did not touch are the same objects on both sides. Only an object found once on each side anchors:
  // code or a copying drag can put one object in twice. Between those, a rebuilt block anchors by content found once there.
  align(a, b, unchanged, (left, right) => {
    if (left.length || right.length) align(left, right, anchors(left, right, node => JSON.stringify(node.toJSON())), diff);
  });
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
