import { Schema } from "effect";

/** One started history of a document. Two copies with different lineages were started separately and never merge. */
export const Lineage = Schema.NonEmptyString.pipe(Schema.brand("Lineage"));
export type Lineage = typeof Lineage.Type;
/** One open editor. */
export const ClientId = Schema.Int.pipe(Schema.brand("ClientId"));
export type ClientId = typeof ClientId.Type;

/** What the relay holds for a document; null when nobody has brought it there since the relay started. */
export const Held = Schema.NullOr(Schema.Struct({ lineage: Lineage, state: Schema.Uint8Array }));
export type Held = typeof Held.Type;

export type Outgoing =
  | { readonly _tag: "start"; readonly lineage: Lineage; readonly state: Uint8Array }
  | { readonly _tag: "update"; readonly lineage: Lineage; readonly update: Uint8Array }
  | { readonly _tag: "presence"; readonly update: Uint8Array };

export type Incoming =
  // Sent on every connection and reconnection, and again when somebody starts a document others are waiting for.
  | { readonly _tag: "joined"; readonly held: Held; readonly presence: ReadonlyArray<Uint8Array> }
  | { readonly _tag: "update"; readonly update: Uint8Array }
  | { readonly _tag: "presence"; readonly update: Uint8Array }
  | { readonly _tag: "left"; readonly clientId: ClientId }
  | { readonly _tag: "reconnecting" };

export class TransportUnavailable extends Schema.TaggedError<TransportUnavailable>()("TransportUnavailable", {}) {
  override readonly message = "The other writers cannot be reached.";
}
/** The relay holds another history of this document (or none yet); `held` says which. */
export class LineageMismatch extends Schema.TaggedError<LineageMismatch>()("LineageMismatch", { held: Held }) {
  override readonly message = "This copy was started separately from the shared one.";
}
