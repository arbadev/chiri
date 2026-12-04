import { commandIds, commandNames, commands, readCommands, type CommandId, type CommandPlace } from "../../../../domain/commands";
import { MAX_INSTRUCTION_LENGTH } from "../../../../domain/limits";

// What demo mode can run. Every other command is marked as needing an API key there; a test keeps this in step with the
// demo co-author.
export const demoCommands: ReadonlySet<CommandId> = new Set<CommandId>(["improve", "shorten", "formal"]);
// A draft written on an empty line is the demo's own placeholder: of the commands, it can only shorten it.
export const needsKey = (demo: boolean, id: CommandId, line = false) => demo && !(line ? id === "shorten" : demoCommands.has(id));

/** The name being typed: the field's last word, while it is a slash and letters and only commands come before it. */
export function typedName(value: string, place: CommandPlace) {
  // Nothing over the limit can be sent, and a long field would make the search below slow on every key.
  if (value.length > MAX_INSTRUCTION_LENGTH) return null;
  const at = value.search(/\S*$/), word = value.slice(at);
  if (!/^\/[a-z]*$/i.test(word) || readCommands(value.slice(0, at), place).rest) return null;
  return { head: value.slice(0, at), word: word.slice(1) };
}

/** The commands for this place that a typed name, or the start of one, could mean, in the list's order. */
export const matching = (word: string, place: CommandPlace): CommandId[] =>
  commandIds.filter(id => commands[id].place === place && commandNames(id).some(name => name.startsWith(word.toLowerCase())));
