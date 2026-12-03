import type { Awareness } from "y-protocols/awareness";
import { copy } from "../copy";

// Wire colours identify an app-given ink. Only the matching theme token is ever painted.
export const inks = { blue: "#28669d", green: "#386b49", plum: "#785085", ochre: "#885f26", teal: "#267572", rose: "#985868" } as const;
export type Tone = keyof typeof inks;
export const tones = Object.keys(inks) as Tone[];
export const toneOf = (color: unknown) => tones.find(tone => inks[tone] === color) ?? "blue";
export const automatic = (tone: Tone) => copy[`collab.writer.${tone}`];
export const nameKey = "chiri:writer-name";
export function cleanName(value: unknown) {
  if (typeof value !== "string") return "";
  let name = "", length = 0;
  for (const char of value) {
    if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(char) || (!length && !char.trim())) continue;
    name += char;
    if (++length === 16) break;
  }
  return name.trimEnd();
}
type Writer = { id: number; name: string; tone: Tone; label: string };
export function roster(awareness: Awareness): Writer[] {
  const list: Writer[] = [];
  for (const [id, { user }] of awareness.getStates()) {
    if (!user) continue;
    const tone = toneOf(user.color), name = cleanName(user.name) || automatic(tone);
    list.push({ id, name, tone, label: name });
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
  return list;
}
