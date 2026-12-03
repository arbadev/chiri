import { Effect, Result } from "effect";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { DocumentSummary } from "../../../../application/ports/document-repository";
import { copy } from "../copy";
import { commandKey, plainKey } from "../keys";
import styles from "./documents.module.css";
import { type Current, type Found, arriving, isBlank, listing, savedWhen } from "./listing";

// The shell's ways to this page's documents. open and create leave the document on screen first, which may ask the writer.
export type Documents = {
  readonly list: () => Effect.Effect<ReadonlyArray<DocumentSummary>, { readonly _tag: string }>;
  readonly open: (id: string) => void;
  readonly create: (markdown?: string) => void;
  readonly cameFrom: () => string | null;
};

// keyed: opened from a key or a mouse, so the field takes focus and a row is marked; a tap leaves both alone, so a phone
// keeps its keyboard down.
type Slip = { readonly keyed: boolean; readonly current: Current; readonly cameFrom: string | null };

// An untitled document is told apart by its own first words, in full ink; the colon is for a screen reader.
const label = ({ title, opening }: NonNullable<Current>): ReactNode => title ?? <>
  <span className={styles.untitled}>{copy["document.untitled"]}</span>
  {opening && <><span className={styles.srOnly}>: </span><span className={styles.opening}>{opening}</span></>}
</>;

/**
 * The document's name in the masthead, and the slip it opens: one field that finds a document or names a new one, the
 * document on screen named but not offered, the others (the one the writer came from first, then newest first), then
 * New document. Ctrl/⌘ O opens and closes it; Esc closes it, after the question about leaving and before a suggestion.
 */
export function DocumentsMenu({ name, untitled, documents, describe, titled, drops, asking, focusWriting, className, shared }: {
  name: string; untitled: boolean; documents: Documents; shared: boolean;
  // The document on screen as it stands, and the Markdown of a new document with a given name.
  describe: () => Current; titled: (name: string) => string;
  // Leaving would close a suggestion; the question about leaving is up, and answers keys first.
  drops: boolean; asking: boolean;
  focusWriting: () => void; className?: string | undefined;
}) {
  const id = useId();
  const [slip, setSlip] = useState<Slip | null>(null);
  const [found, setFound] = useState<Found>("waiting");
  const [query, setQuery] = useState("");
  // typed: a key was used since a tap opened the slip; moved: the row an arrow key marked, until the list or query changes.
  const [typed, setTyped] = useState(false);
  const [moved, setMoved] = useState<number | null>(null);
  const wrapper = useRef<HTMLDivElement>(null), dialog = useRef<HTMLDivElement>(null), field = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null), back = useRef<(() => void) | null>(null), request = useRef(0);
  // How the control was last pressed, and what had focus before the press took it.
  const tapped = useRef(false), before = useRef<Element | null>(null);

  // A slip opened while the page was still opening learns of the document once it has (describe is null until then);
  // till then the list stays on its way, since none of its rows can be told from the document on screen.
  const current = slip && slip.current === null ? describe() : slip?.current ?? null;
  const list = !name && typeof found !== "string" ? "loading" : found;
  const { others, named, here, line, mark: first } = listing(list, current, slip?.cameFrom ?? null, query, shared);
  const keyed = !!slip && (slip.keyed || typed);
  const mark = !keyed ? null : moved ?? first;
  const optionId = (index: number | null) => index === null ? undefined : `${id}-${others[index]?.id ?? "new"}`;

  function show(byKey: boolean, from = document.activeElement) {
    if (asking) return; // The question about leaving is answered first.
    const scroll = window.scrollY, serial = ++request.current;
    back.current = () => {
      // The writing puts back its own caret and selection; the page stays where it was.
      if (from instanceof HTMLElement && from.isContentEditable) { focusWriting(); window.scrollTo(window.scrollX, scroll); }
      else if (from instanceof HTMLElement && from.isConnected && from !== document.body) from.focus({ preventScroll: true });
      else button.current?.focus({ preventScroll: true });
    };
    setSlip({ keyed: byKey, current: describe(), cameFrom: documents.cameFrom() });
    setQuery("");
    setTyped(false);
    setMoved(null);
    setFound("waiting");
    const slow = setTimeout(() => { if (request.current === serial) setFound(now => now === "waiting" ? "loading" : now); }, 150);
    void Effect.runPromise(Effect.result(documents.list())).then(result => {
      clearTimeout(slow);
      if (request.current !== serial) return;
      setFound(Result.isSuccess(result) ? result.success : "unreadable");
      setMoved(null);
    });
  }
  function close(restore: boolean) {
    const previous = back.current;
    back.current = null;
    request.current++; // A list still on its way is dropped.
    setSlip(null);
    if (restore) previous?.();
  }
  function choose(index: number) {
    const chosen = others[index];
    close(false);
    if (chosen) documents.open(chosen.id);
    else if (named) documents.create(titled(named));
    else if (current && isBlank(current)) focusWriting(); // This is the one blank sheet already.
    else documents.create();
  }

  // Window listeners in the capture phase run before the suggestion's keys on the document, so Esc closes the slip and
  // nothing else; the question about leaving registers later and answers first, so the slip steps aside while it is up.
  const latest = useRef({ show, close, open: false, asking });
  useLayoutEffect(() => {
    latest.current = { show, close, open: slip !== null, asking };
  });
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const { show, close, open, asking } = latest.current, mod = commandKey(event);
      const inside = (target: EventTarget | null) => target instanceof Node && !!dialog.current?.contains(target);
      if (event.isComposing || event.keyCode === 229) return;
      if (mod && event.key.toLowerCase() === "o") {
        event.preventDefault(); // Never the browser's Open File, nor a Mac's line opened in the text.
        if (event.repeat) return;
        if (open) close(true);
        else show(true);
      } else if (open && !asking && ((plainKey(event) && event.key === "Escape") || (mod && event.key === "Enter" && inside(event.target)))) {
        // Ctrl/⌘ Enter typed in the slip is the slip's, and accepts nothing out of sight.
        event.preventDefault();
        // Let the page remember that this Enter was claimed, even if Esc returns focus before keyup.
        if (event.key === "Escape") { event.stopPropagation(); if (!event.repeat) close(true); }
      }
    };
    // A press elsewhere, focus moving elsewhere or a move through history closes the slip where things stand.
    const away = (event: Event) => {
      const { open, close } = latest.current;
      if (open && !(event.target instanceof Node && wrapper.current?.contains(event.target))) close(false);
    };
    const moving = () => { if (latest.current.open) latest.current.close(false); };
    window.addEventListener("keydown", keydown, true);
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("focusin", away);
    window.addEventListener("popstate", moving);
    return () => {
      window.removeEventListener("keydown", keydown, true);
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("focusin", away);
      window.removeEventListener("popstate", moving);
    };
  }, []);

  useLayoutEffect(() => {
    if (slip) (slip.keyed ? field : dialog).current?.focus({ preventScroll: true });
  }, [slip]);
  useLayoutEffect(() => {
    if (moved !== null) document.getElementById(optionId(moved)!)?.scrollIntoView({ block: "nearest" });
  });

  const described = [here && `${id}-here`, drops && `${id}-drops`, line && `${id}-line`].filter(Boolean).join(" ") || undefined;
  return <div ref={wrapper} className={`${styles.doc} ${className ?? ""}`}>
    {/* Until the document is named the masthead shows nothing here, as it did before the control. */}
    <button ref={button} type="button" className={styles.control} data-untitled={untitled || undefined} hidden={!name}
      aria-label={copy["documents.control"].replace("{title}", () => name)} aria-haspopup="dialog" aria-expanded={!!slip}
      aria-controls={slip ? id : undefined} aria-keyshortcuts="Control+O Meta+O"
      onPointerDown={event => { tapped.current = event.pointerType === "touch"; before.current = document.activeElement; }}
      onClick={event => slip ? close(true) : event.detail === 0 ? show(true) : show(!tapped.current, before.current)}>
      <span className={styles.name}>{name}</span>
    </button>
    {slip && <>
      <div className={styles.scrim} onClick={() => close(true)} />
      {/* Not aria-modal even as a phone's dock: a screen reader keeps the expanded title, which closes it. */}
      <div ref={dialog} id={id} role="dialog" aria-label={copy["documents.label"]} tabIndex={-1} className={styles.slip}
        onKeyDown={event => {
          // Opened by a tap, the slip itself holds focus; the first key from a keyboard goes on to the field.
          if (event.target !== event.currentTarget || event.metaKey || event.ctrlKey || event.altKey) return;
          if (event.key.startsWith("Arrow") || event.key === "Enter" || event.key === "Tab") event.preventDefault();
          else if (event.key.length !== 1) return;
          setTyped(true);
          field.current?.focus({ preventScroll: true });
        }}>
        <div className={styles.head}>
          <label htmlFor={`${id}-field`}>{copy["documents.find"]}</label>
          <kbd aria-hidden="true">{copy["key.documents"]}</kbd>
        </div>
        <input ref={field} id={`${id}-field`} type="text" role="combobox" aria-expanded="true" aria-controls={`${id}-list`}
          aria-autocomplete="list" aria-activedescendant={optionId(mark)} aria-describedby={described}
          autoComplete="off" spellCheck={false} enterKeyHint="go" maxLength={120} value={query}
          onChange={event => { setQuery(event.target.value); setTyped(true); setMoved(null); }}
          onKeyDown={event => {
            // An input method's own Enter is not the slip's: Safari ends the composition first and sends key code 229.
            if (event.nativeEvent.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey || (event.shiftKey && event.key !== "Tab")) return;
            const count = others.length + 1, down = event.key === "ArrowDown", step = down || event.key === "ArrowUp";
            // Before the list arrives a key could only reach New document: it waits for the rows instead.
            if ((step || event.key === "Enter") && arriving(list)) event.preventDefault();
            else if (step) {
              event.preventDefault();
              setTyped(true);
              setMoved(mark === null ? (down ? 0 : count - 1) : (mark + (down ? 1 : count - 1)) % count);
            } else if (event.key === "Enter") {
              event.preventDefault();
              if (mark !== null && !event.repeat) choose(mark);
            } else if (event.key === "Tab") {
              // On a phone the slip keeps focus until it closes; elsewhere Tab closes it and moves on.
              if (matchMedia("(max-width: 40rem)").matches) event.preventDefault();
              else close(false);
            }
          }} />
        {here && current && <p id={`${id}-here`} className={styles.here}>
          <span className={styles.srOnly}>{copy["documents.current"]}: </span>
          <span className={styles.title}>{label(current)}</span>
          <span className={styles.when} aria-hidden="true">{copy["documents.current"]}</span>
        </p>}
        {drops && <p id={`${id}-drops`} className={styles.note} role="status">{copy["leave.drops"]}</p>}
        {/* Mounted with the slip, so a screen reader hears the words that come into it later. */}
        <p id={`${id}-line`} className={line && list !== "loading" ? styles.line : styles.srOnly} role="status">{line}</p>
        <div id={`${id}-list`} role="listbox" aria-label={copy["documents.others"]} className={styles.list}
          onMouseDown={event => event.preventDefault()}>
          <div className={styles.rows} aria-busy={list === "loading" || undefined}>
            {list === "loading" ? [0, 1, 2].map(row => <div key={row} className={styles.skeleton} aria-hidden="true"><span /><span /></div>)
              : others.map((other, index) => <div key={other.id} id={optionId(index)} role="option" aria-selected={mark === index}
                className={styles.option} onClick={() => choose(index)}>
                <span className={styles.title}>{label(other)}</span>
                <span className={styles.when}>{"unsaved" in other && other.unsaved ? copy["documents.notSaved"] : savedWhen(other.savedAt)}</span>
              </div>)}
          </div>
          <div id={optionId(others.length)} role="option" aria-selected={mark === others.length}
            className={`${styles.option} ${styles.new}`} onClick={() => choose(others.length)}>
            <span>{named ? copy["documents.newNamed"].replace("{title}", () => named) : copy["documents.new"]}</span>
            {named && !others.length && <kbd aria-hidden="true">{copy["key.newNamed"]}</kbd>}
          </div>
        </div>
      </div>
    </>}
  </div>;
}
