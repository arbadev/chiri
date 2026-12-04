import type { Awareness } from "y-protocols/awareness";
import { copy } from "../copy";

// Wire colours identify an app-given ink. Only the matching theme token is ever painted.
export const inks = { blue: "#28669d", green: "#386b49", plum: "#785085", ochre: "#885f26", teal: "#267572", rose: "#985868" } as const;
export type Tone = keyof typeof inks;
export const tones = Object.keys(inks) as Tone[];
export const toneOf = (color: unknown) => tones.find(tone => inks[tone] === color) ?? "blue";
// An ink's name lets this browser remember its colour. Nobody else is shown it: a writer with no name is a guest.
export const inkName = (tone: Tone) => copy[`collab.writer.${tone}`];
// What is shown of a writer who has set no name.
export const guest = copy["collab.guest"];
export const nameKey = "chiri:writer-name";
// The name as it is kept, and how far into `value` it reads: to the end, or to its sixteenth character.
function readName(value: string) {
  let name = "", length = 0, end = 0;
  for (const char of value) {
    end += char.length;
    if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(char) || (!length && !char.trim())) continue;
    name += char;
    if (++length === 16) break;
  }
  return { name: name.trimEnd(), end };
}
export const cleanName = (value: unknown) => typeof value === "string" ? readName(value).name : "";
// What the name field may hold: no more than is kept, so a long name is cut as it is typed or pasted, not on save.
export const fieldName = (value: string) => value.slice(0, readName(value).end);
export type Writer = { id: number; name: string; tone: Tone; label: string; named: boolean };
// Everyone in the room, this writer too, by the label each browser prints and the caret flags carry: a name, or the guest
// placeholder, numbered when it is not alone. Writers who chose a name come first.
export function roster(awareness: Awareness): Writer[] {
  const list: Writer[] = [];
  for (const [id, { user }] of awareness.getStates()) {
    if (!user) continue;
    const given = cleanName(user.name), name = given || guest;
    list.push({ id, name, tone: toneOf(user.color), label: name, named: given !== "" });
  }
  list.sort((a, b) => a.name === b.name ? a.id - b.id : a.name < b.name ? -1 : 1);
  const reserved = new Set(list.map(p => p.name));
  for (let i = 0; i < list.length;) {
    let end = i + 1, suffix = 0;
    while (end < list.length && list[end]!.name === list[i]!.name) end++;
    if (end - i > 1) for (let j = i; j < end; j++) {
      const peer = list[j]!;
      do { peer.label = `${peer.name} (${++suffix})`; } while (reserved.has(peer.label));
    }
    i = end;
  }
  return list.sort((a, b) => Number(b.named) - Number(a.named));
}

/** Carets drawn at one spot read as one flag: for each point, in page order, the index of the first point at its spot. */
export function spots(points: readonly { x: number; y: number }[]) {
  const leads: number[] = [];
  for (const [i, point] of points.entries()) {
    const first = points.findIndex(other => Math.abs(other.x - point.x) < 1 && Math.abs(other.y - point.y) < 1);
    leads.push(first === i ? i : leads[first]!);
  }
  return leads;
}

/**
 * How many of the writers, each `widths[i]` wide with `gap` between, fit in `room`, leaving space for one `more` control
 * (the "+N") whenever some are left out.
 */
export function fits(widths: readonly number[], room: number, gap: number, more: number) {
  const needs = (shown: number) => widths.slice(0, shown).reduce((sum, width) => sum + width, 0) + gap * Math.max(0, shown - 1) + (shown < widths.length ? gap + more : 0);
  for (let shown = widths.length; shown > 0; shown--) if (needs(shown) <= room) return shown;
  return 0;
}
