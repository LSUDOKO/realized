import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import { expect, it } from "vitest";

/**
 * A hackathon rule: the card is called a "virtual card" everywhere in the
 * product. This reads every text in the source that a person could see.
 */
const files = ["src/app", "src/ui", "src/server", "src/adapters"].flatMap(
  (dir) =>
    readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => `${dir}/${name}`),
);

const NOT_COPY =
  /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH|JOIN|CREATE)\b|^[a-z0-9_./:?=&@…-]*$/;

function texts(file: string): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isLiteralTypeNode(node)) return;
    // A plain Error is for the log. What people read is an AppError.
    if (
      ts.isNewExpression(node) &&
      /^(Range|Type)?Error$/.test(node.expression.getText())
    )
      return;
    if (ts.isTemplateExpression(node)) {
      found.push(
        [node.head, ...node.templateSpans.map((s) => s.literal)]
          .map((part) => part.text)
          .join("…"),
      );
    } else if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) {
      found.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(
    ts.createSourceFile(
      file,
      readFileSync(file, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    ),
  );
  return found
    .filter((text) => !NOT_COPY.test(text))
    .map((text) => text.replace(/\s+/g, " ").trim());
}

it('says "virtual card" wherever it says card', () => {
  const wrong = files.flatMap((file) =>
    texts(file)
      .filter((text) => /(?<!virtual )\bcards?\b(?! API|s API)/i.test(text))
      .map((text) => `${file}: ${text}`),
  );
  expect(wrong).toEqual([]);
});
