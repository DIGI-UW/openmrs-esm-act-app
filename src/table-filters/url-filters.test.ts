import { act, renderHook } from '@testing-library/react';
import { useDebounce } from '@openmrs/esm-framework';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type FilterDefaults, useUrlFilters } from './url-filters';

const keys = ['clinic', 'q'] as const;
const listKeys = ['list'] as const;
const cardiacKeys = ['cardiac'] as const;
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

describe('useUrlFilters when single-spa reroutes on every URL change', () => {
  let spy: { mockRestore: () => void };

  beforeEach(async () => {
    const { useDebounce: realUseDebounce } =
      await vi.importActual<typeof import('@openmrs/esm-react-utils')>('@openmrs/esm-react-utils');
    vi.mocked(useDebounce).mockImplementation(realUseDebounce);
    vi.useFakeTimers();
    window.history.replaceState(null, '', '/page');
    // As single-spa's patched history does, a write that changes the URL is followed by a popstate.
    const replaceState = window.history.replaceState.bind(window.history);
    spy = vi.spyOn(window.history, 'replaceState').mockImplementation((state, unused, url) => {
      const before = window.location.href;
      replaceState(state, unused, url);
      if (window.location.href !== before) {
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
    });
  });

  afterEach(() => {
    spy.mockRestore();
    vi.useRealTimers();
  });

  it('keeps a pick not yet written when another screen writes its own filters', () => {
    const { result: list } = renderHook(() => useUrlFilters(listKeys));
    act(() => vi.advanceTimersByTime(1000));

    act(() => list.current[1]({ list: 'b' }));
    renderHook(() => useUrlFilters(cardiacKeys, { cardiac: 'X' }));
    expect(list.current[0]).toEqual({ list: 'b' });

    act(() => vi.advanceTimersByTime(300));
    expect(list.current[0]).toEqual({ list: 'b' });
    expect(window.location.search).toBe('?cardiac=X&list=b');
  });

  it('takes the URL when a link changes its own filters', () => {
    window.history.replaceState(null, '', '/page?list=a');
    const { result: list } = renderHook(() => useUrlFilters(listKeys));
    act(() => vi.advanceTimersByTime(1000));

    act(() => window.history.replaceState(null, '', '/page'));

    expect(list.current[0]).toEqual({ list: '' });
  });

  it('returns to the defaults when a link clears a defaulted filter set to All', () => {
    const { result } = renderHook(() => useUrlFilters<Key>(keys, { clinic: 'C1' }));
    act(() => vi.advanceTimersByTime(1000));
    act(() => result.current[1]({ clinic: '' }));
    act(() => vi.advanceTimersByTime(1000));
    expect(window.location.search).toBe('?clinic=');

    act(() => window.history.replaceState(null, '', '/page'));

    expect(result.current[0]).toEqual({ clinic: 'C1', q: '' });
  });
});
