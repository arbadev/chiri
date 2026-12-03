import { Effect } from "effect";
import { parseUpdateMeta } from "yjs";
import { saveMerged } from "../../../../application/documents";
import { DocumentRepository } from "../../../../application/ports/document-repository";
import { RepositoryError, RevisionConflict, StaleSuggestion } from "../../../../domain/errors";
import { Revision, type Document } from "../../../../domain/model";
import { fromDisk, Manuscript } from "./manuscript";

type Staged = ReturnType<Manuscript["stage"]>;

const unanswered = () => new RepositoryError();
const deadline = <A, E>(operation: Effect.Effect<A, E>) => operation.pipe(
  Effect.timeout(8000), Effect.catchTag("TimeoutError", () => Effect.fail(unanswered())),
);

// Apply only the stored history through the normal binding so the proposal's block range follows this read.
export function mergeStored(live: Manuscript, record: string) {
  let prior: Manuscript;
  try { prior = Manuscript.read(record); } catch { return false; }
  try { return live.merge(prior.held, fromDisk); } finally { prior.destroy(); }
}

// Never resend an unanswered Accept. Read the row; if its revision hasn't moved, a CAS of its *unchanged bytes*
// fences the missing PUT. Only one of the two can win. A refused fence or read means we still don't know.
export function saveSharedAccept(base: Document, live: Manuscript, stage: () => Staged | null,
  current: () => boolean, active: () => boolean, confirmed: (own: boolean) => void, checking: () => void) {
  return Effect.gen(function*() {
    const repo = yield* DocumentRepository;
    const read = deadline(repo.getEntry(base.id));
    let written: Document | undefined, verify: Effect.Effect<Document, RevisionConflict | RepositoryError> | undefined;
    // Only this private fork could have created its inserted characters. A deletion alone has no author in the history.
    let staged: Staged, own = false, alreadyThere = false;
    const saved = yield* saveMerged(base, {
      mergeRecord: record => mergeStored(live, record),
      snapshot: () => live.snapshot(),
      proposal() {
        const next = stage();
        if (!next) return null;
        staged = next;
        alreadyThere = live.contains(staged.update);
        own = parseUpdateMeta(staged.update).to.size !== 0;
        return staged.copy.snapshot();
      },
    }, read.pipe(Effect.mapError(unanswered)), (next, sync, prior) => Effect.gen(function*() {
      const put = (doc: Document, bytes: string) => deadline(repo.saveEntry({ ...doc, revision: Revision.make(prior.document.revision + 1) }, bytes, prior.document.revision));
      const reply = yield* Effect.result(put(next, sync));
      if (reply._tag === "Success") { written = reply.success; own ||= !alreadyThere; return; }
      if (reply.failure._tag === "RevisionConflict") return yield* Effect.fail(reply.failure);
      if (reply.failure._tag === "DocumentNotFound") return yield* Effect.fail(unanswered());
      checking();
      // Recovery runs outside saveMerged: a conflicting read is never a reason to publish the proposal again.
      verify = Effect.gen(function*() {
        for (let delay = 250; active(); delay = Math.min(4000, delay * 2)) {
          const latest = yield* Effect.result(read);
          if (!active()) break;
          if (latest._tag === "Success") {
            const { document, sync: bytes } = latest.success;
            let copy: Manuscript | undefined;
            try { copy = Manuscript.read(bytes ?? ""); } catch { /* An unreadable row cannot confirm the proposal. */ }
            try {
              if (copy?.lineage === live.lineage) {
                if (copy.contains(staged.update)) { staged.copy.merge(copy.held); return document; }
                if (document.revision !== prior.document.revision) return yield* Effect.fail(unanswered());
                if ((yield* Effect.result(put(document, bytes!)))._tag === "Success") return yield* Effect.fail(unanswered());
              } else if (copy && document.revision !== prior.document.revision) return yield* Effect.fail(new RevisionConflict());
            } finally { copy?.destroy(); }
          } else if (latest.failure._tag === "DocumentNotFound") return yield* Effect.fail(unanswered());
          yield* Effect.sleep(delay);
        }
        return yield* Effect.fail(unanswered());
      });
    }), current);
    if (verify) written = yield* verify;
    if (!active()) return yield* Effect.fail(new StaleSuggestion());
    confirmed(own);
    return written ?? saved;
  });
}
