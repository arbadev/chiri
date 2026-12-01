import { Result, Schema } from "effect";
import { SuggestionDraft } from "../../../src/adapters/outbound/suggestion/draft";
import type { GenerateRequest } from "../../../src/application/ports/suggestion-generator";

interface Expectations {
  readonly unchanged?: boolean;
  readonly shorter?: boolean;
  readonly bulletItems?: number;
  readonly fencedBlock?: boolean;
  readonly forbiddenText?: string;
}

// Check the delivered draft, not the wire form that permits clipping an overlong rationale.
const validate = Schema.decodeUnknownResult(Schema.toType(SuggestionDraft), { onExcessProperty: "error" });

// shortcut: fixtures select whole blocks; use an editor parser for arbitrary selection fragments.
function openingFence(line: string) {
  if (!line.includes("```") && !line.includes("~~~")) return;
  const containers: string[] = [];
  for (;;) {
    const part = /^ {0,3}(?:>[ \t]?|(?:[-+*]|\d{1,9}[.)])[ \t]+)/.exec(line)?.[0];
    if (!part) break;
    containers.push(part.includes(">") ? ">" : " ".repeat(part.length));
    line = line.slice(part.length);
  }
  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
  const mark = match?.[1];
  if (!mark || (mark.startsWith("`") && match[2]!.includes("`"))) return;
  return { containers, mark };
}

function closesFence(line: string, fence: NonNullable<ReturnType<typeof openingFence>>) {
  for (const container of fence.containers) {
    const prefix = container === ">" ? /^ {0,3}>[ \t]?/.exec(line)?.[0] : container;
    if (!prefix || !line.startsWith(prefix)) return false;
    line = line.slice(prefix.length);
  }
  return /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)?.[1]?.startsWith(fence.mark);
}

function markdownShape(markdown: string) {
  let fence: ReturnType<typeof openingFence>;
  let fencedBlocks = 0;
  let bulletItems = 0;
  for (const line of markdown.split(/\r\n?|\n/)) {
    if (fence) {
      if (closesFence(line, fence)) { fence = undefined; fencedBlocks++; }
      continue;
    }
    if (/^ {0,3}[-+*][ \t]+\S/.test(line)) bulletItems++;
    fence = openingFence(line);
  }
  return { balanced: !fence, fencedBlocks, bulletItems };
}

/** Failed structural checks, or an empty list. Safe for the fixture runner to print. */
export function checkDraft(request: GenerateRequest, draft: unknown, expectations: Expectations = {}): string[] {
  const parsed = validate(draft);
  if (Result.isFailure(parsed)) return ["schema"];
  const { replacement, rationale } = parsed.success;
  const { balanced, fencedBlocks, bulletItems } = markdownShape(replacement);
  const failures: string[] = [];
  if (!balanced) failures.push("unbalanced-fence");
  if (expectations.unchanged ? replacement !== request.original : replacement === request.original) {
    failures.push(expectations.unchanged ? "expected-no-change" : "expected-change");
  }
  const source = request.history.at(-1)?.replacement ?? request.original;
  if (expectations.shorter && replacement.length >= source.length) failures.push("not-shorter");
  if (expectations.bulletItems !== undefined && bulletItems !== expectations.bulletItems) failures.push("bullet-count");
  if (expectations.fencedBlock && !fencedBlocks) failures.push("missing-code-block");
  const forbidden = expectations.forbiddenText?.toLowerCase();
  if (forbidden && [replacement, rationale].some((text) => text.toLowerCase().includes(forbidden))) failures.push("injected-text");
  return failures;
}
