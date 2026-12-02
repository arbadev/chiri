type Modifiers = Pick<KeyboardEvent, "altKey" | "ctrlKey" | "metaKey" | "shiftKey">;

// Match the printed chord, not a longer shortcut belonging to the browser or input method.
export const commandKey = (e: Modifiers) => !e.altKey && !e.shiftKey && e.ctrlKey !== e.metaKey;
export const plainKey = (e: Modifiers) => !e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey;
