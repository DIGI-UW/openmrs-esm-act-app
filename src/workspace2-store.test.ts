import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Where a file names the framework's private 'workspace2' store in a getGlobalStore call, or its internal
 * 'workspace2-close-prompt' modal anywhere. A store name held in a variable, or a qualified or renamed getGlobalStore,
 * is not seen.
 */
function reachesIn(path: string, text: string) {
  const found: Array<string> = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      node.expression.getText() === 'getGlobalStore' &&
      ts.isStringLiteralLike(node.arguments[0]) &&
      node.arguments[0].text === 'workspace2'
    ) {
      found.push(`${path}: getGlobalStore('workspace2')`);
    }
    if (ts.isStringLiteralLike(node) && node.text === 'workspace2-close-prompt') {
      found.push(`${path}: 'workspace2-close-prompt'`);
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true));
  return found;
}

const offenders = (files: Array<{ path: string; text: string }>) =>
  files.flatMap(({ path, text }) => reachesIn(path, text));

describe("the framework's workspace system", () => {
  const sources = (readdirSync(resolve(process.cwd(), 'src'), { recursive: true }) as Array<string>)
    .filter((path) => /\.tsx?$/.test(path) && !/\.test(-helper)?\.tsx?$/.test(path))
    .map((path) => ({ path, text: readFileSync(resolve(process.cwd(), 'src', path), 'utf8') }));

  it('scans the app source', () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(sources.some(({ path }) => path === 'visits/open-form-in-chart.ts')).toBe(true);
  });

  it("never names the private 'workspace2' store or its close prompt", () => {
    expect(offenders(sources)).toEqual([]);
  });

  it('sees a read of the private store, typed or not', () => {
    const typed = `const store = () => getGlobalStore<State>('workspace2', { openedWindows: [] });`;
    const untyped = `getGlobalStore('workspace2', {}).setState({ openedWindows: [] });`;
    expect(
      offenders([
        { path: 'a.ts', text: typed },
        { path: 'b.ts', text: untyped },
      ]),
    ).toEqual(["a.ts: getGlobalStore('workspace2')", "b.ts: getGlobalStore('workspace2')"]);
  });

  it('sees the internal close prompt opened by name', () => {
    const text = `showModal('workspace2-close-prompt', { size: 'sm' });`;
    expect(offenders([{ path: 'b.ts', text }])).toEqual(["b.ts: 'workspace2-close-prompt'"]);
  });
});
