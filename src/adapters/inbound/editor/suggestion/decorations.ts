import { ChangeSet, simplifyChanges, type Change, type TokenEncoder } from "@tiptap/pm/changeset";
import { DOMSerializer, Fragment, type Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Transform, type Mapping } from "@tiptap/pm/transform";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { TextRange } from "../../../../domain/model";
import { transactionMapping } from "./mapping";
import styles from "./suggestion.module.css";

// The default encoder ignores marks and attributes: even bold-only suggestions must be visible.
const tokens: TokenEncoder<string | number> = {
  encodeCharacter: (char, marks) => marks.length ? `${char}:${JSON.stringify(marks.map(mark => mark.toJSON()))}` : char,
  encodeNodeStart: node => `${node.type.name}:${JSON.stringify(node.attrs)}`,
  encodeNodeEnd: node => `/${node.type.name}`,
  compareTokens: (a, b) => a === b,
};

function insertion(at: number, content: Fragment, block = false, side = -2, replaces = false) {
  return Decoration.widget(at, view => {
    const ins = view.dom.ownerDocument.createElement("ins");
    if (block || replaces) ins.className = (block ? styles.block : styles.replaces)!;
    DOMSerializer.fromSchema(view.state.schema).serializeFragment(content, {}, ins);
    for (const link of ins.querySelectorAll("a[href]")) link.removeAttribute("href");
    // Chromium prunes a noneditable widget from the textbox's accessible children otherwise.
    ins.tabIndex = -1;
    ins.setAttribute("aria-description", ins.textContent);
    return ins;
  }, { side, marks: [], kind: "insert", content });
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
function insideGrapheme(doc: Node, at: number, end: boolean) {
  const pos = doc.resolve(at);
  if (!pos.textOffset) return 0;
  const text = pos.parent.child(pos.index()).text!;
  const part = graphemes.segment(text).containing(pos.textOffset)!;
  return part.index === pos.textOffset ? 0 : end ? part.index + part.segment.length - pos.textOffset : pos.textOffset - part.index;
}

function* equalSiblings(a: readonly Node[], b: readonly Node[], preferUnique = true): Generator<[number, number]> {
  // Large runs keep ordered equal anchors without allocating a quadratic LCS table.
  if (a.length * b.length > 65_536) {
    const positions = new Map<string, number[]>();
    for (let j = b.length - 1; j >= 0; j--) {
      const key = JSON.stringify(b[j]!.toJSON()), list = positions.get(key);
      if (list) list.push(j); else positions.set(key, [j]);
    }
    // Anchor unique blocks first: an extra refrain must not mark every unchanged verse as an edit.
    const keys = a.map(node => JSON.stringify(node.toJSON()));
    const seen = new Set<string>(), repeated = new Set<string>();
    for (const key of keys) { if (seen.has(key)) repeated.add(key); else seen.add(key); }
    const unique = preferUnique && (repeated.size > 0 || positions.size < b.length) && keys.some(key => !repeated.has(key) && positions.get(key)?.length === 1);
    type Anchor = { i: number; j: number; previous: Anchor | undefined };
    const tails: Anchor[] = [];
    for (let i = 0; i < a.length; i++) {
      const key = keys[i]!, matches = positions.get(key);
      if (unique && (repeated.has(key) || matches?.length !== 1)) continue;
      const j = matches?.pop();
      if (j === undefined) continue;
      let lo = 0, hi = tails.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (tails[mid]!.j < j) lo = mid + 1; else hi = mid;
      }
      tails[lo] = { i, j, previous: tails[lo - 1] };
    }
    const pairs: [number, number][] = [];
    for (let end = tails.at(-1); end; end = end.previous) pairs.push([end.i, end.j]);
    pairs.reverse().push([a.length, b.length]);
    if (!unique) { yield* pairs; return; }
    const anchored: [number, number][] = [];
    let startA = 0, startB = 0;
    for (const [i, j] of pairs) {
      if (startA < i && startB < j) {
        for (const [x, y] of equalSiblings(a.slice(startA, i), b.slice(startB, j), false)) {
          if (startA + x < i) anchored.push([startA + x, startB + y]);
        }
      }
      anchored.push([i, j]);
      startA = i + 1; startB = j + 1;
    }
    // Moving a unique block across a long repetition favors the occurrence alignment instead.
    const byOccurrence = Array.from(equalSiblings(a, b, false));
    yield* anchored.length >= byOccurrence.length ? anchored : byOccurrence;
    return;
  }
  const lengths = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    const row = lengths[i]!, next = lengths[i + 1]!;
    for (let j = b.length - 1; j >= 0; j--) row[j] = a[i]!.eq(b[j]!) ? 1 + next[j + 1]! : Math.max(next[j]!, row[j + 1]!);
  }
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i]!.eq(b[j]!)) { yield [i, j]; i++; j++; }
    else if (lengths[i + 1]![j]! >= lengths[i]![j + 1]!) i++;
    else j++;
  }
  yield [a.length, b.length];
}

function emptyParagraphAt(doc: Node, { from, to }: TextRange) {
  const node = doc.nodeAt(from);
  return node?.type.name === "paragraph" && !node.content.size && to - from === node.nodeSize;
}

// Only newly exposed seams join. Existing boundaries, including those inside the proposal, survive.
export function listJoins(doc: Node, range: TextRange, replacement: Fragment) {
  // Writing on a blank line must not join, renumber or change either neighbouring list.
  if (emptyParagraphAt(doc, range)) return { left: null, right: null };
  const start = doc.resolve(range.from), end = doc.resolve(range.to), left = start.nodeBefore, right = end.nodeAfter;
  const joins = (a: Node | null, b: Node | null) => a && b?.type === a.type && a.type.isInGroup("list") && a.attrs.type === b.attrs.type;
  return {
    left: (replacement.size ? left?.type !== start.nodeAfter?.type && joins(left, replacement.firstChild) : joins(left, right)) ? left : null,
    right: (replacement.size ? right?.type !== end.nodeBefore?.type && joins(right, replacement.lastChild) : joins(left, right)) ? right : null,
  };
}

export function diffDecorations(doc: Node, range: TextRange, replacement: Fragment): DecorationSet {
  if (emptyParagraphAt(doc, range)) return DecorationSet.create(doc,
    replacement.content.map((node, index) => insertion(range.from, Fragment.from(node), true, index + 1)));
  const { left, right } = listJoins(doc, range, replacement), first = replacement.firstChild;
  if (left?.type.name === "orderedList" && first) {
    replacement = replacement.replaceChild(0, first.type.create({ ...left.attrs, start: left.attrs.start + left.childCount }, first.content));
  }
  const proposed = new Transform(doc).replaceWith(range.from, range.to, replacement);
  const changes = ChangeSet.create(doc, undefined, tokens).addSteps(proposed.doc, proposed.mapping.maps, null);
  const decorations: Decoration[] = [];
  if (right?.type.name === "orderedList") {
    const preceding = replacement.lastChild ?? left!;
    // Set the first item's value; overwriting the list's own start would erase it on Reject.
    const at = range.to + 1;
    decorations.push(Decoration.node(at, at + right.firstChild!.nodeSize, { value: String(preceding.attrs.start + preceding.childCount) }));
  }
  // Draws inline changes as <del> decorations and <ins> widgets; Accept inserts the preview, never these. A pure
  // insertion or deletion bordered by equal text, formatting included, is the same edit in several places: it moves to
  // whole-word edges where it can, and an equal sentence ending stays with the first sentence. Neither move passes a
  // neighbouring change. The word slide also crosses only basic-plane letters, digits, whitespace and punctuation and
  // never a seam inside a grapheme; whatever moved, every drawn range is then widened to whole graphemes.
  function words(before: Node, after: Node, offset: number, edits: readonly Change[]) {
    const ranges: { fromA: number; toA: number; fromB: number; toB: number }[] = [];
    const shared = (a: number, b: number) => before.slice(a, a + 1).eq(after.slice(b, b + 1)) ? before.textBetween(a, a + 1) : "";
    const simplified = simplifyChanges(edits, after);
    for (const [i, c] of simplified.entries()) {
      let { fromA, toA, fromB, toB } = c;
      while (fromA < toA && fromB < toB && /\s/.test(shared(fromA, fromB))) { fromA++; fromB++; }
      while (fromA < toA && fromB < toB && /\s/.test(shared(toA - 1, toB - 1))) { toA--; toB--; }
      if (fromA === toA || fromB === toB) {
        const added = fromA === toA, longer = added ? after : before;
        // Walk the inline siblings from each edge, without rereading the block for each character.
        const edge = (at: number) => {
          const pos = longer.resolve(at), block = pos.parent;
          let index = pos.index(), start = -pos.textOffset;
          return (d: number) => {
            while (d < start && index > 0) start -= block.child(--index).nodeSize;
            let node = block.maybeChild(index);
            while (node && d >= start + node.nodeSize) { start += node.nodeSize; node = block.maybeChild(++index); }
            return { node, char: node?.text?.charAt(d - start) ?? "" };
          };
        };
        const head = edge(added ? fromB : fromA), tail = edge(added ? toB : toA);
        const equal = (d: number) => {
          const a = head(d), b = tail(d);
          return a.char && a.char === b.char && a.node!.sameMarkup(b.node!) ? a.char : "";
        };
        const plain = /^[\p{L}\p{Nd}\p{White_Space}\p{P}]?$/u, word = /[\p{L}\p{Nd}_]/u;
        // Stop at the first unsafe seam: even two BMP letters can form one grapheme (Hangul).
        const safe = (d: number) => [head, tail].every(read => {
          const a = read(d - 1).char, b = read(d).char;
          return plain.test(a) && plain.test(b) && (!a || !b || graphemes.segment(a + b).containing(1)?.index === 1);
        });
        const boundary = (read: typeof head, d: number) => {
          const a = read(d - 1).char, b = read(d).char;
          return !(word.test(a) && word.test(b) ||
            word.test(a) && /['’]/.test(b) && word.test(read(d + 1).char) ||
            word.test(b) && /['’]/.test(a) && word.test(read(d - 2).char));
        };
        const whole = (d: number) => boundary(head, d) && boundary(tail, d);
        const next = simplified[i + 1], prev = ranges.at(-1);
        const limit = Math.min((next?.fromA ?? before.content.size) - toA, (next?.fromB ?? after.content.size) - toB);
        let shift = 0;
        // An equal suffix (e.g. the "s." of maps/compass) belongs to the first sentence that ends with it.
        for (let d = 0; d < limit; d++) {
          const char = equal(d);
          if (!char || /\s/.test(char)) break;
          if (/\p{Sentence_Terminal}/u.test(char)) {
            shift = d + 1;
            while (shift < limit && /[\p{Sentence_Terminal}\p{Pe}\p{Pf}"']/u.test(equal(shift))) shift++;
            break;
          }
        }
        if (!shift && !whole(0) && safe(0)) {
          for (let d = 1; d <= limit && equal(d - 1) && safe(d); d++) if (whole(d)) { shift = d; break; }
          const left = Math.min(fromA - (prev?.toA ?? 0), fromB - (prev?.toB ?? 0));
          for (let d = -1; !shift && -d <= left && equal(d) && safe(d); d--) if (whole(d)) { shift = d; break; }
        }
        fromA += shift; toA += shift; fromB += shift; toB += shift;
      }
      // Changeset compares UTF-16 units. Draw whole graphemes, including shared emoji/combining prefixes.
      const left = Math.max(insideGrapheme(before, fromA, false), insideGrapheme(after, fromB, false));
      const right = Math.max(insideGrapheme(before, toA, true), insideGrapheme(after, toB, true));
      const prev = ranges.at(-1);
      if (prev && prev.toA >= fromA - left && prev.toB >= fromB - left) {
        prev.toA = Math.max(prev.toA, toA + right); prev.toB = Math.max(prev.toB, toB + right);
      } else ranges.push({ fromA: fromA - left, toA: toA + right, fromB: fromB - left, toB: toB + right });
    }
    for (const { fromA, toA, fromB, toB } of ranges) {
      if (fromA < toA) decorations.push(Decoration.inline(offset + fromA, offset + toA, { nodeName: "del" }, { kind: "delete" }));
      if (fromB < toB) decorations.push(insertion(offset + toA, after.slice(fromB, toB).content, false, -2, fromA < toA));
    }
  }
  function blocks(a: Fragment, b: Fragment, pos: number) {
    let first = 0, lastA = a.childCount, lastB = b.childCount;
    while (first < lastA && first < lastB && a.child(first).eq(b.child(first))) pos += a.child(first++).nodeSize;
    while (lastA > first && lastB > first && a.child(lastA - 1).eq(b.child(lastB - 1))) { lastA--; lastB--; }
    const left = a.content.slice(first, lastA), right = b.content.slice(first, lastB);
    let i = 0, j = 0;
    for (const [endA, endB] of equalSiblings(left, right)) {
      while (i < endA || j < endB) {
        const old = i < endA ? left[i++] : null, next = j < endB ? right[j++] : null;
        if (old && next && old.sameMarkup(next)) {
          if (old.inlineContent) {
            const tr = new Transform(old).replaceWith(0, old.content.size, next.content);
            words(old, next, pos + 1, ChangeSet.create(old, undefined, tokens).addSteps(next, tr.mapping.maps, null).changes);
          } else blocks(old.content, next.content, pos + 1);
        } else {
          if (old) decorations.push(Decoration.node(pos, pos + old.nodeSize, { nodeName: "del", class: styles.block! }, { kind: "delete-block" }));
          // Like the target's own start, a block proposed there stays with the passage when text lands just above it.
          const at = pos + (old?.nodeSize ?? 0);
          if (next) decorations.push(insertion(at, Fragment.from(next), true, at === range.from ? 2 : -2));
        }
        pos += old?.nodeSize ?? 0;
      }
      if (i < left.length) { pos += left[i++]!.nodeSize; j++; }
    }
  }
  const inline = (doc: Node, from: number, to: number) => doc.resolve(from).parent.inlineContent && doc.resolve(from).sameParent(doc.resolve(to));
  if (changes.changes.every(c => inline(doc, c.fromA, c.toA) && inline(proposed.doc, c.fromB, c.toB))) words(doc, proposed.doc, 0, changes.changes);
  else blocks(doc.slice(range.from, range.to).content, replacement, range.from);
  return DecorationSet.create(doc, decorations);
}

// Opposite associations keep insertions just outside the target from stealing its identity.
export function mapTarget(range: TextRange, mapping: Mapping, doc: Node, wasEmpty = false): TextRange | null {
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
  // A blank paragraph has no text to follow into a joined neighbour.
  if (wasEmpty && (start.depth || end.depth)) return null;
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
      const mapping = transactionMapping(tr);
      const range = mapTarget(last.range, mapping, tr.doc, emptyParagraphAt(tr.before, last.range));
      return range ? { ...last, range, diff: last.diff.map(mapping, tr.doc) } : emptyOverlay;
    },
  },
  props: {
    handleDOMEvents: { mousedown(view, event) {
      const overlay = overlayKey.getState(view.state);
      if (event.button !== 0 || !overlay?.range || !overlay.bar?.contains(view.dom.ownerDocument.activeElement)) return;
      // Restore the native caret before ProseMirror handles the click or drag back from the bar.
      if (emptyParagraphAt(view.state.doc, overlay.range) && event.target instanceof Element && view.nodeDOM(overlay.range.from)?.contains(event.target)) view.focus();
    } },
    decorations(state) {
      const overlay = overlayKey.getState(state);
      if (!overlay?.range || !overlay.bar) return null;
      const { range, diff, bar, mark, dim } = overlay;
      return diff.add(state.doc, controlDecorations(state.doc, range, bar, mark, dim));
    },
  },
});

function controlDecorations(doc: Node, range: TextRange, bar: HTMLElement, mark = false, dim = false) {
  const controls = [Decoration.widget(range.to, bar, { key: "suggestion-bar", side: -1, stopEvent: () => true, ignoreSelection: true })];
  if (mark) {
    controls.push(Decoration.inline(range.from, range.to, { nodeName: "mark" }));
    // Rules and empty blocks have no inline content to mark.
    doc.nodesBetween(range.from, range.to, (node, pos) => {
      if (node.isBlock && !node.content.size) controls.push(Decoration.node(pos, pos + node.nodeSize, { nodeName: "mark", class: styles.block! }));
      return !node.isTextblock;
    });
  }
  if (dim) doc.nodesBetween(range.from, range.to, (node, pos) => {
    controls.push(Decoration.node(pos, pos + node.nodeSize, { class: "stale" }));
    return false;
  });
  return controls;
}
