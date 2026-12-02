"use client";

import { Slice, type Node } from "@tiptap/pm/model";
import { Selection, TextSelection } from "@tiptap/pm/state";
import { Transform } from "@tiptap/pm/transform";
import { type Editor, type EditorEvents, EditorContent, useEditor } from "@tiptap/react";
import { Effect, type Layer, Result } from "effect";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { acceptSuggestion, recordEdit } from "../../../application/documents";
import { applySuggestion, editDocument } from "../../../domain/document";
import type { DocumentRepository } from "../../../application/ports/document-repository";
import type { Document } from "../../../domain/model";
import { copy } from "./copy";
import styles from "./editor-surface.module.css";
import { canonicalMarkdown } from "./markdown/blocks";
import { extensions } from "./markdown/extensions";
import { SuggestionControls, shortcut } from "./suggestion/controls";
import { acceptedEdit, useSuggestionSession } from "./suggestion/flow";
import { ThemeMenu } from "./theme-menu";

const saveDelay = 300;

// `at` is the document's address, or null at the root, which opens the document this browser had open last.
type OpenDocument = (starter: string, at: string | null) => Effect.Effect<{
  document: Document; recovered: boolean; unavailable: boolean; repository: Layer.Layer<DocumentRepository>;
  saveOnLeave?: (next: Document, expected: Document["revision"]) => Effect.Effect<Document, { readonly _tag: string }>;
  draft: Document | null; checkpoint: (draft: Document | null) => Effect.Effect<void, { readonly _tag: string }>;
  // Where the document opens from now on: its own address, or null to keep the root's.
  address: string | null;
}, { readonly _tag: string }>;
type SaveState = "opening" | "saved" | "saving" | "memory" | "unavailable" | "conflict";
// A document that was left: its title, whether the writer left it without saving (drop then lets its edits go), and
// whether a suggestion closed with it.
type Left = { readonly title: string; readonly unsaved: boolean; readonly saved: boolean; readonly suggestion: boolean; readonly drop?: () => void };
// scroll: where the page stood in this document, when the browser has already moved it (Back, Forward).
type Leave = (scroll?: number) => Promise<Left | null>;
// id is null for an address with no document, and title is then what its sheet says; serial tells the document on screen
// from one already left.
// stay answers a question still on screen with Stay, once the location is back at this document.
type Opened = { readonly serial: number; readonly id: string | null; readonly address: string | null; readonly title: string;
  readonly leave?: Leave; readonly stay?: () => void };

const nothingLeft: Left = { title: "", unsaved: false, saved: false, suggestion: false };
// Where the writer was in each document this tab has left; back there on return, for as long as the page lives.
const places = new Map<string, { readonly anchor: number; readonly head: number; readonly scroll: number }>();
const tabTitle = (title: string) => copy["tab.title"].replace("{title}", () => title);

function DocumentView({ starterMarkdown, openDocument, provider, at, serial, home, create, onOpened, onTitle }: {
  starterMarkdown: string; openDocument: OpenDocument; provider: string | null; at: string | null; serial: number;
  home: () => void; create: () => void; onOpened: (opened: Opened) => void; onTitle: (serial: number, title: string) => void;
}) {
  const suggestions = useSuggestionSession();
  const { session } = suggestions;
  const [saveState, setSaveState] = useState<SaveState>("opening");
  const displaySaveState = saveState === "memory" ? "unavailable" : saveState;
  const blocked = saveState === "conflict" || saveState === "unavailable";
  const flow = session._tag === "idle" && blocked ? null : suggestions.flow;
  const [revision, setRevision] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [recovered, setRecovered] = useState(false);
  // What the sheet says in place of a document at an address that has none this page can open.
  const [missing, setMissing] = useState<string | null>(null);
  const sheetHeading = useRef<HTMLHeadingElement>(null);
  // While set, the masthead asks before leaving a draft whose edits are not saved.
  const [guard, setGuard] = useState<{ stay: () => void; leave: () => void } | null>(null);
  const sessionNow = useRef(session);
  useLayoutEffect(() => { sessionNow.current = session; }, [session]);
  // Only the root's first view shows the starter while it opens; any other starts blank, so no document flashes the starter.
  const [blank] = useState(serial > 0 || at !== null);
  const editor = useEditor({
    immediatelyRender: false, editable: false, extensions, content: blank ? "" : starterMarkdown, contentType: "markdown",
    onCreate: ({ editor }) => connect(editor),
    editorProps: { attributes: {
      class: styles.writing!, role: "textbox", "aria-multiline": "true", "aria-label": copy["document.label"],
      "data-testid": "editor", "data-revision": revision?.toString() ?? "", "data-save-state": displaySaveState,
      "data-session-state": session._tag,
    } },
  });

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (flow) shortcut(event, flow);
      // Nothing to ask while saving is blocked, but on a Mac an unhandled Control K deletes to the end of the paragraph.
      else if (!event.isComposing && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") event.preventDefault();
    };
    document.addEventListener("keydown", keydown, true);
    return () => document.removeEventListener("keydown", keydown, true);
  }, [flow]);

  // After a switch, focus goes to the sheet's words, not to New document, so a key meant for the text makes no document.
  useEffect(() => { if (missing && serial > 0) sheetHeading.current?.focus(); }, [missing, serial]);

  useEffect(() => {
    if (!guard) return;
    // Esc answers the guard before a pending suggestion: the suggestion keys listen on the document, after the window.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      guard.stay();
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [guard]);

  async function connect(editor: Editor) {
    const manager = editor.markdown!;
    editor.view.setProps({
      handlePaste(view, event) {
        const data = event.clipboardData, text = data?.getData("text/plain");
        const fence = editor.isActive("codeBlock"), { empty, $from } = view.state.selection;
        // At a code span's edge, or on the line after one, code is only the mark that typing would continue.
        const coded = (node: Node | null) => !!node && !!editor.schema.marks.code!.isInSet(node.marks);
        if (text && (fence || (empty ? coded($from.nodeBefore) && coded($from.nodeAfter) : editor.isActive("code")))) {
          view.dispatch(view.state.tr.insertText(text.replace(/\r\n?|\n/g, fence ? "\n" : " ")).setMeta("preventAutolink", true).scrollIntoView());
          return true;
        }
        const html = data?.getData("text/html"), vscode = data?.getData("vscode-editor-data");
        let mode: unknown;
        if (vscode) {
          try { mode = JSON.parse(vscode)?.mode; } catch { /* Treat malformed metadata like a missing mode. */ }
        }
        const invalidMode = !!vscode && typeof mode !== "string", prose = mode === "markdown" || mode === "plaintext";
        if (typeof mode === "string" && mode && !prose) return false; // CodeBlock needs only the source text and language.
        if (html && !prose) {
          const doc = document.implementation.createHTMLDocument();
          doc.documentElement.innerHTML = html;
          // Only styling wrappers? Use the source text. Never pass malformed metadata to CodeBlock.
          if (!text || doc.body.querySelector(":not(div, span, br)")) return invalidMode ? view.pasteHTML(html) : false;
        }
        if (!text) return invalidMode;
        const plainFallback = () => html || invalidMode || prose ? view.pasteText(text) : false;
        let parsed: Node;
        try { parsed = editor.schema.nodeFromJSON(manager.parse(text)); parsed.check(); }
        catch { return plainFallback(); }
        const inline = parsed.childCount === 1 && parsed.firstChild!.type === editor.schema.nodes.paragraph;
        const only = inline && parsed.firstChild!.childCount === 1 ? parsed.firstChild!.firstChild : null;
        if (!view.state.selection.empty && only?.text === text && only.marks.some(mark => mark.type.name === "link")) return plainFallback();
        const slice = inline ? Slice.maxOpen(parsed.content) : new Slice(parsed.content, 0, 0);
        // Already parsed: Tiptap's external paste rules would interpret escaped markup a second time.
        view.dispatch(view.state.tr.replaceSelection(slice).setMeta("paste", true).setMeta("preventAutolink", true).scrollIntoView());
        return true;
      },
      clipboardTextSerializer(slice, view) {
        const { $from, $to, to, empty } = view.state.selection;
        if (!empty && $from.sameParent($to) && $from.parent.isTextblock) {
          const block = $from.parent, start = $from.parentOffset, end = $to.parentOffset;
          if (block.type.spec.code) return block.textBetween(start, end);
          if (start > 0 || end < block.content.size) {
            const content = block.content.cut(start, end), only = content.childCount === 1 ? content.firstChild! : null;
            // Part of a table kept as text copies as that text, with its line ends.
            if (only?.isText && !only.marks.length && only.text!.includes("\n")) return only.text!;
            return manager.renderNodeToMarkdown({ type: "paragraph", content: content.toJSON() });
          }
        }
        // Set numbering on the intact tree: an open slice may omit a list item's required first paragraph.
        const copy = new Transform(view.state.doc);
        let root = 0;
        for (let depth = 1; depth <= slice.openStart; depth++) {
          const node = $from.node(depth), index = $from.index(depth);
          if (node.type.name === "orderedList" && index) copy.setNodeAttribute($from.before(depth), "start", node.attrs.start + index);
          if (node.type.name === "listItem" && index && to <= $from.end(depth)) root = depth;
        }
        const pos = copy.doc.resolve($from.pos), offset = pos.start(root);
        const content = root || copy.docChanged ? pos.node(root).content.cut(pos.pos - offset, to - offset) : slice.content;
        return canonicalMarkdown(editor.schema.topNodeType.create(null, content), manager);
      },
    });
    const titleNow = () => {
      const first = editor.state.doc.firstChild;
      return (first?.type.name === "heading" && first.textContent) || copy["document.untitled"];
    };
    const updateTitle = () => {
      const name = titleNow();
      setTitle(name);
      onTitle(serial, name);
    };
    const starter = canonicalMarkdown(editor.schema.nodeFromJSON(manager.parse(starterMarkdown)), manager);
    const loaded = await Effect.runPromise(Effect.result(openDocument(starter, at)));
    if (editor.isDestroyed) return;
    if (Result.isFailure(loaded) && at !== null && (loaded.failure._tag === "DocumentNotFound" || loaded.failure._tag === "RepositoryError")) {
      // shortcut: a refused read means this browser refuses its storage, which holds while documents live in browser
      // storage; once ENG-7 stores them on a server, a network failure must not read as either sheet.
      const sheet = loaded.failure._tag === "RepositoryError" ? copy["documents.unreadable"] : copy["missing.title"];
      setMissing(sheet);
      setTitle(copy["missing.short"]);
      onTitle(serial, copy["missing.short"]);
      return onOpened({ serial, id: null, address: at, title: sheet });
    }
    editor.setEditable(true, false);
    let finishBeforeClose = () => false;
    const warn = (event: BeforeUnloadEvent) => { if (!finishBeforeClose()) { event.preventDefault(); event.returnValue = true; } };
    const protect = () => window.addEventListener("beforeunload", warn);
    const release = () => window.removeEventListener("beforeunload", warn);
    if (Result.isFailure(loaded)) {
      editor.on("destroy", release);
      setSaveState("unavailable");
      updateTitle();
      editor.on("update", () => { updateTitle(); protect(); });
      return;
    }
    const { repository, document: initial, draft, checkpoint, saveOnLeave, unavailable: memory, address } = loaded.success;
    // Text only this page holds keeps its warning for the tab's close, even after the writer moves to another document.
    if (!memory) editor.on("destroy", release);
    const unsaved = draft && draft.markdown !== initial.markdown ? draft : null;
    let conflict = unsaved !== null && unsaved.revision !== initial.revision;
    let saved = conflict && unsaved ? unsaved : initial;
    // After a switch, the writing takes the caret: where the writer was in this document in this tab, or its start.
    const focus = serial > 0, place = focus ? places.get(initial.id) : undefined;
    editor.chain().setMeta("addToHistory", false).setContent(unsaved?.markdown ?? saved.markdown, { contentType: "markdown", emitUpdate: false })
      .command(({ tr }) => {
        const near = (position: number) => tr.doc.resolve(Math.min(position, tr.doc.content.size));
        tr.setSelection(place ? TextSelection.between(near(place.anchor), near(place.head)) : Selection.atStart(tr.doc));
        return true;
      }).run();
    updateTitle();
    if (focus) {
      editor.view.focus();
      window.scrollTo(0, place?.scroll ?? 0);
    }
    let dirty = unsaved !== null;
    // Opening never writes: what the editor would save is the stored revision's baseline until the first edit saves it.
    if (!dirty) saved = { ...saved, markdown: canonicalMarkdown(editor.state.doc, manager) };
    setRevision(saved.revision);
    setSaveState(memory ? "memory" : conflict ? "conflict" : dirty ? "saving" : "saved");
    setRecovered(loaded.success.recovered);
    if (dirty || (memory && draft)) protect();
    let checkpointed = !!draft;
    const stash = (draft: Document | null) => {
      checkpointed = draft !== null;
      if (Result.isFailure(Effect.runSync(Effect.result(checkpoint(draft)))) && !conflict) setSaveState("unavailable");
    };
    const stashDraft = () => stash({ ...saved, markdown: canonicalMarkdown(editor.state.doc, manager) });
    if (draft && !unsaved) stash(null);

    let timer: ReturnType<typeof setTimeout> | undefined;
    let writing: Promise<boolean> | null = null, exited = false;
    function commit(operation: ReturnType<typeof recordEdit> | ReturnType<typeof acceptSuggestion>) {
      protect();
      writing = Effect.runPromise(operation.pipe(Effect.provide(repository), Effect.result)).then(result => {
        if (exited) return true;
        if (Result.isFailure(result)) {
          conflict = result.failure._tag === "RevisionConflict";
          dirty = true;
          setSaveState(conflict ? "conflict" : "unavailable");
          stashDraft();
          return false;
        }
        saved = result.success;
        setRevision(saved.revision);
        if (!dirty) {
          if (!memory) { release(); setSaveState("saved"); }
          if (checkpointed) stash(null);
        } else if (checkpointed) stashDraft();
        return true;
      }).finally(() => { writing = null; });
    }
    async function flush(): Promise<Document | null> {
      clearTimeout(timer);
      for (;;) {
        if (writing) { if (!await writing) return null; continue; }
        if (conflict) return null;
        if (!dirty) return saved;
        dirty = false;
        commit(recordEdit(saved, canonicalMarkdown(editor.state.doc, manager)));
      }
    }
    const current = () => editDocument(saved, canonicalMarkdown(editor.state.doc, manager));
    const changed = ({ transaction }: EditorEvents["update"]) => {
      updateTitle();
      if (transaction.getMeta(acceptedEdit)) return;
      protect();
      dirty = true;
      if (conflict) return;
      // A refused save stays refused until one succeeds, so typing on does not flash the blocked bar back.
      if (!memory) setSaveState(state => state === "unavailable" ? state : "saving");
      clearTimeout(timer);
      timer = setTimeout(flush, saveDelay);
    };
    function finish() {
      if (conflict || !saveOnLeave) return false;
      const next = current();
      stash({ ...saved, markdown: next.markdown });
      if (next !== saved) {
        // A closing page cannot wait for a Web Lock. Never replace a different committed revision.
        const result = Effect.runSync(Effect.result(saveOnLeave(next, saved.revision)));
        if (Result.isFailure(result)) {
          conflict = result.failure._tag === "RevisionConflict";
          setSaveState(conflict ? "conflict" : "unavailable");
          return false;
        }
      } else if (writing) return false; // No confirmed write superseded the queued one.
      saved = next; dirty = false; release();
      setRevision(saved.revision); setSaveState("saved");
      stash(null); // These bytes were committed even if an obsolete lock request is still queued.
      return true;
    }
    finishBeforeClose = () => !writing && finish();
    const leaving = (event?: PageTransitionEvent) => {
      if (exited || (!dirty && !writing)) return;
      if (event?.persisted === false && finish()) { exited = true; return; }
      stashDraft();
      void flush();
    };
    if (dirty && !conflict) void flush();
    const onVisibility = () => { if (document.visibilityState === "hidden") leaving(); };
    editor.on("update", changed);
    suggestions.connect(editor, { current, flush, accept(suggestion, tr) {
      if (dirty || writing || conflict) return false;
      const applied = Effect.runSync(Effect.result(applySuggestion(saved, suggestion)));
      if (Result.isFailure(applied) || canonicalMarkdown(tr.doc, manager) !== applied.success.markdown) return false;
      if (!memory) setSaveState("saving");
      commit(acceptSuggestion(saved, suggestion));
      editor.view.dispatch(tr);
      return true;
    } });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", leaving);
    editor.on("destroy", () => {
      leaving();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", leaving);
    });
    const suggestionOpen = () => {
      const now = sessionNow.current;
      return "suggestion" in now || ("attempt" in now && !!now.attempt.previous);
    };
    let departing: Promise<Left | null> | null = null, asking: (() => void) | null = null, cancelled = false;
    // The way out of this document: it waits for a save in flight and, when saving has failed, asks the writer first.
    const leave: Leave = (scroll = window.scrollY) => {
      cancelled = false;
      return departing ??= (async () => {
        const { anchor, head } = editor.state.selection;
        places.set(initial.id, { anchor, head, scroll });
        // Edits only memory holds were never saved: the header said so, and leaving does not claim otherwise.
        const left = (unsaved: boolean): Left => ({ title: titleNow(), unsaved, saved: !unsaved && !memory, suggestion: suggestionOpen() });
        const kept = await flush();
        // The location came back here while saving: the writer stays, whether or not the save went through.
        if (cancelled) return null;
        if (kept) return left(false);
        return new Promise<Left | null>(resolve => setGuard({
          stay: asking = () => {
            asking = null;
            setGuard(null);
            resolve(null);
            editor.view.focus();
            window.scrollTo(0, scroll);
          },
          leave: () => {
            asking = null;
            setGuard(null);
            resolve({ ...left(true), drop() {
              // The writer chose to let these edits go: this tab's copy goes too, so coming back opens the saved draft.
              clearTimeout(timer);
              dirty = false;
              stash(null);
            } });
          },
        }));
      })().finally(() => { departing = null; });
    };
    const stay = () => {
      cancelled = true;
      asking?.();
    };
    onOpened({ serial, id: initial.id, address, title: titleNow(), leave, stay });
  }

  // The sheet precedes the masthead in the page so that the first Tab reaches the manuscript; CSS draws the masthead on top.
  return <>
    <main className={styles.sheet}>
      {recovered && <p className={`caption ${styles.notice}`} role="status">{copy["save.recovered"]}</p>}
      {suggestions.notice === "stale.gone" && <p className={`caption ${styles.notice}`} data-testid="stale-notice" role="status">{copy["stale.gone"]}</p>}
      <span className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true">
        {session._tag === "pending" && copy["announce.ready"].replace("{rationale}", () => session.suggestion.rationale)}
      </span>
      {missing ? <div className={styles.missing}>
        <h1 ref={sheetHeading} tabIndex={-1}>{missing}</h1>
        {/* shortcut: true while documents are kept in browser storage; reword or drop it when ENG-7 stores them on a server. */}
        <p>{copy["missing.why"]}</p>
        <button type="button" className="primary" onClick={create}>{copy["documents.new"]}</button>
      </div> : <EditorContent editor={editor} />}
      {editor && flow && <SuggestionControls editor={editor} flow={flow} session={session} blocked={blocked} />}
    </main>
    <header className={styles.header}>
      {/* The root opens the document this browser had open last; leaving this one comes first. */}
      <Link href="/" prefetch={false} className="wordmark" onNavigate={event => { event.preventDefault(); home(); }}>{copy.wordmark}</Link>
      <span className={`caption ${styles.title}`}>{title}</span>
      <span className={`caption ${styles.provider}`}>{provider === "fake" ? copy["demo.badge"] : provider === "claude" || provider === "openrouter" ? copy[`provider.${provider}`] : copy["provider.unconfigured"]}</span>
      <span className={`state-name ${styles.save}`} data-save={displaySaveState} role={displaySaveState === "conflict" || displaySaveState === "unavailable" ? "alert" : "status"}>{displaySaveState !== "opening" && copy[`save.${displaySaveState}`]}</span>
      <div className={styles.tools}><ThemeMenu /></div>
      {suggestions.notice === "ask.nothingToEdit" && <span className="caption" style={{ gridColumn: "1 / -1", contain: "inline-size" }} role="status">{copy["ask.nothingToEdit"]}</span>}
      {guard && <div className={styles.guard} role="group" aria-labelledby="leave-unsaved">
        <p id="leave-unsaved" className="caption" role="alert">{copy["leave.unsaved"]}</p>
        <button type="button" className="primary" aria-keyshortcuts="Escape" autoFocus onClick={guard.stay}>
          {copy["leave.stay"]}<kbd aria-hidden="true">{copy["key.escape"]}</kbd>
        </button>
        <button type="button" onClick={guard.leave}>{copy["leave.leave"]}</button>
      </div>}
    </header>
  </>;
}

/** The documents of this page, one on screen at a time, each at its own address. */
export function EditorSurface({ address, here, go, lastOpened, createDocument, ...view }: {
  starterMarkdown: string; openDocument: OpenDocument; provider: string | null;
  // The address the router renders, and the one in the location bar now: a document's, or null for the root.
  address: string | null; here: () => string | null;
  go: (to: string | null, replace: boolean) => void; lastOpened: () => string | null;
  createDocument: () => Effect.Effect<Document, { readonly _tag: string }>;
}) {
  // The location bar can run ahead of the document on screen (Back, Forward): that one is left first, which may ask the writer.
  const [shown, setShown] = useState({ key: 0, address });
  const [announcement, setAnnouncement] = useState("");
  const now = useRef(shown), wanted = useRef(address), exit = useRef<Leave | null>(null), stay = useRef<(() => void) | null>(null);
  const opened = useRef<string | null>(null);
  const parting = useRef<Left | null>(null), creating = useRef(false), title = useRef(""), product = useRef("");
  // Goes to an address once the document on screen is left; the effect below sets it.
  const move = useRef<(to: string | null, left?: Left) => void>(() => {});
  useLayoutEffect(() => { now.current = shown; }, [shown]);

  useLayoutEffect(() => {
    // Next's route announcer reads the tab's title as the router's address changes. Between two documents the title is the
    // product's own, so that it never names the document being left; the next document, or Stay, sets it again.
    product.current ||= document.title;
    if (address !== now.current.address) document.title = product.current;
  }, [address]);

  useEffect(() => {
    const leaveShown = (scroll?: number) => exit.current?.(scroll) ?? Promise.resolve(nothingLeft);
    // Navigation events, not the router's renders, drive this: a Stay that puts an address back and a quick Back must
    // both be seen, even when the router renders only the last of them.
    const settle = (to: string | null, leaving: Promise<Left | null>) => {
      wanted.current = to;
      void leaving.then(left => {
        if (wanted.current !== to) return; // The location has moved on; its own move decides.
        if (!left) {
          // Stay: the document on screen takes its address and its title back.
          wanted.current = now.current.address;
          if (title.current) document.title = tabTitle(title.current);
          return go(now.current.address, false);
        }
        left.drop?.();
        parting.current = left;
        exit.current = stay.current = null;
        opened.current = null;
        title.current = "";
        document.title = product.current;
        setShown(({ key }) => ({ key: key + 1, address: to }));
      });
    };
    move.current = (to, left) => {
      go(to, false);
      settle(to, left ? Promise.resolve(left) : leaveShown());
    };
    // Right after popstate the browser restores the scroll of the entry it returns to, while the document being left is
    // still on screen: keep where that document stood.
    const pop = () => {
      const to = here();
      if (to !== now.current.address) return settle(to, leaveShown(window.scrollY));
      // Back at the document on screen before it was left: no question, and its own title.
      wanted.current = to;
      stay.current?.();
      if (title.current) document.title = tabTitle(title.current);
    };
    window.addEventListener("popstate", pop, true);
    return () => window.removeEventListener("popstate", pop, true);
  }, [go, here]);

  const opens = ({ serial: key, id, address: to, title: name, leave, stay: answer }: Opened) => {
    if (key !== now.current.key) return;
    exit.current = leave ?? null;
    stay.current = answer ?? null;
    opened.current = id;
    const left = parting.current;
    parting.current = null;
    // A document that was left says how: saved, or left without saving; then whether its suggestion closed, then what opened.
    if (key > 0) setAnnouncement([
      left?.unsaved ? copy["announce.leftUnsaved"].replace("{title}", () => left.title)
        : left?.saved ? copy["announce.saved"].replace("{title}", () => left.title) : "",
      left?.suggestion ? copy["announce.suggestionClosed"].replace("{title}", () => left.title) : "",
      id === null ? name : copy["announce.opened"].replace("{title}", () => name),
    ].filter(Boolean).join(" "));
    if (to === now.current.address) return;
    // The root opened the last document, or a damaged one was replaced: show the address of the document on screen.
    now.current = { key, address: to };
    wanted.current = to;
    setShown({ key, address: to });
    go(to, true);
  };
  const titles = (key: number, name: string) => {
    if (key !== now.current.key) return;
    title.current = name;
    document.title = tabTitle(name);
  };
  const home = () => {
    // From the document this browser had open last, the mark leads nowhere.
    if (now.current.address === null || (opened.current !== null && lastOpened() === opened.current)) return;
    const from = wanted.current;
    void (exit.current?.() ?? Promise.resolve(nothingLeft)).then(left => {
      if (left && wanted.current === from) move.current(null, left);
    });
  };
  const create = () => {
    if (creating.current) return;
    creating.current = true;
    void Effect.runPromise(Effect.result(createDocument())).then(result => {
      creating.current = false;
      if (Result.isSuccess(result)) move.current(result.success.id);
    });
  };

  return <>
    <DocumentView key={shown.key} {...view} at={shown.address} serial={shown.key} home={home} create={create} onOpened={opens} onTitle={titles} />
    {/* Outside the manuscript and its masthead, so that it lasts from one document to the next. */}
    <p className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true" data-testid="announcement">{announcement}</p>
  </>;
}
