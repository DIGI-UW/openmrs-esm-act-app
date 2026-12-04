import { act, renderHook } from '@testing-library/react';
import { useDebounce } from '@openmrs/esm-framework';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FilterDefaults, useUrlFilters } from './url-filters';

const keys = ['clinic', 'q'] as const;
type Key = (typeof keys)[number];

describe('useUrlFilters', () => {
  let writes: Array<string>;
  let spy: { mockRestore: () => void };

  beforeEach(async () => {
    const { useDebounce: realUseDebounce } =
      await vi.importActual<typeof import('@openmrs/esm-react-utils')>('@openmrs/esm-react-utils');
    vi.mocked(useDebounce).mockImplementation(realUseDebounce);
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/page');
    writes = [];
    const replaceState = window.history.replaceState.bind(window.history);
    spy = vi.spyOn(window.history, 'replaceState').mockImplementation((state, unused, url) => {
      writes.push(String(url));
      replaceState(state, unused, url);
    });
  });

  afterEach(() => {
    spy.mockRestore();
    vi.useRealTimers();
  });

  it('writes the defaults, never All, once defaults that were pending arrive', () => {
    const { result, rerender } = renderHook(({ defaults }) => useUrlFilters<Key>(keys, defaults), {
      initialProps: { defaults: 'pending' as FilterDefaults<Key> },
    });
    act(() => vi.advanceTimersByTime(1000));
    expect(writes).toEqual([]);

    rerender({ defaults: { clinic: 'C1' } });
    act(() => vi.advanceTimersByTime(1000));

    expect(result.current[0]).toEqual({ clinic: 'C1', q: '' });
    expect(writes).toEqual(['/page?clinic=C1']);
  });

  it('writes the URL once, 300 ms after the last change', () => {
    const { result } = renderHook(() => useUrlFilters<Key>(keys));
    act(() => vi.advanceTimersByTime(1000));
    writes = [];

    act(() => result.current[1]({ q: 'a' }));
    act(() => vi.advanceTimersByTime(200));
    act(() => result.current[1]({ q: 'ab' }));
    act(() => vi.advanceTimersByTime(299));
    expect(writes).toEqual([]);

    act(() => vi.advanceTimersByTime(1));
    expect(writes).toEqual(['/page?q=ab']);
  });
});
