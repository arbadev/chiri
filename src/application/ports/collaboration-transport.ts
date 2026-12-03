import { Context, type Effect, type Scope, type Stream } from "effect";
import type { ClientId, Incoming, LineageMismatch, Outgoing, TransportUnavailable } from "../../domain/collaboration";
import type { DocumentId } from "../../domain/model";

export interface CollaborationChannel {
  /** Everything the relay tells this editor, starting with `joined`. The adapter reconnects by itself. */
  readonly events: Stream.Stream<Incoming>;
  readonly send: (message: Outgoing) => Effect.Effect<void, LineageMismatch | TransportUnavailable>;
}

export class CollaborationTransport extends Context.Service<CollaborationTransport, {
  /** Opens the channel for one document; closing the scope leaves it. */
  readonly connect: (documentId: DocumentId, clientId: ClientId) => Effect.Effect<CollaborationChannel, never, Scope.Scope>;
}>()("chiri/CollaborationTransport") {}
