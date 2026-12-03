import type { Editor } from "@tiptap/core";
import { yCursorPluginKey } from "@tiptap/y-tiptap";
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { copy } from "../copy";
import styles from "../editor-surface.module.css";
import { commandKey } from "../keys";
import { showFlag, type Binding } from "./binding";
import type { Connection } from "./room";
import { roster } from "./writers";

type Peer = ReturnType<typeof roster>[number] & { caret: boolean };
const editing = "main [contenteditable=true], main input, main textarea";
const list = new Intl.ListFormat("en", { type: "conjunction" });
const [before, after] = copy["collab.connected"].split("{writers}");
const joined = (peers: readonly Peer[]) => peers.length ? copy["collab.connected"].replace("{writers}", () => list.format(peers.map(p => p.label))) : copy["collab.connected.alone"];
const named = (pattern: string, name: string) => pattern.replace("{writer}", () => name);

// yCursorPlugin keys each widget by the actual awareness client, not by the advertised name or colour.
// Its zero-width widgets, including ties at one position, are rendered in decoration order.
function marks(editor: Editor) {
  const widgets = yCursorPluginKey.getState(editor.state)?.find(undefined, undefined, spec => typeof spec.key === "string").sort((a, b) => a.from - b.from) ?? [];
  const elements = editor.view.dom.querySelectorAll<HTMLElement>(".writer-caret");
  return new Map(Array.from(elements, (el, i) => [Number(widgets[i]?.spec.key), el]));
}

export function usePresence(binding: Binding | null, editor: Editor | null, connection: Connection) {
  const [state, setState] = useState<{ of: Binding | null; peers: Peer[]; notice: string }>({ of: null, peers: [], notice: "" });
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
    let last: Peer[] = [], first = true, notice = "";
    let painted: ReturnType<typeof yCursorPluginKey.getState>;
    const read = () => {
      if (editor.isDestroyed) return;
      const carets = marks(editor);
      // An advertised relative position need not resolve in this document. Only offer a pen we can actually show.
      const peers = roster(awareness).filter(p => p.id !== awareness.clientID).map(p => ({ ...p, caret: carets.has(p.id) }));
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
      if (!first && JSON.stringify(last) === JSON.stringify(peers)) return;
      const changes: string[] = [];
      for (const old of last) {
        const now = peers.find(p => p.id === old.id);
        if (!now) changes.push(named(copy["collab.left"], old.label));
        else if (now.name !== old.name) changes.push(copy["collab.renamed"].replace(/\{before\}|\{after\}/g, slot => slot === "{before}" ? old.label : now.label));
      }
      if (changes.length || first || peers.some(p => !last.some(old => old.id === p.id && old.label === p.label))) notice = [...changes, joined(peers)].join(" ");
      first = false; last = peers; setState({ of: binding, peers, notice });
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
  return state.of === binding ? state : { peers: [], notice: "" };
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

export function WritersMenu({ binding, editor, peers, invite, shared, cancelCaretReveal }: {
  binding: Binding; editor: Editor; peers: Peer[]; invite: string | null; shared: boolean; cancelCaretReveal: (() => void) | undefined;
}) {
  const id = useId(), slip = useRef<HTMLDivElement>(null), opener = useRef<HTMLButtonElement>(null), field = useRef<HTMLInputElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const close = (toWriting = false) => {
    slip.current?.hidePopover();
    const back = origin.current;
    if (back === editor.view.dom || (toWriting && !(back?.isConnected && back.matches(editing)))) editor.view.focus();
    else (back?.isConnected ? back : opener.current)?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (!slip.current?.matches(":popover-open")) {
        // Tab can pass several header controls on the way from a manuscript or suggestion field.
        if (event.key === "Tab" && event.target instanceof HTMLElement && event.target.matches(editing)) origin.current = event.target;
        return;
      }
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") { event.stopPropagation(); return; } // Native dismissal, not Reject suggestion.
      if (commandKey(event) && ["k", "enter"].includes(event.key.toLowerCase())) event.preventDefault();
    };
    // A click starts a new navigation path; an old Tab out of Ask must not reclaim the writer's next key.
    const pointer = () => { if (!slip.current?.matches(":popover-open")) origin.current = null; };
    const leave = () => { origin.current = null; if (slip.current?.matches(":popover-open")) slip.current.hidePopover(); };
    window.addEventListener("keydown", keys, true); window.addEventListener("pointerdown", pointer, true); window.addEventListener("blur", leave);
    return () => { window.removeEventListener("keydown", keys, true); window.removeEventListener("pointerdown", pointer, true); window.removeEventListener("blur", leave); };
  }, []);
  let i = 0;
  return <>
    <div className={styles.connection}>
      <div data-connection="connected">
        <button ref={opener} type="button" className={styles.folio} popoverTarget={id} aria-haspopup="dialog" aria-label={joined(peers)} title={copy["collab.writers"]}
          onPointerDown={event => { if (slip.current?.matches(":popover-open")) event.preventDefault(); else origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; }}>
          {peers.length ? <>{before}{list.formatToParts(peers.map(p => p.label)).map((part, n) => {
            if (part.type !== "element") return part.value;
            const peer = peers[i++]!;
            return <bdi key={n} className="writer-name" data-tone={peer.tone}>{peer.label}</bdi>;
          })}{after}</> : copy["collab.connected.alone"]}
        </button>
      </div>
      {invite && !peers.length && <Invitation key={invite} address={invite} shared={shared} returnFocus={opener} />}
    </div>
    <div ref={slip} id={id} popover="auto" role="dialog" aria-label={copy["collab.writers"]} className={`menu ${styles.writers}`}
      onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.hidePopover(); }}
      onBeforeToggle={event => {
        if (event.newState !== "open") return;
        field.current!.value = binding.preferredName;
        // Native popover focus runs synchronously: the first key belongs in the field, including after a tap.
        event.currentTarget.querySelector("[autofocus]")?.removeAttribute("autofocus");
        event.currentTarget.querySelector("button:not(:disabled), input")?.setAttribute("autofocus", "");
      }}>
      <p className={styles.writersTitle}>{copy["collab.writers"]}</p>
      {peers.map(peer => <button type="button" key={peer.id} disabled={!peer.caret} className="writer-name" data-tone={peer.tone}
        onClick={() => {
          const mark = marks(editor).get(peer.id);
          if (!mark) return;
          close(true); showFlag(mark);
          // The explicit Go takes precedence over revealing our own insertion point.
          queueMicrotask(() => {
            cancelCaretReveal?.();
            mark.scrollIntoView({ behavior: "instant", block: "center", inline: "nearest" });
          });
        }}>{named(copy[peer.caret ? "collab.go" : "collab.noCaret"], peer.label)}</button>)}
      <form onSubmit={event => { event.preventDefault(); binding.rename(field.current!.value); close(); }}>
        <label htmlFor={`${id}-name`}>{copy["collab.name"]}</label>
        <div><input id={`${id}-name`} ref={field} placeholder={binding.automaticName} autoComplete="off" dir="auto" /><button type="submit">{copy["collab.keepName"]}</button></div>
      </form>
    </div>
  </>;
}
