import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname);
const sources = (dir: string): Array<string> =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sources(join(dir, entry.name))
      : /\.tsx?$/.test(entry.name) && !/\.test(-helper)?\.tsx?$/.test(entry.name)
        ? [join(dir, entry.name)]
        : [],
  );

describe('reading every page of a list', () => {
  const files = sources(root).map((file) => ({ file: relative(root, file), text: readFileSync(file, 'utf8') }));

  it('scans the app source', () => {
    expect(files.length).toBeGreaterThan(100);
    expect(files.map(({ file }) => file)).toContain('logs/logs.resource.ts');
  });

  it('keeps its own pager for the sign-in events alone, which the audit log module serves without links', () => {
    expect(
      files
        .filter(({ text }) => /\bfetchAllLogs\b/.test(text))
        .map(({ file }) => file)
        .sort(),
    ).toEqual(['logs/logs.resource.ts', 'logs/sign-ins-tab.component.tsx']);
  });
});
