import { Effect } from "effect";
import { saveMerged } from "../../../../application/documents";
import { DocumentRepository } from "../../../../application/ports/document-repository";
import { RepositoryError, RevisionConflict, StaleSuggestion } from "../../../../domain/errors";
import { Revision, type Document } from "../../../../domain/model";
import { Manuscript } from "./manuscript";

const unanswered = () => new RepositoryError();
const deadline = <A, E>(operation: Effect.Effect<A, E>) => operation.pipe(
  Effect.timeout(8000), Effect.catchTag("TimeoutError", () => Effect.fail(unanswered())),
);

// Never resend an unanswered Accept. Read the row; if its revision hasn't moved, a CAS of its *unchanged bytes*
// fences the missing PUT. Only one of the two can win. A refused fence or read means we still don't know.
export function saveSharedAccept(base: Document, live: Manuscript, staged: ReturnType<Manuscript["stage"]>,
  current: () => boolean, active: () => boolean, confirmed: () => void, checking: () => void) {
  return Effect.gen(function*() {
    const repo = yield* DocumentRepository;
    const read = deadline(repo.getEntry(base.id));
    let written: Document | undefined;
    const saved = yield* saveMerged(base, {
      mergeRecord: record => staged.copy.mergeRecord(record) && staged.copy.merge(live.held),
      snapshot: () => staged.copy.snapshot(), confirmed,
    }, read.pipe(Effect.mapError(unanswered)), (next, sync, prior) => Effect.gen(function*() {
      const put = (doc: Document, bytes: string) => deadline(repo.saveEntry({ ...doc, revision: Revision.make(prior.document.revision + 1) }, bytes, prior.document.revision));
      const reply = yield* Effect.result(put(next, sync));
      if (reply._tag === "Success") { written = reply.success; return; }
      if (reply.failure._tag === "RevisionConflict") return yield* Effect.fail(reply.failure);
      if (reply.failure._tag === "DocumentNotFound") return yield* Effect.fail(unanswered());
      checking();
      for (let delay = 250; active(); delay = Math.min(4000, delay * 2)) {
        const latest = yield* Effect.result(read);
        if (!active()) break;
        if (latest._tag === "Success") {
          const { document, sync: bytes } = latest.success;
          let copy: Manuscript;
          try { copy = Manuscript.read(bytes ?? ""); } catch { return yield* Effect.fail(new RevisionConflict()); }
          try {
            if (copy.lineage !== live.lineage) return yield* Effect.fail(new RevisionConflict());
            if (copy.contains(staged.update)) { staged.copy.merge(copy.held); written = document; return; }
          } finally { copy.destroy(); }
          if (document.revision !== prior.document.revision) return yield* Effect.fail(unanswered());
          if ((yield* Effect.result(put(document, bytes!)))._tag === "Success") return yield* Effect.fail(unanswered());
        } else if (latest.failure._tag === "DocumentNotFound") return yield* Effect.fail(unanswered());
        yield* Effect.sleep(delay);
      }
      return yield* Effect.fail(unanswered());
    }), current);
    if (!active()) return yield* Effect.fail(new StaleSuggestion());
    return written ?? saved;
  });
}
