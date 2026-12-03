import { readFileSync, readdirSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import ts from "typescript";
import { expect, test } from "vitest";

const src = resolve("src");
const allowed: Record<string, readonly string[]> = {
  domain: ["domain"], application: ["application", "domain"],
  adapters: ["adapters", "application", "domain", "design"],
  composition: ["composition", "adapters", "application", "domain"],
  app: ["app", "composition", "application", "domain", "design", "content"], design: ["design"], content: ["content"],
};
const layerOf = (file: string) => file === join(src, "instrumentation.ts") ? "app" : relative(src, file).split(sep)[0]!;
const roots = [join(src, "composition/server.ts"), join(src, "composition/browser.ts")];
const destination = (file: string, name: string) => name.startsWith("@/") ? resolve(src, name.slice(2))
  : name.startsWith(".") || isAbsolute(name) ? resolve(dirname(file), name) : null;
// Same-group helpers are fine; a sibling cannot select a concrete implementation.
const implementations = new Set(roots.flatMap(file => ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest).statements
  .flatMap(node => ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) ? [destination(file, node.moduleSpecifier.text)] : [])));

implementations.add(join(src, "adapters/outbound/document/in-memory")); // Repository used by the shared contract suite, not a production root.

function forbiddenImports(file: string, text: string) {
  const layer = layerOf(file);
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  const violations: string[] = [];

  function check(spec: ts.Node) {
    const name = ts.isStringLiteralLike(spec) ? spec.text : undefined;
    if (name) {
      const target = destination(file, name);
      if (!target) {
        const syncLibrary = /^(?:yjs|y-protocols|@tiptap\/(?:y-tiptap|extension-collaboration(?:-caret)?))(?:\/|$)/.test(name);
        if (syncLibrary && !file.startsWith(join(src, "adapters/inbound/editor/collaboration") + sep) &&
            file !== join(src, "adapters/inbound/http/collaboration.ts")) { violations.push(`${file}: ${name}`); return; }
        if ((layer !== "domain" && layer !== "application") || name === "effect" || name.startsWith("effect/")) return;
      } else if (allowed[layer]?.includes(layerOf(target))) {
        const [kind, side, group] = relative(src, target).split(sep);
        const selectsAdapter = kind === "adapters" && (
          layer === "composition" ? !roots.includes(file)
          : implementations.has(target.replace(/\.[cm]?[jt]sx?$/, "")) || (side === "outbound" && !file.startsWith(join(src, "adapters", side, group ?? "") + sep)));
        if (!selectsAdapter) return;
      }
    }
    violations.push(`${file}: ${name ?? spec.getText(source)}`);
  }

  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) check(node.moduleSpecifier);
    } else if (ts.isExternalModuleReference(node)) {
      check(node.expression);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      check(node.argument.literal);
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === "require"))) {
      check(node.arguments[0] ?? node);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return violations;
}

const domain = resolve("src/domain");
const application = resolve("src/application");

test("the dependency rule allows inward imports and rejects cross-layer imports", () => {
  const file = join(application, "example.tsx");
  const text = `import "effect/Schema"; export * from "../domain/rules";
    import type { Adapter } from "../adapters/http"; type T = import("react").ReactNode;
    const lazy = () => import("next/server");`;
  expect(forbiddenImports(file, text)).toEqual([
    `${file}: ../adapters/http`, `${file}: react`, `${file}: next/server`,
  ]);
});

test("every outer layer rejects outward imports and the shell cannot choose an adapter", () => {
  const adapter = resolve("src/adapters/example.ts"), composition = resolve("src/composition/server.ts"), app = resolve("src/app/example.ts");
  expect(forbiddenImports(adapter, 'import "./own"; import "@/domain/model"; import "react"; export * from "../app/page"; import("@/composition/server")')).toEqual([
    `${adapter}: ../app/page`, `${adapter}: @/composition/server`,
  ]);
  expect(forbiddenImports(composition, 'export * from "@/adapters/outbound"; import "../app/page";')).toEqual([`${composition}: ../app/page`]);
  expect(forbiddenImports(adapter, 'import "./outbound/document/local-storage";')).toEqual([`${adapter}: ./outbound/document/local-storage`]);
  const extra = resolve("src/composition/extra.ts");
  expect(forbiddenImports(extra, 'import "@/adapters/outbound/suggestion/fake";')).toEqual([`${extra}: @/adapters/outbound/suggestion/fake`]);
  expect(forbiddenImports(app, 'import "@/composition/browser"; import type { X } from "@/adapters/inbound/http";')).toEqual([`${app}: @/adapters/inbound/http`]);
});

test.each([
  ["app/page.tsx", "../adapters/outbound/suggestion/fake"],
  ["adapters/inbound/http/handler.ts", "../../outbound/suggestion/fake"],
  ["adapters/inbound/editor/editor-surface.tsx", "../../outbound/document/local-storage"],
  ["adapters/outbound/suggestion/openrouter.ts", "./fake"],
  ["adapters/outbound/document/local-storage.ts", "./in-memory"],
  ["adapters/outbound/document/local-storage.ts", "../../inbound/http/handler"],
  ["adapters/inbound/editor/editor-surface.tsx", "@/adapters/inbound/http/handler"],
])("%s cannot choose %s", (name, specifier) => {
  const file = resolve(src, name!);
  expect(forbiddenImports(file, `import * as Selected from "${specifier}";`)).toEqual([`${file}: ${specifier}`]);
});

test.each(["yjs", "y-protocols/awareness", "@tiptap/y-tiptap", "@tiptap/extension-collaboration", "@tiptap/extension-collaboration-caret"])(
  "the browser imports %s only in the editor collaboration adapter", name => {
    const text = `const library = import("${name}");`;
    for (const path of ["adapters/inbound/editor/editor-surface.tsx", "composition/browser.ts", "adapters/outbound/document/local-storage.ts"]) {
      const file = join(src, path);
      expect(forbiddenImports(file, text)).toEqual([`${file}: ${name}`]);
    }
    expect(forbiddenImports(join(src, "adapters/inbound/editor/collaboration/binding.ts"), text)).toEqual([]);
  });

const sourceFile = /\.(?:[jt]sx?|[cm][jt]s)$/;

test("JavaScript helpers cannot bypass the TypeScript layer boundary", () => {
  const file = join(domain, "helper.js");
  expect(sourceFile.test(file)).toBe(true);
  expect(forbiddenImports(file, `const react = require("react");`)).toEqual([`${file}: react`]);
});

test("domain and application depend only on Effect and their own layers", () => {
  const startup = join(src, "instrumentation.ts");
  const violations = forbiddenImports(startup, readFileSync(startup, "utf8"));
  for (const layer of Object.keys(allowed)) {
    const root = join(src, layer);
    for (const name of readdirSync(root, { recursive: true, encoding: "utf8" })) {
      if (!sourceFile.test(name)) continue;
      const file = join(root, name);
      violations.push(...forbiddenImports(file, readFileSync(file, "utf8")));
    }
  }
  expect(violations).toEqual([]);
});
