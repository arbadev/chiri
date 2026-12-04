import { type KeyboardEvent, useId, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { commandNames, type CommandId, type CommandPlace } from "../../../../domain/commands";
import { commandCopy, copy } from "../copy";
import { matching, needsKey, typedName } from "./command-names";
import styles from "./suggestion.module.css";

/** A command as a row of the list or the Tone menu: its label and name, then what it does and, in demo mode, why it can't. */
export const commandRow = (command: CommandId, demo: boolean, line = false) => <>
  <span className={styles.label}>{commandCopy[command].label}</span>
  <kbd>/{command}</kbd>
  <span className={styles.hint}>
    {commandCopy[command].hint}{needsKey(demo, command, line) && <span className={styles.needsKey}>{copy["commands.needsKey"]}</span>}
  </span>
</>;

const groups = ["edit", "tone", "shape", "write"] as const;

/**
 * The command list of an Ask AI field, as a combobox: the field keeps focus, a leading slash lists the commands for this
 * place, typing narrows them, the arrows move, Enter runs the marked one and Tab completes its name for the writer's own
 * words. A name nothing answers to says so; Enter then sends the words as they are.
 */
export function useCommands({ value, setValue, place, demo, run, quiet, line }: {
  value: string; setValue: (value: string) => void; place: CommandPlace; demo: boolean; run: (instruction: string) => void;
  // The suggestion being refined was written on an empty line.
  line: boolean;
  // A field that opens holding a command (the failed request's words) waits for the writer to type before listing.
  quiet: boolean;
}) {
  const id = useId();
  // The marked row and Esc both belong to the words they were chosen for; typing starts again from the first row.
  const [marked, setMarked] = useState<{ value: string; index: number } | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(quiet ? value : null);
  // The list belongs to its field: it shows only while the field has focus.
  const [focused, setFocused] = useState(false);
  const typing = typedName(value, place);
  const word = typing?.word.toLowerCase() ?? "";
  const matches = typing ? matching(word, place) : [];
  const open = !!typing && focused && dismissed !== value, listed = open && matches.length > 0;
  const index = marked?.value === value ? marked.index : 0, active = listed ? matches[index] : undefined;
  const option = (command: CommandId) => `${id}-${command}`;
  // A whole name stays as typed, so the writer sees their own words again; part of one becomes the command's name.
  const complete = (command: CommandId) => `${typing!.head}/${commandNames(command).includes(word) ? typing!.word : command}`;
  useLayoutEffect(() => { if (active) document.getElementById(option(active))?.scrollIntoView({ block: "nearest" }); });

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!open || event.nativeEvent.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (event.key === "Escape") setDismissed(value);
    else if (!active) return;
    else if (step) setMarked({ value, index: (index + step + matches.length) % matches.length });
    else if (event.key === "Enter") { if (!event.repeat) run(complete(active)); }
    else if (event.key === "Tab") setValue(`${complete(active)} `);
    else return;
    event.preventDefault();
  }

  const field = {
    role: "combobox", "aria-autocomplete": "list", "aria-expanded": listed, "aria-controls": listed ? `${id}-list` : undefined,
    "aria-activedescendant": active && option(active), className: styles.commandField, onKeyDown,
    onFocus: () => setFocused(true), onBlur: () => setFocused(false),
    // While the list is up, Esc in a Refine or Rephrase field closes the list, not the suggestion.
    "data-commands": open ? "" : undefined,
  } as const;
  // Heard when the list opens or narrows, and when nothing answers to the name.
  const status = !open ? "" : listed ? copy[matches.length === 1 ? "commands.countOne" : "commands.count"].replace("{count}", String(matches.length))
    : copy["commands.none"].replace("{name}", () => `/${typing!.word}`);
  const list = open && createPortal(<div className={styles.commands} onMouseDown={event => event.preventDefault()}>
    {listed ? <div id={`${id}-list`} role="listbox" aria-label={copy["commands.label"]}>
      {groups.map(group => {
        const rows = matches.filter(command => commandCopy[command].group === group);
        return rows.length > 0 && <div key={group} role="group" aria-labelledby={`${id}-${group}`}>
          <div id={`${id}-${group}`} role="presentation" className={styles.group}>{copy[`commands.${group}`]}</div>
          {rows.map(command => <div key={command} id={option(command)} role="option" aria-selected={command === active}
            className={styles.option} onClick={() => run(complete(command))}>{commandRow(command, demo, line)}</div>)}
        </div>;
      })}
    </div> : <p className={styles.none}>{status}</p>}
  </div>, document.body);
  return { field, list, status };
}
