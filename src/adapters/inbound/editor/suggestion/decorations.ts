import { ChangeSet, simplifyChanges, type TokenEncoder } from "@tiptap/pm/changeset";
import { DOMSerializer, Fragment, type Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Transform, type Mapping } from "@tiptap/pm/transform";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { TextRange } from "../../../../domain/model";
import styles from "./suggestion.module.css";

// The default encoder ignores marks and attributes: even bold-only suggestions must be visible.
const tokens: TokenEncoder<string | number> = {
  encodeCharacter: (char, marks) => marks.length ? `${char}:${JSON.stringify(marks.map(mark => mark.toJSON()))}` : char,
  encodeNodeStart: node => `${node.type.name}:${JSON.stringify(node.attrs)}`,
  encodeNodeEnd: node => `/${node.type.name}`,
  compareTokens: (a, b) => a === b,
};

function insertion(at: number, content: Fragment, block = false) {
  return Decoration.widget(at, view => {
    const ins = view.dom.ownerDocument.createElement("ins");
    if (block) ins.className = styles.block!;
    DOMSerializer.fromSchema(view.state.schema).serializeFragment(content, {}, ins);
    return ins;
  }, { side: -2, marks: [], kind: "insert", content });
}

function inlineRange(doc: Node, from: number, to: number) {
  const start = doc.resolve(from);
  return start.parent.inlineContent && start.sameParent(doc.resolve(to));
}

export function diffDecorations(doc: Node, range: TextRange, replacement: Fragment): DecorationSet {
  const proposed = new Transform(doc).replaceWith(range.from, range.to, replacement);
  const changes = ChangeSet.create(doc, undefined, tokens).addSteps(proposed.doc, proposed.mapping.maps, null);
  const decorations: Decoration[] = [];
  const deletion = (from: number, to: number) => Decoration.inline(from, to, { nodeName: "del" }, { kind: "delete" });
  if (changes.changes.every(c => inlineRange(doc, c.fromA, c.toA) && inlineRange(proposed.doc, c.fromB, c.toB))) {
    for (const { fromA, toA, fromB, toB } of simplifyChanges(changes.changes, proposed.doc)) {
      if (fromA < toA) decorations.push(deletion(fromA, toA));
      if (fromB < toB) decorations.push(insertion(toA, proposed.doc.slice(fromB, toB).content));
    }
  } else {
    // Structural tokens (e.g. paragraph → list) need their enclosing blocks to render faithfully.
    const original = doc.slice(range.from, range.to).content;
    let first = 0, lastA = original.childCount, lastB = replacement.childCount, pos = range.from;
    while (first < lastA && first < lastB && original.child(first).eq(replacement.child(first))) pos += original.child(first++).nodeSize;
    while (lastA > first && lastB > first && original.child(lastA - 1).eq(replacement.child(lastB - 1))) { lastA--; lastB--; }
    for (let i = first; i < lastA; i++) {
      const end = pos + original.child(i).nodeSize;
      decorations.push(Decoration.node(pos, end, { nodeName: "del", class: styles.block! }, { kind: "delete-block" }));
      pos = end;
    }
    if (first < lastB) decorations.push(insertion(pos, Fragment.fromArray(replacement.content.slice(first, lastB)), true));
  }
  return DecorationSet.create(doc, decorations);
}

// Opposite associations keep insertions just outside the target from stealing its identity.
export function mapTarget(range: TextRange, mapping: Mapping, doc: Node): TextRange | null {
  let { from, to } = range;
  for (const step of mapping.maps) {
    let nextFrom = step.map(from, 1), nextTo = step.map(to, -1);
    step.forEach((start, end, afterStart, afterEnd) => {
      if (start <= from && from < end) nextFrom = afterEnd;
      if (start < to && to <= end) nextTo = afterStart;
    });
    if (nextFrom >= nextTo) return null;
    from = nextFrom; to = nextTo;
  }
  const start = doc.resolve(from), end = doc.resolve(to);
  return { from: start.depth ? start.before(1) : from, to: end.depth ? end.after(1) : to };
}

type Overlay = { range: TextRange | null; diff: DecorationSet; bar?: HTMLElement; mark?: boolean; dim?: boolean };
export const emptyOverlay: Overlay = { range: null, diff: DecorationSet.empty };
export const overlayKey = new PluginKey<Overlay>("suggestion-overlay");
export const overlayPlugin = new Plugin<Overlay>({
  key: overlayKey,
  state: {
    init: () => emptyOverlay,
    apply(tr, last) {
      const next: Overlay | undefined = tr.getMeta(overlayKey);
      if (next) return next;
      if (!last.range || !tr.docChanged) return last;
      const range = mapTarget(last.range, tr.mapping, tr.doc);
      return range ? { ...last, range, diff: last.diff.map(tr.mapping, tr.doc) } : emptyOverlay;
    },
  },
  props: { decorations(state) {
    const overlay = overlayKey.getState(state);
    if (!overlay?.range || !overlay.bar) return null;
    const { range, diff, bar, mark, dim } = overlay;
    return diff.add(state.doc, controlDecorations(state.doc, range, bar, mark, dim));
  } },
});

function controlDecorations(doc: Node, range: TextRange, bar: HTMLElement, mark = false, dim = false) {
  const controls = [Decoration.widget(range.to, bar, { key: "suggestion-bar", side: -1, stopEvent: () => true, ignoreSelection: true })];
  if (mark) controls.push(Decoration.inline(range.from, range.to, { nodeName: "mark" }));
  if (dim) doc.nodesBetween(range.from, range.to, (node, pos) => {
    controls.push(Decoration.node(pos, pos + node.nodeSize, { class: "stale" }));
    return false;
  });
  return controls;
}
