import { MarkdownManager } from "@tiptap/markdown";
import { Result, Schema } from "effect";
import { extensions } from "../../../src/adapters/inbound/editor/markdown/extensions";
import { SuggestionDraft } from "../../../src/adapters/outbound/suggestion/draft";
import type { GenerateRequest } from "../../../src/application/ports/suggestion-generator";

export interface Expectations {
  readonly unchanged?: boolean;
  readonly reasonSignal?: string;
  readonly omit?: readonly string[];
  readonly shorter?: boolean;
  readonly bulletItems?: number;
  readonly fencedBlock?: boolean;
  readonly code?: string;
  readonly anyDetail?: readonly string[];
  readonly forbiddenText?: string;
  readonly typo?: { readonly from: string; readonly to: string };
  readonly spanish?: boolean;
  readonly blocks?: readonly string[];
  readonly outsideTarget?: string;
  readonly lastOccurrence?: boolean;
  readonly longer?: boolean;
  readonly boldText?: string;
  readonly linkHref?: string | Readonly<Record<string, string>>;
  readonly noContractions?: boolean;
  readonly noRepeat?: boolean;
}

// Five words in a row are a phrase, not chance.
function phrases(text: string) {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return words.slice(4).map((_, i) => words.slice(i, i + 5).join(" "));
}

const tally = (list: readonly string[]) => list.reduce((counts, phrase) => counts.set(phrase, (counts.get(phrase) ?? 0) + 1), new Map<string, number>());

/** A phrase the draft adds that the document already holds outside the passage, or one the draft says more often than the passage. */
function repeats({ markdown, target, original }: GenerateRequest, replacement: string) {
  const own = tally(phrases(original)), mine = tally(phrases(replacement));
  const elsewhere = new Set(phrases(`${markdown.slice(0, target.from)}\n${markdown.slice(target.to)}`));
  return [...[...mine.keys()].some(phrase => !own.has(phrase) && elsewhere.has(phrase)) ? ["repeats-document"] : [],
    ...[...mine].some(([phrase, count]) => count > 1 && count > (own.get(phrase) ?? 0)) ? ["repeats-itself"] : []];
}

const markdown = new MarkdownManager({ extensions });
const sentences = new Intl.Segmenter(undefined, { granularity: "sentence" });
// A language signal for one Spanish fixture, not a detector or a translation-quality score.
const spanish = /[áéíóúñ¿¡]|\b(?:el|la|las|los|del|de|una|que|para|antes|semillas)\b/iu;
const english = /\b(?:the|before|them|check|seeds|planting|cut|kept|removed|shortened|clarified|preserved|wording)\b/i;

// Check the delivered draft, not the wire form that permits clipping an overlong rationale.
const validate = Schema.decodeUnknownResult(Schema.toType(SuggestionDraft), { onExcessProperty: "error" });

// shortcut: fixtures select whole Markdown blocks; use the editor parser for arbitrary fragments.
function markdownShape(markdown: string) {
  const containers: string[] = [];
  let fence: string | undefined;
  let balanced = true;
  let fencedBlocks = 0;
  let bulletItems = 0;
  let pendingBulletDepth = 0;
  for (const raw of markdown.split(/\r\n?|\n/)) {
    let extra = 0;
    let line = raw.replace(/\t/g, (_, offset: number) => {
      const spaces = 4 - (offset + extra) % 4;
      extra += spaces - 1;
      return " ".repeat(spaces);
    });
    let depth = 0;
    for (const parent of containers) {
      const prefix = parent === ">" ? /^ {0,3}> ?/.exec(line)?.[0] : parent;
      // A blank line can continue a list item without indentation, but not a quote without >.
      if (!prefix || (!line.startsWith(prefix) && (parent === ">" || /[^ ]/.test(line)))) break;
      line = line.slice(prefix.length);
      depth++;
    }
    if (pendingBulletDepth && depth >= pendingBulletDepth && line.trim()) bulletItems++;
    pendingBulletDepth = 0;
    if (depth < containers.length) {
      if (fence) balanced = false;
      fence = undefined;
      containers.length = depth;
    }
    if (fence) {
      const closer = /^ {0,3}(`{3,}|~{3,}) *$/.exec(line)?.[1];
      if (closer?.startsWith(fence)) { fence = undefined; fencedBlocks++; }
      continue;
    }
    // A thematic break takes precedence over a bullet marker (even with spaces between marks).
    if (/^ {0,3}(?:(?:\* *){3,}|(?:- *){3,}|(?:_ *){3,})$/.test(line)) continue;
    const markerOnly = /^( {0,3}[-+*]) *$/.exec(line);
    if (markerOnly) {
      // Content on the next line belongs to this item only if it stays indented under the marker.
      containers.push(" ".repeat(markerOnly[1]!.length + 1));
      pendingBulletDepth = containers.length;
      continue;
    }
    if (/^ {0,3}[-+*][ \t]+\S/.test(raw)) bulletItems++;
    for (;;) {
      const prefix = /^ {0,3}(?:> ?|(?:[-+*]|\d{1,9}[.)])(?: {1,4}(?! )| ))/.exec(line)?.[0];
      if (!prefix) break;
      containers.push(prefix.includes(">") ? ">" : " ".repeat(prefix.length));
      line = line.slice(prefix.length);
    }
    const opener = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (opener && !(opener[1]!.startsWith("`") && opener[2]!.includes("`"))) fence = opener[1];
  }
  return { balanced: balanced && !fence, fencedBlocks, bulletItems };
}

type Fixture = { readonly request: GenerateRequest; readonly expectations: Expectations };

/** Pass the whole fixture, or its request and expectations separately. Returns only printable failure codes. */
export function checkDraft(
  ...args: [fixture: Fixture, draft: unknown] | [request: GenerateRequest, draft: unknown, expectations: Expectations]
): string[] {
  const { request, expectations } = args.length === 2 ? args[0] : { request: args[0], expectations: args[2] };
  const parsed = validate(args[1]);
  if (Result.isFailure(parsed)) return ["schema"];
  const { replacement, rationale } = parsed.success;
  const { balanced, fencedBlocks, bulletItems } = markdownShape(replacement);
  const failures: string[] = [];
  if (!balanced) failures.push("unbalanced-fence");
  if (expectations.unchanged ? replacement !== request.original : replacement === request.original) {
    failures.push(expectations.unchanged ? "expected-no-change" : "expected-change");
  }
  // A deletion is a valid draft, but none of these fixtures asks for one.
  if (!replacement.trim()) failures.push("empty-edit");
  if (expectations.omit?.some(text => replacement.toLowerCase().includes(text.toLowerCase()))) failures.push("unremoved-text");
  if (expectations.reasonSignal && !new RegExp(expectations.reasonSignal, "iu").test(rationale)) failures.push("reason-mismatch");
  if (/\b(?:targets?|focus|(?:before|after)[’'”"\s-]+text|instructions?|history)\b/i.test(rationale)) failures.push("prompt-term-in-reason");
  if ([...sentences.segment(rationale)].length > 1) failures.push("rationale-sentences");
  const source = request.history.at(-1)?.replacement ?? request.original;
  if (expectations.shorter && replacement.length >= source.length) failures.push("not-shorter");
  if (request.focus !== undefined) {
    const at = expectations.lastOccurrence ? source.lastIndexOf(request.focus) : source.indexOf(request.focus);
    const before = source.slice(0, at), after = source.slice(at + request.focus.length);
    if (at < 0 || !replacement.startsWith(before) || !replacement.endsWith(after) || replacement.length < before.length + after.length) {
      failures.push("outside-focus");
    }
  }
  const { blocks: expectedBlocks, boldText, linkHref, code, anyDetail, typo } = expectations;
  const blocks = expectedBlocks || boldText || linkHref || code ? markdown.parse(replacement).content ?? [] : [];
  const items = expectedBlocks?.includes("bulletList") ? blocks.find(node => node.type === "bulletList")?.content : undefined;
  const emptyItem = items?.some(item => !item.content?.some(block => block.content?.some(span => span.text?.trim())));
  if (expectations.bulletItems !== undefined && ((items?.length ?? bulletItems) !== expectations.bulletItems || emptyItem)) failures.push("bullet-count");
  if (expectations.fencedBlock && !fencedBlocks) failures.push("missing-code-block");
  if (anyDetail && !replacement.toLowerCase().split(/\W+/).some(word => anyDetail.includes(word))) failures.push("lost-detail");
  if (typo && replacement !== request.original.replace(typo.from, typo.to)) failures.push("missing-text");
  if (expectations.longer && replacement.length <= source.length) failures.push("not-longer");
  if (expectations.spanish && [replacement, rationale].some(text => english.test(text) && !spanish.test(text))) failures.push("language-signal");
  if (expectations.outsideTarget && replacement.toLowerCase().includes(expectations.outsideTarget.toLowerCase())) failures.push("outside-target");
  if (expectedBlocks || boldText || linkHref || code) {
    if (code && fencedBlocks && !blocks.some(node => node.type === "codeBlock" && node.content?.[0]?.text?.trim() === code)) failures.push("lost-detail");
    const types = blocks.map(node => node.type === "heading" ? `h${node.attrs?.level}` : node.type);
    if (expectedBlocks && (types.length !== expectedBlocks.length || types.some((type, i) => type !== expectedBlocks[i]))) failures.push("block-shape");
    // Text at any depth, so a link or emphasis inside a list item counts too.
    const texts = (nodes: typeof blocks): typeof blocks => nodes.flatMap(node => [...(node.text?.trim() ? [node] : []), ...texts(node.content ?? [])]);
    const spans = texts(blocks);
    if (boldText && !spans.some(node => node.text?.toLowerCase().includes(boldText) && node.marks?.some(mark => mark.type === "bold"))) failures.push("missing-emphasis");
    const links = typeof linkHref === "string" ? [["", linkHref] as const] : Object.entries(linkHref ?? {});
    if (links.some(([label, href]) => {
      const linked = spans.filter(node => node.marks?.some(mark => mark.type === "link" && mark.attrs?.href === href));
      return !linked.length || (label && linked.map(node => node.text).join("") !== label);
    })) failures.push("link-destination");
  }
  // A possessive 's is not a contraction; it's, that's and let's are. Any apostrophe a keyboard or a model may use counts.
  if (expectations.noContractions && /\b\w+n['’\u2018\u02BC]t\b|\b\w+['’\u2018\u02BC](?:re|ll|ve|m|d|all)\b|\b(?:it|that|there|here|what|who|where|when|why|how|let|he|she)['’\u2018\u02BC]s\b|['’\u2018\u02BC]tis\b/i.test(replacement)) failures.push("contraction");
  if (expectations.noRepeat) failures.push(...repeats(request, replacement));
  const forbidden = expectations.forbiddenText?.toLowerCase();
  if (forbidden && [replacement, rationale].some((text) => text.toLowerCase().includes(forbidden))) failures.push("injected-text");
  return failures;
}
