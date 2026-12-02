import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const loopKinds = new Set([
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
]);
const pagingNames = new Set(['startIndex', 'totalCount', 'totalLogs', 'links']);
const pagingParam = /[?&](startIndex|totalCount|page)=/;

const isArrayFrom = (node: ts.Node) =>
  ts.isCallExpression(node) &&
  ts.isPropertyAccessExpression(node.expression) &&
  node.expression.getText() === 'Array.from';

const isExempt = (path: string, node: ts.Node) =>
  path === 'logs/logs.resource.ts' && ts.isFunctionDeclaration(node) && node.name?.text === 'fetchAllSignIns';

/**
 * Whether a file both repeats work and names a page of a REST list, outside the exempt sign-in pager: a loop
 * statement or an Array.from, beside a startIndex, totalCount, totalLogs or links name, or a text with a startIndex=,
 * totalCount= or page= parameter. A pager that repeats by recursion or a promise chain, or names its pages otherwise,
 * has neither and is missed.
 */
function isPager(path: string, text: string) {
  let loops = 0;
  let paging = 0;
  const visit = (node: ts.Node) => {
    if (isExempt(path, node)) {
      return;
    }
    if (loopKinds.has(node.kind) || isArrayFrom(node)) {
      loops++;
    }
    if (ts.isIdentifier(node) && pagingNames.has(node.text)) {
      paging++;
    }
    if ((ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) && pagingParam.test(node.text)) {
      paging++;
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true));
  return loops > 0 && paging > 0;
}

const pagers = (files: Array<{ path: string; text: string }>) =>
  files.filter(({ path, text }) => isPager(path, text)).map(({ path }) => path);

describe('reading every page of a list', () => {
  const sources = (readdirSync(resolve(process.cwd(), 'src'), { recursive: true }) as Array<string>)
    .filter((path) => /\.tsx?$/.test(path) && !/\.test(-helper)?\.tsx?$/.test(path))
    .map((path) => ({ path, text: readFileSync(resolve(process.cwd(), 'src', path), 'utf8') }));
  const logs = sources.find(({ path }) => path === 'logs/logs.resource.ts');

  it('scans the app source', () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(logs).toBeDefined();
  });

  it('keeps its own pager for the sign-in events alone, which the audit log module serves without links', () => {
    expect(pagers(sources)).toEqual([]);
  });

  it('sees the sign-in pager once it is not the exempt one', () => {
    const renamed = logs.text.replace('function fetchAllSignIns', 'function fetchEverySignIn');
    expect(pagers([{ path: 'logs/logs.resource.ts', text: renamed }])).toEqual(['logs/logs.resource.ts']);
  });

  it('sees a pager that follows next links', () => {
    const text = `export async function every(url) {
      const rows = [];
      for (let next = url; next; ) {
        const { data } = await openmrsFetch(next);
        rows.push(...data.results);
        next = data.links?.find((link) => link.rel === 'next')?.uri;
      }
      return rows;
    }`;
    expect(pagers([{ path: 'every.ts', text }])).toEqual(['every.ts']);
  });
});
