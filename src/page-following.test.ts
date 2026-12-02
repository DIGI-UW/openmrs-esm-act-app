import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('reading every page of a list', () => {
  const sources = (readdirSync(resolve(process.cwd(), 'src'), { recursive: true }) as Array<string>)
    .filter((path) => /\.tsx?$/.test(path) && !/\.test(-helper)?\.tsx?$/.test(path))
    .map((path) => ({ path, text: readFileSync(resolve(process.cwd(), 'src', path), 'utf8') }));

  it('scans the app source', () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(sources.map(({ path }) => path)).toContain('logs/logs.resource.ts');
  });

  it('keeps its own pager for the sign-in events alone, which the audit log module serves without links', () => {
    expect(
      sources
        .filter(({ text }) => /\bfetchAllSignIns\b/.test(text))
        .map(({ path }) => path)
        .sort(),
    ).toEqual(['logs/logs.resource.ts', 'logs/sign-ins-tab.component.tsx']);
  });
});
