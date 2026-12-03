import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Where a file names the framework's private 'workspace2' store or its internal 'workspace2-close-prompt' modal as a
 * string or a template without substitutions. A name assembled from parts, such as `workspace${2}`, is not seen.
 */
function reachesIn(path: string, text: string) {
  const found: Array<string> = [];
  const visit = (node: ts.Node) => {
    if (ts.isStringLiteralLike(node) && ['workspace2', 'workspace2-close-prompt'].includes(node.text)) {
      found.push(`${path}: '${node.text}'`);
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

  it('sees the private store named in a call, a constant, a renamed or qualified call, or createGlobalStore', () => {
    const reads = [
      `const store = () => getGlobalStore<State>('workspace2', { openedWindows: [] });`,
      `getGlobalStore('workspace2', {}).setState({ openedWindows: [] });`,
      `const workspace2Store = 'workspace2'; getGlobalStore<State>(workspace2Store, {});`,
      `import { getGlobalStore as g } from '@openmrs/esm-framework'; g("workspace2");`,
      `framework.getGlobalStore(\`workspace2\`);`,
      `createGlobalStore('workspace2', { openedWindows: [] });`,
    ];
    expect(offenders(reads.map((text, i) => ({ path: `${i}.ts`, text })))).toEqual(
      reads.map((_, i) => `${i}.ts: 'workspace2'`),
    );
  });

  it('sees the internal close prompt opened by name', () => {
    const text = `showModal('workspace2-close-prompt', { size: 'sm' });`;
    expect(offenders([{ path: 'b.ts', text }])).toEqual(["b.ts: 'workspace2-close-prompt'"]);
  });
});
