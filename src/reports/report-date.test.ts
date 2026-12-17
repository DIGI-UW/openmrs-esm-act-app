import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseReportDate, reportDateParam, resolveReportDate } from './report-date';

describe('parseReportDate', () => {
  it('reads an ISO string as its calendar day, whatever its offset', () => {
    expect(parseReportDate('2026-10-15T00:00:00.000+0000')).toEqual(new Date(2026, 9, 15));
    expect(parseReportDate('2026-10-15T23:00:00.000-0500')).toEqual(new Date(2026, 9, 15));
  });

  it('reads a Java-style array, whose month is 1-based', () => {
    expect(parseReportDate([2026, 5, 1, 9, 0])).toEqual(new Date(2026, 4, 1));
  });

  it('gives null for an empty or unreadable value', () => {
    expect(parseReportDate(null)).toBeNull();
    expect(parseReportDate('soon')).toBeNull();
  });
});

describe('reportDateParam', () => {
  afterEach(() => vi.useRealTimers());

  it('gives today, and a span back from it, as a token for the moment of the request', () => {
    vi.useFakeTimers({ now: new Date('2026-12-16T20:30:00Z') });

    expect(reportDateParam()).toBe('now');
    expect(reportDateParam('2026-12-16')).toBe('now');
    expect(reportDateParam(undefined, [12, 'month'])).toBe('now-12-month');
  });

  it('gives any other day as YYYY-MM-DD, and a span back from it the same way', () => {
    vi.useFakeTimers({ now: new Date('2026-12-16T20:30:00Z') });

    expect(reportDateParam('2026-11-30')).toBe('2026-11-30');
    expect(reportDateParam('2026-11-30', [364, 'day'])).toBe('2025-12-01');
  });
});

describe('resolveReportDate', () => {
  afterEach(() => vi.useRealTimers());

  it("sends a token as the current moment, or the span before it, with the browser's offset", () => {
    vi.useFakeTimers({ now: new Date('2026-12-16T20:30:00Z') });

    expect(resolveReportDate('now')).toBe('2026-12-16T20:30:00+00:00');
    expect(resolveReportDate('now-12-month')).toBe('2025-12-16T20:30:00+00:00');
    expect(resolveReportDate('now-6-day')).toBe('2026-12-10T20:30:00+00:00');
  });

  it('sends a day as it is', () => {
    expect(resolveReportDate('2026-11-30')).toBe('2026-11-30');
    expect(resolveReportDate('nowhere')).toBe('nowhere');
  });
});
