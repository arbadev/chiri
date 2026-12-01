import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import ts from "typescript";
import { expect, test } from "vitest";

function forbiddenImports(file: string, text: string, roots: string[]) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  const violations: string[] = [];

  function check(spec: ts.Node) {
    const name = ts.isStringLiteralLike(spec) ? spec.text : undefined;
    if (name === "effect" || name?.startsWith("effect/")) return;
    if (name && /^\.{1,2}(\/|$)/.test(name)) {
      const target = resolve(dirname(file), name);
      if (roots.some((root) => target === root || target.startsWith(root + sep))) return;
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
  expect(forbiddenImports(file, text, [domain, application])).toEqual([
    `${file}: ../adapters/http`, `${file}: react`, `${file}: next/server`,
  ]);
});

const sourceFile = /\.(?:[jt]sx?|[cm][jt]s)$/;

test("JavaScript helpers cannot bypass the TypeScript layer boundary", () => {
  const file = join(domain, "helper.js");
  expect(sourceFile.test(file)).toBe(true);
  expect(forbiddenImports(file, `const react = require("react");`, [domain])).toEqual([`${file}: react`]);
});

test("domain and application depend only on Effect and their own layers", () => {
  const violations: string[] = [];
  for (const root of [domain, application]) {
    const roots = root === domain ? [domain] : [domain, application];
    for (const name of readdirSync(root, { recursive: true, encoding: "utf8" })) {
      if (!sourceFile.test(name)) continue;
      const file = join(root, name);
      violations.push(...forbiddenImports(file, readFileSync(file, "utf8"), roots));
    }
  }
  expect(violations).toEqual([]);
});
