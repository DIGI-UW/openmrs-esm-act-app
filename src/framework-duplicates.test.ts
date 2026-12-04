import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const parse = (path: string, text = readFileSync(path, 'utf8')) =>
  ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);

function walk(node: ts.Node, visit: (node: ts.Node) => void) {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

/** The keys of core's own translations, read from the framework's source so a key core adds later is covered. */
function coreKeys() {
  const keys: Array<string> = [];
  walk(parse(resolve(process.cwd(), 'node_modules/@openmrs/esm-translations/src/translations.ts')), (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText() === 'coreTranslations' &&
      node.initializer &&
      ts.isObjectLiteralExpression(node.initializer)
    ) {
      node.initializer.properties.forEach((property) => property.name && keys.push(property.name.getText()));
    }
  });
  return keys;
}

/** The Carbon glyph names the styleguide also draws: `AddIcon` is Carbon's `Add`. */
function styleguideGlyphs() {
  const glyphs: Array<string> = [];
  walk(parse(resolve(process.cwd(), 'node_modules/@openmrs/esm-styleguide/src/icons/icons.tsx')), (node) => {
    if (ts.isVariableDeclaration(node) && /^[A-Z]\w*Icon$/.test(node.name.getText())) {
      glyphs.push(node.name.getText().replace(/Icon$/, ''));
    }
  });
  return glyphs;
}

/** Where a file translates one of core's keys itself, as `t('key', ...)` or `i18n.t('key', ...)`. */
function translatesCoreKeys(path: string, text: string, keys: Set<string>) {
  const found: Array<string> = [];
  walk(parse(path, text), (node) => {
    if (
      ts.isCallExpression(node) &&
      (ts.isIdentifier(node.expression) || ts.isPropertyAccessExpression(node.expression)) &&
      (ts.isIdentifier(node.expression) ? node.expression.text : node.expression.name.text) === 't' &&
      node.arguments[0] &&
      ts.isStringLiteralLike(node.arguments[0]) &&
      keys.has(node.arguments[0].text)
    ) {
      found.push(`${path}: '${node.arguments[0].text}'`);
    }
  });
  return found;
}

/** Where a file imports from Carbon's icons a glyph the styleguide also draws. */
function importsCarbonTwins(path: string, text: string, glyphs: Set<string>) {
  const found: Array<string> = [];
  walk(parse(path, text), (node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === '@carbon/react/icons' &&
      node.importClause?.namedBindings &&
      ts.isNamedImports(node.importClause.namedBindings)
    ) {
      node.importClause.namedBindings.elements
        .map((element) => (element.propertyName ?? element.name).text)
        .filter((name) => glyphs.has(name))
        .forEach((name) => found.push(`${path}: ${name}`));
    }
  });
  return found;
}

describe('what the framework already provides', () => {
  const sources = (readdirSync(resolve(process.cwd(), 'src'), { recursive: true }) as Array<string>)
    .filter((path) => /\.tsx?$/.test(path) && !/\.test(-helper)?\.tsx?$/.test(path))
    .map((path) => ({ path, text: readFileSync(resolve(process.cwd(), 'src', path), 'utf8') }));
  const keys = new Set(coreKeys());
  const glyphs = new Set(styleguideGlyphs());

  it('reads the app source, core translations and the styleguide icons', () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(keys).toContain('cancel');
    expect(keys.size).toBeGreaterThan(50);
    expect(glyphs).toContain('Add');
    expect(glyphs.size).toBeGreaterThan(50);
  });

  it("takes core's translations from getCoreTranslation", () => {
    expect(sources.flatMap(({ path, text }) => translatesCoreKeys(path, text, keys))).toEqual([]);
  });

  it('sees a core key translated by t or i18n.t, and not a key of its own', () => {
    const text = `t('cancel', 'Cancel'); i18n.t('loading'); t('actOwnKey', 'Mine'); getCoreTranslation('save');`;
    expect(translatesCoreKeys('a.tsx', text, keys)).toEqual(["a.tsx: 'cancel'", "a.tsx: 'loading'"]);
  });

  it("draws a glyph from the styleguide's icons where it has one", () => {
    expect(sources.flatMap(({ path, text }) => importsCarbonTwins(path, text, glyphs))).toEqual([]);
  });

  it('sees a Carbon import of a glyph the styleguide draws, renamed or as a type, and not one it lacks', () => {
    const text = `import { Add as Plus, type Edit, Pills } from '@carbon/react/icons';`;
    expect(importsCarbonTwins('b.tsx', text, glyphs)).toEqual(['b.tsx: Add', 'b.tsx: Edit']);
  });
});
