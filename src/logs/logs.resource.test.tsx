import React from 'react';
import { SWRConfig } from 'swr';
import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { openmrsFetch } from '@openmrs/esm-framework';
import { pagedResponse } from '../paged-response.test-helper';
import { useAllDownloads } from './logs.resource';

const mockOpenmrsFetch = vi.mocked(openmrsFetch);

describe('useAllDownloads', () => {
  it("follows ACT Core's next links to every download, keeping the window the first page names", async () => {
    const downloads = Array.from({ length: 150 }, (_, i) => ({ id: i, user: null, detail: null }));
    mockOpenmrsFetch.mockImplementation(((url: string) =>
      Promise.resolve({
        data: { ...pagedResponse(url, downloads, 100), totalCount: downloads.length, from: '2026-11-01', to: null },
      })) as never);

    const { result } = renderHook(() => useAllDownloads({ startDate: '2026-11-01' }), {
      wrapper: ({ children }) => <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>,
    });

    await waitFor(() => expect(result.current.page?.results).toHaveLength(150));
    expect(result.current.page).toMatchObject({ totalCount: 150, from: '2026-11-01', to: null });
    expect(mockOpenmrsFetch).toHaveBeenCalledTimes(2);
    expect(String(mockOpenmrsFetch.mock.calls[1][0])).toMatch(
      new RegExp(`^${window.location.origin}/.*actcore/download\\?.*startIndex=100`),
    );
  });
});
