import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { parseReportDate, useReportDate } from './report-date';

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

describe('useReportDate', () => {
  afterEach(() => vi.useRealTimers());

  it('sends today as the moment with its offset, which the server reads on its own clock', () => {
    vi.useFakeTimers({ now: new Date('2026-12-16T20:30:00Z') });
    const { result } = renderHook(() => useReportDate());

    expect(result.current()).toBe('2026-12-16T20:30:00+00:00');
    expect(result.current('2026-12-16')).toBe('2026-12-16T20:30:00+00:00');
    expect(result.current(undefined, [12, 'month'])).toBe('2025-12-16T20:30:00+00:00');
  });

  it('sends any other day as YYYY-MM-DD, and a span back from it the same way', () => {
    vi.useFakeTimers({ now: new Date('2026-12-16T20:30:00Z') });
    const { result } = renderHook(() => useReportDate());

    expect(result.current('2026-11-30')).toBe('2026-11-30');
    expect(result.current('2026-11-30', [364, 'day'])).toBe('2025-12-01');
  });

  it('keeps the same moment across renders, so a report is not asked again for each', () => {
    vi.useFakeTimers({ now: new Date('2026-12-16T20:30:00Z') });
    const { result, rerender } = renderHook(() => useReportDate());
    const first = result.current();

    vi.setSystemTime(new Date('2026-12-16T20:31:00Z'));
    rerender();

    expect(result.current()).toBe(first);
  });
});
