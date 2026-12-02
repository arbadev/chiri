// The looks a writer can choose. "system" follows the device; each other name pins one palette of tokens.css.
export const themes = ["system", "paper", "slate", "newsprint", "lamplight"] as const;
export type Theme = (typeof themes)[number];

// A viewer preference of this browser: its own key, never the document's.
export const themeKey = "chiri:theme";

// Runs in <head> before the first paint. An empty, unknown or blocked store leaves the system look.
export const themeScript = `try{var t=localStorage.getItem(${JSON.stringify(themeKey)});if(${JSON.stringify(themes.filter(theme => theme !== "system"))}.includes(t))document.documentElement.dataset.theme=t}catch{}`;
