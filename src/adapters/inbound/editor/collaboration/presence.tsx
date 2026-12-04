import type { Editor } from "@tiptap/core";
import { yCursorPluginKey } from "@tiptap/y-tiptap";
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { copy } from "../copy";
import styles from "../editor-surface.module.css";
import { commandKey } from "../keys";
import { showFlag, type Binding } from "./binding";
import type { Connection } from "./room";
import { fieldName, fits, roster, spots, type Writer } from "./writers";

type Peer = Writer & { caret: boolean };
function fitName(field: HTMLInputElement) {
  const kept = fieldName(field.value), caret = field.selectionEnd;
  if (kept !== field.value) { field.value = kept; field.setSelectionRange(caret, caret); }
}
const editing = "main [contenteditable=true], main input, main textarea";
const list = new Intl.ListFormat("en", { type: "conjunction" });
const summary = (peers: readonly Peer[]) => peers.length ? copy["collab.connected"].replace("{writers}", () => list.format(peers.map(p => p.label))) : copy["collab.connected.alone"];
const named = (pattern: string, name: string) => pattern.replace("{writer}", () => name);

// yCursorPlugin keys each widget by the actual awareness client, not by the advertised name or colour.
// Its zero-width widgets, including ties at one position, are rendered in decoration order.
function marks(editor: Editor) {
  const widgets = yCursorPluginKey.getState(editor.state)?.find(undefined, undefined, spec => typeof spec.key === "string").sort((a, b) => a.from - b.from) ?? [];
  const elements = editor.view.dom.querySelectorAll<HTMLElement>(".writer-caret");
  return new Map(Array.from(elements, (el, i) => [Number(widgets[i]?.spec.key), el]));
}

export function usePresence(binding: Binding | null, editor: Editor | null, connection: Connection) {
  const [state, setState] = useState<{ of: Binding | null; self: Writer | null; peers: Peer[]; notice: string }>({ of: null, self: null, peers: [], notice: "" });
  useEffect(() => {
    if (!binding || !editor || editor.isDestroyed || connection !== "connected") return;
    const { awareness } = binding, dom = editor.view.dom;
    let pointer: { x: number; y: number } | undefined, pointed: HTMLElement | undefined;
    const updatePoint = () => {
      const pos = pointer;
      const next = pos && dom.contains(document.elementFromPoint(pos.x, pos.y)) ? [...dom.querySelectorAll<HTMLElement>(".writer-caret")].find(el => {
        const r = el.getBoundingClientRect();
        return pos.x >= r.left - 3 && pos.x <= r.right + 3 && pos.y >= r.top && pos.y <= r.bottom;
      }) : undefined;
      if (next !== pointed) { if (pointed) delete pointed.dataset.pointed; if (next) next.dataset.pointed = ""; pointed = next; }
    };
    const point = (event: PointerEvent) => {
      pointer = event.type === "pointerleave" || event.pointerType === "touch" ? undefined : { x: event.clientX, y: event.clientY };
      updatePoint();
    };
    let last: Peer[] = [], lastSelf = "", first = true, notice = "";
    let painted: ReturnType<typeof yCursorPluginKey.getState>;
    const read = () => {
      if (editor.isDestroyed) return;
      const carets = marks(editor);
      // An advertised relative position need not resolve in this document. Only offer a pen we can actually show.
      const everyone = roster(awareness), self = everyone.find(p => p.id === awareness.clientID) ?? null;
      const peers = everyone.filter(p => p.id !== awareness.clientID).map(p => ({ ...p, caret: carets.has(p.id) }));
      // By document position, not by box: a caret drawn in this update still gives its flag room until it is fitted below.
      const pens = [...dom.querySelectorAll<HTMLElement>(".writer-caret")], at = spots(pens.map(pen => editor.view.posAtDOM(pen, 0)));
      for (const [i, pen] of pens.entries()) {
        const lead = pens[at[i]!]!, more = at.filter(first => first === i).length - 1;
        pen.toggleAttribute("data-joins", lead !== pen);
        if (more > 0) pen.firstElementChild?.setAttribute("data-more", String(more)); else pen.firstElementChild?.removeAttribute("data-more");
        // A caret drawn where an earlier one is shows that one's flag, which counts the rest ("+1"), when it moves or is renamed.
        if (lead !== pen && pen.dataset.active !== undefined) showFlag(lead);
      }
      for (const peer of peers) {
        const el = carets.get(peer.id), flag = el?.firstElementChild;
        // A stationary keyed widget survives a rename. Change its print, never the editor selection or transaction.
        if (!el || !(flag instanceof HTMLElement)) continue;
        if (el.dataset.writer !== peer.label || el.dataset.tone !== peer.tone) {
          flag.dataset.writer = el.dataset.writer = peer.label; el.dataset.tone = peer.tone; showFlag(el);
        }
        const width = flag.getBoundingClientRect().width;
        // Keep the flag in inline layout, but give its name no advance in the manuscript.
        if (flag.style.marginInlineEnd !== `${-width}px`) flag.style.marginInlineEnd = `${-width}px`;
        const pen = el.getBoundingClientRect();
        // Turn inward at the edge; even a wide name can meet the pen partway along its bottom.
        const left = pen.left + width <= document.documentElement.clientWidth ? -1 : Math.max(-pen.left, pen.width - width) - 1;
        if (flag.style.left !== `${left}px`) flag.style.left = `${left}px`;
      }
      updatePoint(); // The pen can move beneath a stationary pointer.
      const mine = JSON.stringify(self);
      if (!first && JSON.stringify(last) === JSON.stringify(peers) && mine === lastSelf) return;
      const changes: string[] = [];
      for (const old of last) {
        const now = peers.find(p => p.id === old.id);
        if (!now) changes.push(named(copy["collab.left"], old.label));
        else if (now.name !== old.name) changes.push(copy["collab.renamed"].replace(/\{before\}|\{after\}/g, slot => slot === "{before}" ? old.label : now.label));
      }
      if (!first) for (const now of peers) if (!last.some(old => old.id === now.id)) changes.push(named(copy["collab.joined"], now.label));
      // Said again when someone came, left or was renamed, or a label changed (a number); not when only this writer's own entry did.
      if (changes.length || first || peers.some(p => !last.some(old => old.id === p.id && old.label === p.label))) notice = [...changes, summary(peers)].join(" ");
      first = false; last = peers; lastSelf = mine; setState({ of: binding, self, peers, notice });
    };
    const moved = () => {
      const next = yCursorPluginKey.getState(editor.state);
      if (next !== painted) { painted = next; read(); }
    };
    dom.addEventListener("pointermove", point); dom.addEventListener("pointerenter", point); dom.addEventListener("pointerleave", point);
    window.addEventListener("scroll", updatePoint, true); window.addEventListener("resize", read);
    awareness.on("change", read); editor.on("transaction", moved); read();
    return () => {
      dom.removeEventListener("pointermove", point); dom.removeEventListener("pointerenter", point); dom.removeEventListener("pointerleave", point);
      window.removeEventListener("scroll", updatePoint, true); window.removeEventListener("resize", read);
      if (pointed) delete pointed.dataset.pointed;
      awareness.off("change", read); editor.off("transaction", moved);
    };
  }, [binding, editor, connection]);
  return state.of === binding ? state : { self: null, peers: [], notice: "" };
}

function Invitation({ address, shared, returnFocus }: { address: string; shared: boolean; returnFocus: RefObject<HTMLButtonElement | null> }) {
  const id = useId(), [result, setResult] = useState(""), button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const link = button.current;
    return () => { if (link === document.activeElement) returnFocus.current?.focus({ preventScroll: true }); };
  }, [returnFocus]);
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(new URL(`/d/${address}`, window.location.origin).href);
      setResult(copy["collab.linkCopied"]);
    } catch { setResult(copy["collab.copyFailed"]); }
  };
  return <div className={styles.invite}>
    <button ref={button} type="button" aria-describedby={id} onClick={() => void copyLink()}>{copy["collab.copyLink"]}</button>
    <span><span id={id}>{copy[shared ? "collab.connected.inviteShared" : "collab.connected.invite"]}</span> <span aria-live="polite" aria-atomic="true">{result}</span></span>
  </div>;
}

// The writers in the room, always in view in the line under the Chiri mark: this writer's own entry first, then one mark each
// for the others, as many as have room, then "+N" for the rest. A mark is a pen in the writer's ink beside their name, or the
// guest placeholder, so colour is never the only signal. A mark that has no room still sits in the row, unseen, to be measured.
export function WritersMenu({ binding, editor, self, peers, invite, shared, cancelCaretReveal }: {
  binding: Binding; editor: Editor; self: Writer | null; peers: Peer[]; invite: string | null; shared: boolean; cancelCaretReveal: (() => void) | undefined;
}) {
  const nameId = useId(), listId = useId(), box = useRef<HTMLDivElement>(null);
  const naming = useRef<HTMLDivElement>(null), listing = useRef<HTMLDivElement>(null);
  const you = useRef<HTMLButtonElement>(null), more = useRef<HTMLButtonElement>(null), field = useRef<HTMLInputElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const [room, setRoom] = useState(Infinity); // How many of the others have room.
  const isOpen = () => !!(naming.current?.matches(":popover-open") || listing.current?.matches(":popover-open"));
  const remember = () => { origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; };
  // Focus goes back to where the writer came from: the manuscript, or the field they were in; failing that, to the opener.
  const back = (toWriting: boolean, opener: HTMLElement | null) => {
    const from = origin.current;
    if (from === editor.view.dom || (toWriting && !(from?.isConnected && from.matches(editing)))) editor.view.focus();
    else (from?.isConnected ? from : opener)?.focus({ preventScroll: true });
  };
  const go = (peer: Peer, slip?: HTMLDivElement | null) => {
    const mark = marks(editor).get(peer.id);
    if (!mark) return;
    slip?.hidePopover();
    back(true, null);
    // The flag that shows for this pen is the first at its position, as in `read`. Show it now: focus may go back to a
    // suggestion's field, and then no redraw follows to hand it on.
    const at = editor.view.posAtDOM(mark, 0);
    showFlag([...editor.view.dom.querySelectorAll<HTMLElement>(".writer-caret")].find(pen => editor.view.posAtDOM(pen, 0) === at) ?? mark);
    // The explicit Go takes precedence over revealing our own insertion point.
    queueMicrotask(() => {
      cancelCaretReveal?.();
      mark.scrollIntoView({ behavior: "instant", block: "center", inline: "nearest" });
    });
  };
  // Native popover focus runs synchronously: the first key belongs in the slip's field or on its first writer, even after a tap.
  const autofocus = (slip: HTMLElement, first: string) => {
    slip.querySelector("[autofocus]")?.removeAttribute("autofocus");
    slip.querySelector(first)?.setAttribute("autofocus", "");
  };
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (!isOpen()) {
        // Tab can pass several header controls on the way from a manuscript or suggestion field.
        if (event.key === "Tab" && event.target instanceof HTMLElement && event.target.matches(editing)) origin.current = event.target;
        return;
      }
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") { event.stopPropagation(); return; } // Native dismissal, not Reject suggestion.
      if (commandKey(event) && ["k", "enter"].includes(event.key.toLowerCase())) event.preventDefault();
    };
    // A click starts a new navigation path; an old Tab out of Ask must not reclaim the writer's next key.
    const pointer = () => { if (!isOpen()) origin.current = null; };
    const leave = () => { origin.current = null; for (const slip of [naming.current, listing.current]) if (slip?.matches(":popover-open")) slip.hidePopover(); };
    window.addEventListener("keydown", keys, true); window.addEventListener("pointerdown", pointer, true); window.addEventListener("blur", leave);
    return () => { window.removeEventListener("keydown", keys, true); window.removeEventListener("pointerdown", pointer, true); window.removeEventListener("blur", leave); };
  }, []);
  // Fit the others into the row beside this writer's own entry. Marks and "+N" are measured: a name that grows moves the count
  // before the next paint, a window that narrows within a frame of it.
  const layout = [self?.label, self?.named, ...peers.map(p => `${p.id}:${p.label}`)].join("|");
  useLayoutEffect(() => {
    const row = box.current;
    if (!row) return;
    const measure = () => {
      const width = (selector: string) => row.querySelector<HTMLElement>(selector)?.offsetWidth ?? 0;
      const gap = parseFloat(getComputedStyle(row.querySelector("ul")!).columnGap) || 0;
      setRoom(fits([...row.querySelectorAll<HTMLElement>("li[data-other]")].map(item => item.offsetWidth), row.clientWidth - width("li[data-own]") - gap, gap, width("li[data-more]")));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(row);
    return () => watch.disconnect();
  }, [layout]);
  const shown = Math.min(room, peers.length), left = peers.length - shown;
  const [lead = "", trail = ""] = copy["collab.you"].split("{writer}");
  const pen = (writer: Writer) => ({ "data-tone": writer.tone, "data-unnamed": writer.named ? undefined : "" });
  return <div className={styles.connection}>
    <div data-connection="connected" ref={box} className={styles.roster} data-crowd={peers.length ? "" : undefined}>
      <ul role="list" aria-label={copy["collab.writers"]} className={styles.people}>
        {self && <li data-own>
          <button ref={you} type="button" className={`writer-name ${styles.mark}`} {...pen(self)} popoverTarget={nameId} aria-haspopup="dialog"
            title={self.named ? copy["collab.changeName"] : undefined}
            onPointerDown={event => { if (naming.current?.matches(":popover-open")) event.preventDefault(); else remember(); }}>
            <span className={styles.lead}>{lead}</span><bdi>{self.label}</bdi>{trail && <span className={styles.lead}>{trail}</span>}
            {!self.named && <span className={styles.call}><span className={styles.full}>{copy["collab.addName"]}</span><span className={styles.short}>{copy["collab.addNameShort"]}</span></span>}
          </button>
          <div ref={naming} id={nameId} popover="auto" role="dialog" aria-label={copy["collab.name"]} className={`menu ${styles.writers}`}
            onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.hidePopover(); }}
            onBeforeToggle={event => {
              if (event.newState !== "open") return;
              field.current!.value = binding.preferredName;
              autofocus(event.currentTarget, "input");
            }}>
            <form onSubmit={event => { event.preventDefault(); binding.rename(field.current!.value); naming.current?.hidePopover(); back(false, you.current); }}>
              <label htmlFor={`${nameId}-field`}>{copy["collab.name"]}</label>
              <div><input id={`${nameId}-field`} ref={field} placeholder={copy["collab.guest"]} autoComplete="off" dir="auto" aria-describedby={`${nameId}-note`}
                onInput={event => { if (!event.nativeEvent.isComposing) fitName(event.currentTarget); }}
                onCompositionEnd={event => fitName(event.currentTarget)} /><button type="submit">{copy["collab.keepName"]}</button></div>
              <p id={`${nameId}-note`} className={styles.note}>{copy["collab.nameNote"]}</p>
            </form>
          </div>
        </li>}
        {peers.map((peer, i) => <li key={peer.id} data-other data-overflow={i < shown ? undefined : ""}>
          <button type="button" className={`writer-name ${styles.mark}`} {...pen(peer)} aria-disabled={peer.caret ? undefined : true}
            aria-label={named(copy[peer.caret ? "collab.go" : "collab.noCaret"], peer.label)} title={named(copy[peer.caret ? "collab.go" : "collab.noCaret"], peer.label)}
            onPointerDown={remember} onClick={() => go(peer)}><bdi>{peer.label}</bdi></button>
        </li>)}
        {peers.length > 0 && <li data-more data-overflow={left ? undefined : ""}>
          <button ref={more} type="button" className={`${styles.mark} ${styles.more}`} popoverTarget={listId} aria-haspopup="dialog"
            aria-label={copy["collab.more"].replace("{count}", String(left || peers.length))}
            onPointerDown={event => { if (listing.current?.matches(":popover-open")) event.preventDefault(); else remember(); }}>+{left || peers.length}</button>
          <div ref={listing} id={listId} popover="auto" role="dialog" aria-label={copy["collab.writers"]} className={`menu ${styles.writers}`}
            onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.hidePopover(); }}
            onBeforeToggle={event => { if (event.newState === "open") autofocus(event.currentTarget, "button:not(:disabled)"); }}>
            <p className={styles.writersTitle}>{copy["collab.writers"]}</p>
            {peers.map(peer => <button type="button" key={peer.id} disabled={!peer.caret} className="writer-name" data-tone={peer.tone}
              onClick={() => go(peer, listing.current)}>{named(copy[peer.caret ? "collab.go" : "collab.noCaret"], peer.label)}</button>)}
          </div>
        </li>}
      </ul>
      {!peers.length && <span data-alone className={styles.alone}>{copy["collab.connected.alone"]}</span>}
    </div>
    {invite && !peers.length && <Invitation key={invite} address={invite} shared={shared} returnFocus={you} />}
  </div>;
}
