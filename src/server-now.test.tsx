import React from 'react';
import { SWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { openmrsFetch } from '@openmrs/esm-framework';
import { useServerToday } from './server-now';
import { browserDayBehindServer, readsServerToday, serverNowBundle } from './server-now.test-helper';

const freshCache = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>{children}</SWRConfig>
);

describe('useServerToday', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives the server's today, from a count of the locations, once read", async () => {
    const serverNow = browserDayBehindServer();
    vi.mocked(openmrsFetch).mockImplementation((async (url: string) =>
      readsServerToday(url) ? serverNowBundle(serverNow) : Promise.reject(new Error(url))) as never);

    const { result } = renderHook(() => useServerToday(), { wrapper: freshCache });

    expect(result.current).toEqual({ now: expect.any(String), today: '2026-12-13', isLoading: true });
    await waitFor(() => expect(result.current).toEqual({ now: serverNow, today: '2026-12-14', isLoading: false }));
    expect(openmrsFetch).toHaveBeenCalledWith('/ws/fhir2/R4/Location?_summary=count');
  });

  it("settles on the browser's today at the first failure, without trying again", async () => {
    browserDayBehindServer();
    vi.mocked(openmrsFetch).mockRejectedValue(new Error('Network error'));
    const retrying = ({ children }: { children: React.ReactNode }) => (
      <SWRConfig value={{ provider: () => new Map(), errorRetryInterval: 10 }}>{children}</SWRConfig>
    );

    const { result } = renderHook(() => useServerToday(), { wrapper: retrying });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(result.current).toMatchObject({ today: '2026-12-13', isLoading: false });
    expect(openmrsFetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the browser's today when the server's cannot be read", async () => {
    browserDayBehindServer();
    vi.mocked(openmrsFetch).mockRejectedValue(new Error('Network error'));

    const { result } = renderHook(() => useServerToday(), { wrapper: freshCache });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.today).toBe('2026-12-13');
  });
});
