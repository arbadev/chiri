import type { TextRange } from "./model";

/** Where a command applies: a passage with text, or an empty line the co-author writes on. */
export type CommandPlace = "text" | "line";

// The commands a writer can give by name. The words each one sends to the model live beside the prompt; its label and
// hint live with the editor's copy.
export const commands = {
  improve: { aliases: [], place: "text" },
  shorten: { aliases: ["shorter"], place: "text" },
  fix: { aliases: ["proofread"], place: "text" },
  expand: { aliases: [], place: "text" },
  formal: { aliases: [], place: "text" },
  friendly: { aliases: [], place: "text" },
  confident: { aliases: [], place: "text" },
  plain: { aliases: [], place: "text" },
  bullets: { aliases: ["list"], place: "text" },
  translate: { aliases: [], place: "text" },
  continue: { aliases: [], place: "line" },
  summary: { aliases: ["tldr"], place: "line" },
  outline: { aliases: [], place: "line" },
} as const satisfies Record<string, { readonly aliases: readonly string[]; readonly place: CommandPlace }>;

export type CommandId = keyof typeof commands;
export const commandIds = Object.keys(commands) as CommandId[];

/** The names a command answers to, its own first. */
export const commandNames = (id: CommandId): readonly string[] => [id, ...commands[id].aliases];

/** A turn's place: the first turn on an empty line writes there; every later turn refines a draft, which is text. */
export const commandPlace = (target: TextRange, turn: number): CommandPlace => target.emptyLine && turn === 0 ? "line" : "text";

/** The command a name stands for in this place, if any. */
export const commandNamed = (name: string, place: CommandPlace) =>
  commandIds.find(id => commands[id].place === place && commandNames(id).includes(name.toLowerCase()));

/**
 * The commands that lead an instruction, each once, and the writer's own words after them. Only leading `/name` words
 * that name a command for this place count; the first word that does not ends the commands and stays in the words.
 */
export function readCommands(instruction: string, place: CommandPlace) {
  const found: CommandId[] = [];
  let rest = instruction.trimStart();
  for (let word = /^\/([a-z]+)(?:\s+|$)/i.exec(rest); word; word = /^\/([a-z]+)(?:\s+|$)/i.exec(rest)) {
    const id = commandNamed(word[1]!, place);
    if (!id) break;
    if (!found.includes(id)) found.push(id);
    rest = rest.slice(word[0].length);
  }
  return { commands: found, rest };
}
