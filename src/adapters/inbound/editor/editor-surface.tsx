"use client";

import { Plugin, Selection, TextSelection } from "@tiptap/pm/state";
import { type Editor, type EditorEvents, EditorContent, useEditor } from "@tiptap/react";
import { Effect, type Layer, Result } from "effect";
import Link from "next/link";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { acceptSuggestion, recordEdit, type SyncStore } from "../../../application/documents";
import { editDocument } from "../../../domain/document";
import type { CollaborationTransport } from "../../../application/ports/collaboration-transport";
import type { DocumentRepository, DocumentSummary } from "../../../application/ports/document-repository";
import type { Document } from "../../../domain/model";
import type { Session } from "../../../domain/session";
import { documentOpening, documentTitle } from "../../../domain/title";
import { bindManuscript, bindingTransaction, remoteTransaction, type Binding } from "./collaboration/binding";
import { usePresence, WritersMenu } from "./collaboration/presence";
import { mergeStored, saveSharedAccept } from "./collaboration/shared-accept";
import { overlayKey } from "./suggestion/decorations";
import { fromDisk, Manuscript } from "./collaboration/manuscript";
import { joinRoom, type Connection } from "./collaboration/room";
import { copy } from "./copy";
import { isBlank, titledMarkdown } from "./documents/listing";
import { type Documents, DocumentsMenu } from "./documents/menu";
import styles from "./editor-surface.module.css";
import { commandKey, plainKey } from "./keys";
import { canonicalMarkdown } from "./markdown/blocks";
import { clipboardProps } from "./markdown/clipboard";
import { collaborationExtensions, extensions, manuscriptMarkdown, manuscriptSchema } from "./markdown/extensions";
import { ModelMenu } from "./model-menu";
import { attributedRationale, suggestionModelName } from "./suggestion/client";
import { SuggestionControls, shortcut } from "./suggestion/controls";
import { acceptedEdit, useSuggestionSession } from "./suggestion/flow";
import { ThemeMenu } from "./theme-menu";

const saveDelay = 300;

// `at` is the document's address, or null at the root, which opens the document this browser had open last.
type LoadedDocument = {
  document: Document; previousDraft?: string | null; unavailable: boolean; protectMemory?: () => void; repository: Layer.Layer<DocumentRepository>;
  saveOnLeave?: (next: Document, expected: Document["revision"]) => Effect.Effect<Document, { readonly _tag: string }>;
  draft: Document | null; checkpoint: (draft: Document | null, sync?: string) => Effect.Effect<void, { readonly _tag: string }>;
  sync?: { record: string | null; draftRecord: string | null; missing: boolean; store: SyncStore };
  // Where the document opens from now on: its own address, or null to keep the root's.
  address: string | null;
};
type OpenDocument = (starter: string, at: string | null, current: () => boolean) => Effect.Effect<LoadedDocument, { readonly _tag: string; readonly draft?: string | null; readonly previousDraft?: string | null }>;
type SaveState = "opening" | "saved" | "saving" | "memory" | "unavailable" | "conflict";
// A document that was left: its title, whether the writer left it without saving (drop then lets its edits go), and
// whether a suggestion closed with it.
type Left = { readonly title: string; readonly unsaved: boolean; readonly saved: boolean; readonly suggestion: boolean; readonly changed?: () => boolean; readonly drop?: () => void; readonly resume?: () => void };
type Leave = () => Promise<Left | null>;
// id is null for an address with no document, and title is then what its sheet says; serial tells the document on screen
// from one already left.
// stay answers a question still on screen with Stay, once the location is back at this document.
type Opened = { readonly serial: number; readonly id: string | null; readonly address: string | null; readonly title: string;
  readonly leave?: Leave; readonly stay?: () => void };

const nothingLeft: Left = { title: "", unsaved: false, saved: false, suggestion: false };
// Leaving closes a suggestion the document holds, or one being refined.
const holdsSuggestion = (session: Session) => "suggestion" in session || ("attempt" in session && !!session.attempt.previous);
// Where the writer was in each document this tab has left; back there on return, for as long as the page lives.
const places = new Map<string, { readonly anchor: number; readonly head: number; readonly scroll: number }>();
const tabTitle = (title: string) => copy["tab.title"].replace("{title}", () => title);
// The tab's place in its history, or null in a browser without the Navigation API.
const historyIndex = () => window.navigation?.currentEntry?.index ?? null;
// From the root, or from the document this browser had open last, the wordmark leads nowhere.
const leadsNowhere = (address: string | null, id: string | null, last: string | null) =>
  address === null || (id !== null && last === id);

function DocumentView({
  starterMarkdown, openDocument, provider, at, urlAddress, serial, home, nowhere, documents, onOpened, onTitle, claimedEnter, createFailed, here, shared = false, transport,
}: {
  transport?: typeof CollaborationTransport.Service;
  starterMarkdown: string; openDocument: OpenDocument; provider: string | null; at: string | null; urlAddress: string | null;
  serial: number; claimedEnter: RefObject<boolean>;
  home: () => void; nowhere: boolean; documents: Documents; createFailed: boolean; here: () => string | null; shared?: boolean;
  onOpened: (opened: Opened) => void; onTitle: (serial: number, title: string) => void;
}) {
  const suggestions = useSuggestionSession();
  const { session } = suggestions;
  const [saveState, setSaveState] = useState<SaveState>("opening");
  const [savingAccept, setSavingAccept] = useState(false), locked = useRef(false);
  const [conflictHasDraft, setConflictHasDraft] = useState(true);
  const displaySaveState = saveState === "memory" ? "unavailable" : saveState;
  const blocked = saveState === "conflict" || saveState === "unavailable";
  const flow = session._tag === "idle" && (blocked || savingAccept) ? null : suggestions.flow;
  const [revision, setRevision] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [previousDraft, setPreviousDraft] = useState<string | null>(null);
  const [manualDraft, setManualDraft] = useState<string | null>(null);
  const copyField = useRef<HTMLTextAreaElement>(null);
  const selectCopy = () => { copyField.current?.focus(); copyField.current?.select(); };
  useLayoutEffect(() => { if (manualDraft !== null) selectCopy(); }, [manualDraft]);
  const [retrySave, setRetrySave] = useState<(() => void) | null>(null);
  // Saving was refused, not by a conflict: once it works again the masthead says so politely, so the writer hears that
  // "Can't save" no longer holds. Routine saves stay quiet.
  const [refused, setRefused] = useState(false);
  // What the sheet says in place of a document at an address that has none this page can open.
  const [missing, setMissing] = useState<string | null>(null);
  const [copyable, setCopyable] = useState<string | null>(null);
  // The id of the document on screen, once it has opened.
  const [id, setId] = useState<string | null>(null);
  const sheetHeading = useRef<HTMLHeadingElement>(null);
  // While set, the masthead asks before leaving a draft whose edits are not saved.
  const [guard, setGuard] = useState<{ stay: () => void; leave: () => void } | null>(null);
  const guardRow = useRef<HTMLDivElement>(null);
  const sessionNow = useRef(session);
  useLayoutEffect(() => { sessionNow.current = session; }, [session]);
  // Only the root's first view shows the starter while it opens; any other starts blank, so no document flashes the starter.
  const [blank] = useState(serial > 0 || at !== null);
  const [binding, setBinding] = useState<Binding | null>(null), opened = useRef<LoadedDocument | null>(null);
  const [connection, setConnection] = useState<Connection>("connecting"), [separate, setSeparate] = useState<string | null>(null);
  const focusAfterJoin = useRef<boolean | null>(null);
  const editor = useEditor({
    immediatelyRender: false, editable: false, extensions: binding ? collaborationExtensions(binding.extensions) : extensions,
    content: binding || blank ? "" : starterMarkdown, contentType: "markdown",
    onCreate: ({ editor }) => connect(editor),
    editorProps: { attributes: {
      class: styles.writing!, role: "textbox", "aria-multiline": "true", "aria-label": copy["document.label"],
      "data-testid": "editor", "data-revision": revision?.toString() ?? "", "data-save-state": displaySaveState,
      "data-session-state": session._tag,
    } },
  }, [binding]);
  useLayoutEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const { dataset } = editor.view.dom;
    dataset.revision = revision?.toString() ?? ""; dataset.saveState = displaySaveState; dataset.sessionState = session._tag;
    dataset.collab = separate !== null && connection === "connected" ? "separate" : connection;
  }, [editor, revision, displaySaveState, session._tag, connection, separate]);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Enter") {
        // A held Send, Accept or Open must not start typing when focus moves to the manuscript.
        if (event.repeat && claimedEnter.current) { event.preventDefault(); event.stopPropagation(); return; }
        const control = event.target instanceof Element && event.target.closest('input, button, a[href], [role="dialog"]');
        claimedEnter.current = event.defaultPrevented || !!(plainKey(event) && control) || (commandKey(event) && !!flow && flow.current()._tag !== "idle");
      }
      if (event.defaultPrevented) return;
      if (locked.current && (event.key === "Escape" || (commandKey(event) && ["enter", "z", "y"].includes(event.key.toLowerCase())))) {
        event.preventDefault(); event.stopPropagation(); return;
      }
      if (flow) shortcut(event, flow);
      // Keep the blocked sheet's Ask shortcut inert (Mac Control K cuts text). Missing sheets have no shortcut.
      else if (blocked && commandKey(event) && event.key.toLowerCase() === "k") event.preventDefault();
    };
    document.addEventListener("keydown", keydown, true);
    return () => document.removeEventListener("keydown", keydown, true);
  }, [flow, blocked, claimedEnter]);

  const presence = usePresence(binding, editor, connection);

  // After a switch, focus goes to the sheet's words, not to New document, so a key meant for the text makes no document.
  useEffect(() => { if (missing && serial > 0) sheetHeading.current?.focus(); }, [missing, serial]);

  useLayoutEffect(() => {
    if (!guard) return;
    const [stay, leave] = guardRow.current!.querySelectorAll("button");
    // The question owns these keys before the suggestion shortcuts can see them on the document.
    const answer = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      const { key, target } = event;
      const tab = key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey;
      const chooseStay = plainKey(event) && (key === "Escape" ||
        ((key === "Enter" || key === " ") && target !== stay && target !== leave));
      const command = commandKey(event) && ["k", "enter", "o"].includes(key.toLowerCase());
      if (!tab && !chooseStay && !command) return;
      event.preventDefault();
      event.stopPropagation();
      if (key === "Enter") claimedEnter.current = true;
      if (tab) (target === stay ? leave : stay)?.focus({ preventScroll: true });
      else if (chooseStay && !event.repeat) guard.stay();
    };
    window.addEventListener("keydown", answer, true);
    return () => window.removeEventListener("keydown", answer, true);
  }, [guard, claimedEnter]);

  async function connect(editor: Editor) {
    const manager = editor.markdown!;
    editor.view.setProps(clipboardProps(editor));
    const titleNow = () => {
      const first = editor.state.doc.firstChild;
      return (first?.type.name === "heading" && first.textContent) || copy["document.untitled"];
    };
    const updateTitle = () => {
      const name = titleNow();
      setTitle(name);
      onTitle(serial, name);
    };
    const starter = canonicalMarkdown(manuscriptSchema.nodeFromJSON(manuscriptMarkdown.parse(starterMarkdown)), manuscriptMarkdown);
    // The location changes before Tiptap destroys the abandoned view.
    let expectedAddress = at;
    const stillHere = () => !editor.isDestroyed && (!shared || here() === expectedAddress);
    const loaded = opened.current ? Result.succeed(opened.current) : await Effect.runPromise(Effect.result(openDocument(starter, at, stillHere)));
    if (!stillHere()) return;
    if (Result.isFailure(loaded) && (shared || loaded.failure.draft !== undefined || (at !== null && (loaded.failure._tag === "DocumentNotFound" || loaded.failure._tag === "RepositoryError")))) {
      const unreadable = loaded.failure._tag !== "DocumentNotFound";
      const sheet = !shared && loaded.failure.draft != null ? copy["save.unavailable"]
        : unreadable ? copy[shared ? "documents.sharedUnreadable" : "documents.unreadable"] : copy["missing.title"];
      const name = unreadable ? sheet : copy["missing.short"];
      setMissing(sheet);
      setCopyable(loaded.failure.draft ?? loaded.failure.previousDraft ?? null);
      setTitle(name);
      onTitle(serial, name);
      return onOpened({ serial, id: null, address: at, title: sheet });
    }
    const sync = Result.isSuccess(loaded) ? loaded.success.sync : undefined;
    let retiring = false;
    const active = () => stillHere() && !retiring;
    function listen(value: LoadedDocument) {
      if (!transport || !sync) return;
      const damaged = sync.missing || binding ? null : { markdown: value.draft?.markdown ?? value.document.markdown, checkpoint: sync.draftRecord };
      const leave = joinRoom(transport, value.document.id, binding, damaged, async (next, different) => {
        if (!active()) { next.doc.destroy(); return; }
        retiring = true;
        editor.setEditable(false, false);
        const current = () => stillHere() && (here() === value.address || (at === null && here() === null));
        const displaced = binding?.copy.snapshot();
        const previousDraft = displaced?.markdown ?? value.draft?.markdown ?? value.document.markdown;
        const adopted = await Effect.runPromise(Effect.result(sync.store.adopt(next, displaced ? () => displaced : null, current)));
        if (Result.isFailure(adopted) || !current()) {
          next.doc.destroy(); retiring = false;
          if (stillHere()) {
            setSaveState("unavailable"); setMissing(copy["save.unavailable"]);
            setCopyable(previousDraft);
          }
          throw Error("Could not keep a copy before joining");
        }
        focusAfterJoin.current = editor.view.hasFocus() || document.activeElement === sheetHeading.current ||
          (!binding && document.activeElement === document.body) || !!document.activeElement?.closest(".action-bar");
        opened.current = { ...value, document: adopted.success, draft: null,
          previousDraft: different || sync.missing ? value.previousDraft ?? null : previousDraft,
          sync: { ...sync, missing: false, record: next.snapshot().sync, draftRecord: null } };
        setSeparate(different ? previousDraft : null); setManualDraft(null); setMissing(null); setCopyable(null); setBinding(bindManuscript(next, !value.unavailable));
      }, setConnection);
      editor.on("destroy", leave);
    }
    if (Result.isSuccess(loaded) && sync && !binding) {
      const value = loaded.success;
      let copyDoc: Manuscript | null = null;
      if (sync.record) { try { copyDoc = Manuscript.read(sync.record); } catch { /* Back up before joining. */ } }
      if (copyDoc) {
        const draftText = value.draft?.markdown ?? value.document.markdown;
        const legacyDraft = !sync.draftRecord && draftText !== value.document.markdown;
        if (legacyDraft || (sync.draftRecord !== null && !copyDoc.mergeRecord(sync.draftRecord))) {
          const backup = await Effect.runPromise(Effect.result(sync.store.backup({ markdown: draftText, ...(sync.draftRecord !== null && { sync: sync.draftRecord }) })));
          if (Result.isFailure(backup)) {
            copyDoc.doc.destroy(); setMissing(copy["save.unavailable"]); setCopyable(draftText); return;
          }
          setCopyable(draftText);
        }
        if (!stillHere()) { copyDoc.doc.destroy(); return; }
        opened.current = value;
        setBinding(bindManuscript(copyDoc, !value.unavailable));
        return;
      }
      if (!sync.missing && !Result.isSuccess(await Effect.runPromise(Effect.result(sync.store.backup(value.draft ? {
        markdown: value.draft.markdown, ...(sync.draftRecord && { sync: sync.draftRecord }),
      } : undefined))))) {
        setMissing(copy["save.unavailable"]); setCopyable(value.draft?.markdown ?? value.document.markdown); return;
      }
      if (!stillHere()) return;
      setMissing(copy["collab.waiting"]); setTitle(copy["collab.waiting"]); setConnection("waiting");
      if (!sync.missing) setCopyable(value.draft?.markdown ?? value.document.markdown);
      onTitle(serial, copy["collab.waiting"]);
      expectedAddress = value.address; // Opening `/` replaces it with this exact address before the room can answer.
      onOpened({ serial, id: null, address: value.address, title: copy["collab.waiting"] });
      listen(value);
      return;
    }
    editor.setEditable(true, false);
    let finishBeforeClose = () => false;
    const warn = (event: BeforeUnloadEvent) => { if (!finishBeforeClose()) { event.preventDefault(); event.returnValue = true; } };
    const protect = (Result.isSuccess(loaded) ? loaded.success.protectMemory : undefined) ?? (() => window.addEventListener("beforeunload", warn));
    const release = () => window.removeEventListener("beforeunload", warn);
    if (Result.isFailure(loaded)) {
      editor.on("destroy", release);
      setSaveState("unavailable");
      updateTitle();
      editor.on("update", () => { updateTitle(); protect(); });
      return;
    }
    const { repository, document: initial, draft, checkpoint, saveOnLeave, unavailable: memory, address } = loaded.success;
    editor.on("destroy", release);
    const unsaved = draft && (binding ? sync?.draftRecord !== sync?.record : draft.markdown !== initial.markdown) ? draft : null;
    let conflict = !binding && unsaved !== null && unsaved.revision !== initial.revision;
    let saved = conflict && unsaved ? unsaved : initial;
    // After a switch, the writing takes the caret: where the writer was in this document in this tab, or its start.
    const focus = focusAfterJoin.current ?? (serial > 0), place = focus ? places.get(initial.id) : undefined, text = unsaved?.markdown ?? saved.markdown;
    const opening = editor.chain().setMeta("addToHistory", false);
    if (!binding) opening.setContent(text, { contentType: "markdown", emitUpdate: false });
    opening.command(({ tr }) => {
        // An empty document opens on its title line. An empty heading is written as nothing, so this stays view state.
        if (!binding && !text.trim() && tr.doc.firstChild?.type.name === "paragraph") tr.setNodeMarkup(0, editor.schema.nodes.heading, { level: 1 });
        const near = (position: number) => tr.doc.resolve(Math.min(position, tr.doc.content.size));
        // A document created with a name opens on the empty line under its title.
        const { firstChild: title, lastChild: body } = tr.doc;
        const named = tr.doc.childCount === 2 && title?.type.name === "heading" && !!title.content.size
          && body?.type.name === "paragraph" && !body.content.size;
        tr.setSelection(place ? TextSelection.between(near(place.anchor), near(place.head))
          : named ? Selection.atEnd(tr.doc) : Selection.atStart(tr.doc));
        return true;
      }).run();
    updateTitle();
    setId(initial.id);
    if (focus && !document.activeElement?.closest('[role="dialog"]')) {
      editor.view.focus();
      window.scrollTo(0, place?.scroll ?? 0);
    }
    let dirty = unsaved !== null;
    // Opening never writes: what the editor would save is the stored revision's baseline until the first edit saves it.
    if (!dirty) saved = { ...saved, markdown: canonicalMarkdown(editor.state.doc, manager) };
    setRevision(saved.revision);
    setSaveState(memory ? "memory" : conflict ? "conflict" : dirty ? "saving" : "saved");
    setPreviousDraft(loaded.success.previousDraft ?? null); setRetrySave(null);
    if (dirty || (memory && draft)) protect();
    let checkpointed = !!draft;
    const stash = (draft: Document | null) => {
      checkpointed = draft !== null;
      if (Result.isFailure(Effect.runSync(Effect.result(checkpoint(draft, draft ? binding?.copy.snapshot().sync : undefined)))) && !conflict) {
        setRefused(true);
        setSaveState("unavailable");
      }
    };
    const stashDraft = () => stash({ ...saved, markdown: canonicalMarkdown(editor.state.doc, manager) });
    if (draft && !unsaved && !memory) stash(null);

    let localEdits = 0;
    let timer: ReturnType<typeof setTimeout> | undefined, retryDelay = 1000;
    let writing: Promise<boolean> | null = null, accepting: (() => boolean) | null = null, exited = false;
    let asking: (() => void) | null = null;
    let preparing = false, acceptRefusal: "refused" | undefined, unknown: ReturnType<typeof Promise.withResolvers<null>> | undefined;
    const lock = (value: boolean) => { locked.current = value; setSavingAccept(value); };
    if (shared) editor.registerPlugin(new Plugin({
      filterTransaction(tr, state) {
        const range = locked.current && overlayKey.getState(state)?.range;
        if (!range || !tr.docChanged || bindingTransaction(tr) || tr.getMeta(acceptedEdit)) return true;
        const from = tr.mapping.map(range.from, 1), to = tr.mapping.map(range.to, -1);
        return from < to && tr.before.slice(range.from, range.to).eq(tr.doc.slice(from, to));
      },
      props: { handleDOMEvents: { beforeinput(_view, e) {
        if (locked.current && (e.inputType === "historyUndo" || e.inputType === "historyRedo")) { e.preventDefault(); return true; }
      } } },
    }));
    const current = () => editDocument(saved, canonicalMarkdown(editor.state.doc, manager));
    // A stale recovery uses the draft as its save baseline, but the notice compares against the committed words.
    let recoveredCommitted: string | undefined;
    if (conflict) {
      recoveredCommitted = initial.markdown;
      try { recoveredCommitted = canonicalMarkdown(editor.schema.nodeFromJSON(manager.parse(initial.markdown)), manager); }
      catch { /* Don't block recovery if the committed text can't be rendered. */ }
    }
    const updateConflictCopy = () => setConflictHasDraft(current().markdown !== (recoveredCommitted ?? saved.markdown));
    if (conflict) updateConflictCopy();
    // Only the writer's live words belong in a checkpoint. The submitted change is private until confirmed.
    function needsDraft() {
      if (accepting) return shared ? dirty : current() !== saved; // Equal Markdown can contain new character identities.
      return writing !== null || acceptRefusal !== "refused" || current() !== saved;
    }
    function commit(operation: ReturnType<typeof recordEdit> | ReturnType<typeof acceptSuggestion> | ReturnType<SyncStore["save"]>, onSaved?: () => void) {
      protect();
      writing = Effect.runPromise(operation.pipe(Effect.provide(repository), Effect.result)).then(result => {
        if (exited || retiring) return true;
        if (Result.isSuccess(result)) {
          saved = result.success;
          setRevision(saved.revision);
          acceptRefusal = undefined;
          onSaved?.();
        } else if (result.failure._tag !== "StaleSuggestion") {
          conflict = result.failure._tag === "RevisionConflict";
          if (accepting) acceptRefusal = "refused";
          dirty = needsDraft();
          if (conflict) updateConflictCopy();
          else setRefused(true);
          setSaveState(conflict ? "conflict" : "unavailable");
          if (dirty) {
            stashDraft();
            // Retry only the live manuscript, never a refused or unacknowledged Accept. A connected relay is not a save.
            if (!memory && !conflict && !editor.isDestroyed) {
              clearTimeout(timer);
              timer = setTimeout(retry, retryDelay);
              retryDelay = Math.min(8000, retryDelay * 2);
              setRetrySave(() => retry);
            }
          } else { if (!memory) release(); if (checkpointed) stash(null); }
          return false;
        }
        if (!dirty) {
          if (!memory) { release(); setSaveState("saved"); retryDelay = 1000; setRetrySave(null); }
          if (checkpointed) stash(null);
        } else if (checkpointed || accepting) stashDraft();
        return true;
      }).finally(() => { writing = null; accepting = null; });
    }
    function retry() {
      if (dirty && !exited && !retiring && !editor.isDestroyed && !locked.current && !asking) void flush();
    }
    async function flush(): Promise<Document | null> {
      clearTimeout(timer);
      for (;;) {
        if (writing) { if (!await writing) return null; continue; }
        if (conflict || asking) return null;
        if (!dirty) return acceptRefusal ? null : saved;
        const markdown = canonicalMarkdown(editor.state.doc, manager);
        // A no-op after a refused Accept isn't proof storage works again.
        if (acceptRefusal === "refused" && markdown === saved.markdown) return null;
        dirty = false;
        commit(binding && sync ? binding.copy.save(sync.store, saved, () => !exited && !retiring, false) : recordEdit(saved, markdown));
      }
    }
    const changed = ({ transaction }: EditorEvents["update"]) => {
      updateTitle();
      if (transaction.getMeta(acceptedEdit) || retiring) return;
      if (!remoteTransaction(transaction) && !locked.current) localEdits++;
      protect();
      dirty = true;
      if (locked.current && unknown) stashDraft();
      if (conflict) { updateConflictCopy(); return; }
      // A refused save stays refused until one succeeds, so typing on does not flash the blocked bar back.
      if (!memory) setSaveState(state => state === "unavailable" ? state : "saving");
      clearTimeout(timer);
      timer = setTimeout(flush, saveDelay);
    };
    function finish() {
      // A shared page cannot wait for the server as it closes; leaving keeps the tab's draft and the page warns.
      if (memory || retiring || conflict || shared || (!saveOnLeave && !sync)) return false;
      let next = current();
      if (next === saved && (acceptRefusal || writing)) return false;
      stash({ ...saved, markdown: next.markdown });
      if (next !== saved || (binding && dirty)) {
        // A closing page cannot wait for a lock. Its merged checkpoint has its own durable key.
        const result = Effect.runSync(Effect.result(binding && sync ? binding.copy.save(sync.store, saved, active, true) : saveOnLeave!(next, saved.revision)));
        if (Result.isFailure(result)) {
          conflict = result.failure._tag === "RevisionConflict";
          if (conflict) updateConflictCopy();
          setSaveState(conflict ? "conflict" : "unavailable");
          return false;
        }
        next = result.success;
      }
      saved = next; dirty = false; release();
      setRevision(saved.revision); setSaveState("saved");
      stash(null); // These bytes were committed even if an obsolete lock request is still queued.
      return true;
    }
    finishBeforeClose = () => !writing && finish();
    const leaving = (event?: PageTransitionEvent) => {
      if (exited || retiring || (!dirty && !writing)) return;
      if (event?.persisted === false && finish()) { exited = true; return; }
      if (needsDraft()) stashDraft();
      else if (checkpointed) stash(null);
      void flush();
    };
    if (dirty && !conflict) void flush();
    const onVisibility = () => { if (document.visibilityState === "hidden") leaving(); };
    editor.on("update", changed);
    suggestions.connect(editor, { current, flush, ...(binding && { localEdits: () => localEdits }),
      dismissed() {},
      accept(prepare, stillCurrent) {
        if (conflict || exited || retiring || accepting || preparing) return;
        if (binding && sync) {
          const valid = () => !exited && !retiring && stillCurrent();
          clearTimeout(timer);
          preparing = true;
          if (shared) lock(true);
          const abandon = () => { preparing = false; if (shared) lock(false); };
          const persist = () => {
            preparing = false;
            if (accepting || !valid()) { abandon(); if (dirty) void flush(); return; }
            accepting = valid;
            if (!memory) setSaveState("saving");
            let staged: ReturnType<Manuscript["stage"]> | undefined, releaseEcho: (() => void) | undefined;
            let plan: ReturnType<typeof prepare>;
            const stage = () => {
              releaseEcho?.(); staged?.copy.destroy();
              releaseEcho = undefined; staged = undefined;
              plan = prepare(); // The binding has integrated this read without a single byte of the proposal.
              if (!plan) return null;
              staged = binding.copy.stage(plan.tr);
              if (shared) releaseEcho = binding.copy.deferEcho(staged.update);
              return staged;
            };
            if (shared) unknown = Promise.withResolvers<null>();
            // Back can move the address while Stay still owns this view and its unanswered write.
            const mounted = () => !exited && !retiring && !editor.isDestroyed;
            const confirmed = (own = true) => {
              if (!mounted() || !plan || !staged) return;
              const { update, copy } = staged;
              plan.show(transaction => { if (own) binding.confirm(editor, update, transaction); });
              binding.copy.merge(copy.held, fromDisk);
            };
            const operation = shared ? saveSharedAccept(saved, binding.copy, stage, valid, mounted, confirmed,
              () => { unknown?.resolve(null); if (dirty) stashDraft(); }).pipe(
                Effect.tapErrorTag("RevisionConflict", () => sync.store.backup(binding.copy.snapshot())),
              ) : sync.store.save(saved, {
                mergeRecord: record => mergeStored(binding.copy, record), snapshot: () => binding.copy.snapshot(),
                proposal: () => stage()?.copy.snapshot() ?? null, confirmed,
              }, valid, false);
            commit(operation);
            void writing!.finally(() => {
              releaseEcho?.(); staged?.copy.destroy();
              if (shared) { unknown = undefined; lock(false); }
            });
            void flush();
          };
          // Save prior typing once, as its own revision. Do not loop waiting for remote edits to stop.
          if (dirty && !writing) {
            dirty = false;
            commit(binding.copy.save(sync.store, saved, active, false));
          }
          if (writing) void writing.then(ok => { if (ok) persist(); else abandon(); }); else persist();
          return;
        }
        if (dirty || writing) return;
        const plan = prepare();
        if (!plan) return;
        const { suggestion, show } = plan;
        if (!memory) setSaveState("saving");
        const valid = accepting = () => !exited && stillCurrent();
        commit(acceptSuggestion(saved, suggestion, valid), () => {
          if (valid()) show();
          // A PUT committed after an edit or dismissal: save the live draft against our acknowledged revision.
          else dirty = true;
        });
        void flush();
      },
    });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", leaving);
    editor.on("destroy", () => {
      if (shared && locked.current) { if (!exited && needsDraft()) stashDraft(); exited = true; }
      else if (accepting?.()) exited = true;
      leaving(); clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", leaving);
      if (binding) binding.destroy();
    });
    listen(loaded.success);
    const suggestionOpen = () => holdsSuggestion(sessionNow.current);
    let departing: Promise<Left | null> | null = null, cancelled = false;
    // The way out of this document: it waits for a save in flight and, when saving has failed, asks the writer first.
    const leave: Leave = () => {
      cancelled = false;
      return departing ??= (async () => {
        const { anchor, head } = editor.state.selection;
        places.set(initial.id, { anchor, head, scroll: window.scrollY });
        // Edits only memory holds were never saved: the header said so, and leaving does not claim otherwise.
        const left = (unsaved: boolean): Left => {
          const snapshot = editor.state.doc;
          return { title: titleNow(), unsaved, saved: !unsaved && !memory, suggestion: suggestionOpen(), changed: () => editor.state.doc !== snapshot };
        };
        const kept = await (unknown ? Promise.race([flush(), unknown.promise]) : flush());
        // The location came back here while saving: the writer stays, whether or not the save went through.
        if (cancelled) return null;
        if (kept) return left(false);
        clearTimeout(timer); // Don't store a draft the writer is deciding whether to discard.
        return new Promise<Left | null>(resolve => setGuard({
          stay: asking = () => {
            asking = null;
            setGuard(null);
            resolve(null);
            // Stay can restore the address asynchronously. The pending save belongs to this editor until it exits.
            if (dirty && !conflict) { clearTimeout(timer); timer = setTimeout(retry, 1000); }
            editor.view.focus();
          },
          leave: () => {
            asking = null;
            setGuard(null);
            resolve({ ...left(true), resume: retry, drop() {
              // The writer chose to let these edits go: this tab's copy goes too, so coming back opens the saved draft.
              clearTimeout(timer);
              if (shared && locked.current) exited = true;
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
    expectedAddress = address;
    onOpened({ serial, id: initial.id, address, title: titleNow(), leave, stay });
  }

  // Both storage modes have a relay. Never say “Keep writing” on a waiting or refused sheet.
  const live = binding !== null;
  const shown = live && !missing && (connection === "connected" || connection === "reconnecting" || connection === "offline") ? connection : null;
  const said = shown === "connected" ? presence.notice
    : shown ? copy[`collab.${shown}`] : "";

  // What the documents slip knows of this document: as it stands now, the way list() names it.
  const describe = () => {
    if (!editor || !id || missing) return null;
    const markdown = canonicalMarkdown(editor.state.doc, editor.markdown!);
    return { id, title: documentTitle(markdown), opening: documentOpening(markdown) };
  };

  function rescue(text: string | null, manual = false) {
    return text !== null && <label>{copy[manual ? "save.copyPrevious" : "save.copyDraft"]}
      <textarea readOnly value={text} ref={manual ? copyField : undefined} /></label>;
  }
  function backupNotice(text: string | null, message: "collab.startedSeparately" | "save.recovered") {
    return text !== null && <div>
      <p id={message} className={`caption ${styles.notice}`} role="status"><span>{copy[message]}</span> “{documentTitle(text) ?? (documentOpening(text) || copy["document.untitled"])}”</p>
      <button type="button" aria-describedby={message} onClick={async () => {
        try { await navigator.clipboard.writeText(text); }
        catch { if (manualDraft === text) selectCopy(); else setManualDraft(text); }
      }}>{copy["save.copyPrevious"]}</button>
    </div>;
  }
  const staleByline = session._tag === "stale" && suggestionModelName(session.suggestion);
  // The sheet precedes the masthead in the page so that the first Tab reaches the manuscript; CSS draws the masthead on top.
  return <>
    <main className={styles.sheet}>
      {createFailed && <p className={`caption ${styles.notice}`} role="alert">{copy["documents.createFailed"]}</p>}
      {backupNotice(separate, "collab.startedSeparately")}
      {previousDraft !== separate && backupNotice(previousDraft, "save.recovered")}
      {manualDraft !== copyable && rescue(manualDraft, true)}
      {suggestions.notice === "stale.gone" && <p className={`caption ${styles.notice}`} data-testid="stale-notice" {...suggestions.goneProps}>{copy["stale.gone"]}</p>}
      <span className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true">
        {session._tag === "stale" ? `${copy["stale.notice"]}${staleByline ? ` · ${staleByline}` : ""}`
          : session._tag === "pending" && copy["announce.ready"].replace("{rationale}", () => attributedRationale(session.suggestion))}
      </span>
      {missing ? <div className={styles.missing} data-collab={connection}>
        <h1 ref={sheetHeading} tabIndex={-1}>{missing}</h1>
        {missing === copy["missing.title"] && <p>{copy[shared ? "missing.shared" : "missing.why"]}</p>}
        {rescue(copyable, copyable === manualDraft)}
        <button type="button" className="primary" onClick={() => documents.create()}>{copy["documents.new"]}</button>
      </div> : <>{rescue(copyable, copyable === manualDraft)}
        <EditorContent editor={editor} /></>}
      {!missing && editor && flow && <SuggestionControls editor={editor} flow={flow} session={session} blocked={blocked} saving={savingAccept} demo={provider === "fake"} />}
      {savingAccept && session._tag === "idle" && <p role="status">{copy["save.accepting"]}</p>}
    </main>
    <header className={styles.header} data-shared={shared || undefined}>
      {/* The root opens the document this browser had open last; leaving this one comes first. Where the mark leads
          nowhere, it is the current page. */}
      <Link href="/" prefetch={false} className="wordmark" aria-current={nowhere ? "page" : undefined}
        onNavigate={event => { event.preventDefault(); home(); }}>{copy.wordmark}</Link>
      <DocumentsMenu shared={shared} className={styles.title} name={title} untitled={title === copy["document.untitled"]} documents={documents}
        describe={describe} titled={name => titledMarkdown(name, editor!.schema, editor!.markdown!)} drops={holdsSuggestion(session)} asking={guard !== null}
        focusWriting={() => editor?.view.focus()} />
      <ModelMenu label={provider === "fake" ? copy["demo.badge"]
        : provider === "claude" || provider === "openrouter" ? copy[`provider.${provider}`] : copy["provider.unconfigured"]} />
      {/* Only a save that fails is announced: "Saving…" and "Saved" after each pause in typing would bury it.
          The polite region after it says "Saved" once saving works again after a refusal; routine saves leave it. */}
      <span className={styles.save} data-state={displaySaveState}>
        <span className={`state-name ${styles.save}`} data-save={displaySaveState} role={displaySaveState === "conflict" || displaySaveState === "unavailable" ? "alert" : undefined}>
          {displaySaveState !== "opening" && (displaySaveState === "conflict" && !conflictHasDraft ? copy["save.conflictClean"]
            : shared && displaySaveState === "unavailable" ? copy["save.sharedUnavailable"] : copy[`save.${displaySaveState}`])}
        </span>
        {saveState === "unavailable" && !missing && retrySave && <button type="button" disabled={guard !== null} onClick={() => { retrySave(); editor?.view.focus(); }}>{copy["save.retry"]}</button>}
      </span>
      <span className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true">
        {refused && !blocked && copy["save.saved"]}
      </span>
      <div className={styles.tools}><ThemeMenu /></div>
      {/* Back or Forward can change the URL while this manuscript stays to finish saving. Never invite with that next URL. */}
      {live && !missing && (shown === "connected" && binding && editor ? <WritersMenu binding={binding} editor={editor} self={presence.self} peers={presence.peers}
        invite={at === urlAddress ? at : null} shared={shared} cancelCaretReveal={suggestions.flow?.cancelCaretReveal} />
        : <p className={styles.connection} data-connection={shown ?? ""}>{said}</p>)}
      {suggestions.notice === "ask.nothingToEdit" &&
        <span className="caption" style={{ gridColumn: "1 / -1", contain: "inline-size" }} role="status">
          {copy["ask.nothingToEdit"]}
        </span>}
      {guard && <div ref={guardRow} className={styles.guard} role="group" aria-labelledby="leave-unsaved">
        <p id="leave-unsaved" className="caption" role="alert">{copy["leave.unsaved"]}</p>
        <button type="button" className="primary" aria-keyshortcuts="Escape" autoFocus onClick={guard.stay}>
          {copy["leave.stay"]}<kbd aria-hidden="true">{copy["key.escape"]}</kbd>
        </button>
        <button type="button" onClick={guard.leave}>{copy["leave.leave"]}</button>
      </div>}
    </header>
    {/* Each arrival, departure and connection change is said once, politely, without the invitation; the masthead keeps its
        one polite region for saving. */}
    {live && <p className={styles.srOnly} role="status" data-testid="presence">{said}</p>}
  </>;
}

/**
 * The documents of this page, one on screen at a time, each at its own address. A move starts with Back or Forward
 * (`pop`), the wordmark (`home`), a document chosen in the documents slip (`open`) or New document (`create`). The
 * document on screen is left first (`exit`, its leave), which waits for a save in flight and asks when saving has failed;
 * `settle` then shows the next one, unless the location moved on or the writer stayed, and the next one reports itself
 * open (`opens`).
 * Refs: `now` is the document on screen, `opened` its id and `entry` its place in the tab's history; `exit` and `stay`
 * are its way out and its answer to a question still up; `wanted` is the address the location should end at; `parting`
 * the document just left, until the next is announced; `came` the last document left, which the slip offers first;
 * `choice` the writer's latest way out, which replaces one still waiting for its save; `making` the New document under
 * way, by its Markdown and its choice; `title` and `product` the tab's names for the document and for the product; `move` goes to an
 * address once the document on screen is left.
 */
export function EditorSurface({ address, here, go, lastOpened, createDocument, listDocuments, ...view }: {
  shared?: boolean; transport?: typeof CollaborationTransport.Service; starterMarkdown: string; openDocument: OpenDocument; provider: string | null;
  // The address the router renders, and the one in the location bar now: a document's, or null for the root.
  address: string | null; here: () => string | null;
  go: (to: string | null, replace: boolean) => void; lastOpened: () => string | null;
  createDocument: (markdown?: string) => Effect.Effect<Document, { readonly _tag: string }>;
  listDocuments: () => Effect.Effect<ReadonlyArray<DocumentSummary>, { readonly _tag: string }>;
}) {
  // The location bar can run ahead of the document on screen (Back, Forward): that one is left first, which may ask the writer.
  const [shown, setShown] = useState({ key: 0, address });
  const [announcement, setAnnouncement] = useState("");
  const [createFailed, setCreateFailed] = useState(false);
  const claimedEnter = useRef(false); // The same key can stay down across a document switch.
  // Whether the wordmark leads nowhere, as home() judges it.
  const [nowhere, setNowhere] = useState(address === null);
  const now = useRef(shown), wanted = useRef(address), exit = useRef<Leave | null>(null), stay = useRef<(() => void) | null>(null);
  const opened = useRef<string | null>(null), entry = useRef<number | null>(null);
  const parting = useRef<Left | null>(null), came = useRef<string | null>(null), choice = useRef<object | null>(null);
  const making = useRef<{ readonly markdown: string; readonly mine: object } | null>(null);
  const title = useRef(""), product = useRef("");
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
    const leaveShown = () => exit.current?.() ?? Promise.resolve(nothingLeft);
    // Navigation events, not the router's renders, drive this: a Stay that puts an address back and a quick Back must
    // both be seen, even when the router renders only the last of them.
    const settle = (to: string | null, leaving: Promise<Left | null>) => {
      wanted.current = to;
      void leaving.then(left => {
        if (wanted.current !== to) return; // The location has moved on; its own move decides.
        if (!left) {
          // Stay: the document on screen takes its title and its address back, at its own entry in the tab's history,
          // so that Back and Forward still lead where they did; a browser without the Navigation API gets a new entry.
          wanted.current = now.current.address;
          if (title.current) document.title = tabTitle(title.current);
          const at = historyIndex(), own = entry.current;
          return at === null || own === null || at === own ? go(now.current.address, false) : history.go(own - at);
        }
        left.drop?.();
        parting.current = left;
        came.current = opened.current ?? came.current;
        exit.current = stay.current = null;
        opened.current = null;
        title.current = "";
        document.title = product.current;
        setNowhere(to === null); // As home() judges it while the next document opens.
        setCreateFailed(false);
        setShown(({ key }) => ({ key: key + 1, address: to }));
      });
    };
    move.current = (to, left) => {
      go(to, false);
      settle(to, left ? Promise.resolve(left) : leaveShown());
    };
    // Each document puts back its own scroll (`places`). The browser's restoring the entry it returns to would move the
    // page while the document being left is still on screen, under any question about leaving it.
    history.scrollRestoration = "manual";
    const pop = () => {
      const to = here();
      if (to !== now.current.address) return settle(to, leaveShown());
      // Back at the document on screen before it was left: no question, and its own title. Stay's own return answers
      // nothing, so a question the writer raised since it stays up.
      if (wanted.current !== to) stay.current?.();
      wanted.current = to;
      entry.current = historyIndex();
      if (title.current) document.title = tabTitle(title.current);
    };
    // Another tab can open a document last, and so change where the wordmark leads.
    const judge = () => setNowhere(leadsNowhere(now.current.address, opened.current, lastOpened()));
    window.addEventListener("popstate", pop, true);
    window.addEventListener("storage", judge);
    return () => {
      window.removeEventListener("popstate", pop, true);
      window.removeEventListener("storage", judge);
    };
  }, [go, here, lastOpened]);

  const opens = ({ serial: key, id, address: to, title: name, leave, stay: answer }: Opened) => {
    if (key !== now.current.key) return;
    exit.current = leave ?? null;
    stay.current = answer ?? null;
    opened.current = id;
    entry.current = historyIndex();
    setNowhere(leadsNowhere(to, id, lastOpened()));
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
  // Leaves the document on screen, then goes: the address changes only once the writer has left, so a Stay keeps the
  // tab's history as it was.
  const open = (to: string | null) => {
    const from = wanted.current, mine = choice.current = {};
    void (exit.current?.() ?? Promise.resolve(nothingLeft)).then(left => {
      if (left && wanted.current === from && choice.current === mine) move.current(to, left);
    });
  };
  const home = () => {
    if (!leadsNowhere(now.current.address, opened.current, lastOpened())) open(null);
  };
  // New document goes to the one empty document when there is one, and makes it otherwise; one named in the slip is made.
  // Asked again while under way and still the latest choice, the same New document is the same request; anything else
  // takes its place.
  const create = (markdown = "") => {
    if (making.current?.markdown === markdown && choice.current === making.current.mine) return;
    const from = wanted.current, mine = choice.current = {}, still = () => wanted.current === from && choice.current === mine;
    making.current = { markdown, mine };
    if (view.shared) setCreateFailed(false);
    const blank = markdown ? Effect.succeed(null)
      : Effect.map(listDocuments(), list => list.find(isBlank)?.id ?? null).pipe(Effect.orElseSucceed(() => null));
    const target = Effect.flatMap(blank, id => id ? Effect.succeed(id) : Effect.map(createDocument(markdown), made => made.id));
    void (exit.current?.() ?? Promise.resolve(nothingLeft)).then(async left => {
      const to = left && still() ? await Effect.runPromise(Effect.result(target)) : null;
      // Permission to leave the older text does not cover edits typed while the server made the document.
      const checked = to && Result.isSuccess(to) && still() && view.shared && left?.changed?.() ? await exit.current?.() : left;
      if (making.current?.mine === mine) making.current = null;
      if (!checked || !to || !still()) return;
      if (Result.isSuccess(to)) move.current(to.success, checked);
      else if (view.shared) { setCreateFailed(true); checked.resume?.(); }
    });
  };
  const documents: Documents = { list: listDocuments, open, create, cameFrom: () => came.current };

  return <>
    <DocumentView key={shown.key} {...view} at={shown.address} urlAddress={address} serial={shown.key} home={home} nowhere={nowhere}
      documents={documents} onOpened={opens} onTitle={titles} claimedEnter={claimedEnter} createFailed={createFailed} here={here} />
    {/* Outside the manuscript and its masthead, so that it lasts from one document to the next. */}
    <p className={styles.srOnly} role="status" aria-live="polite" aria-atomic="true" data-testid="announcement">{announcement}</p>
  </>;
}
