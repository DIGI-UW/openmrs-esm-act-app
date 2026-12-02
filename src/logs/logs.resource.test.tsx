import React from 'react';
import { SWRConfig } from 'swr';
import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { openmrsFetch } from '@openmrs/esm-framework';
import { pagedResponse } from '../paged-response.test-helper';
import { fetchAllSignIns, useAllDownloads } from './logs.resource';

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
    expect(String(mockOpenmrsFetch.mock.calls[0][0])).toContain('startDate=2026-11-01');
    expect(String(mockOpenmrsFetch.mock.calls[0][0])).toContain('limit=100');
    expect(String(mockOpenmrsFetch.mock.calls[1][0])).toMatch(
      new RegExp(`^${window.location.origin}/.*actcore/download\\?.*startIndex=100`),
    );
  });

  it('refuses a log whose ACT Core does not link its pages, rather than giving its first page as the whole log', async () => {
    mockOpenmrsFetch.mockImplementation((() =>
      Promise.resolve({
        data: { results: Array.from({ length: 100 }, (_, id) => ({ id })), totalCount: 150 },
      })) as never);

    const { result } = renderHook(() => useAllDownloads({ startDate: '2026-10-01' }), {
      wrapper: ({ children }) => <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>,
    });

    await waitFor(() => expect(result.current.error?.message).toContain('Read 100 of 150 entries'));
    expect(result.current.page).toBeUndefined();
  });
});

describe('fetchAllSignIns', () => {
  it('reads the audit log module page by page until it has every event', async () => {
    const events = Array.from({ length: 150 }, (_, id) => ({ id, eventTime: '2026-11-01 10:00:00' }));
    mockOpenmrsFetch.mockImplementation(((url: string) => {
      const params = new URL(url, window.location.origin).searchParams;
      const start = Number(params.get('page')) * Number(params.get('size'));
      return Promise.resolve({
        data: { securityAuditLogs: events.slice(start, start + Number(params.get('size'))), totalLogs: events.length },
      });
    }) as never);

    const read = await fetchAllSignIns({ eventType: 'LOGIN_FAILURE' });

    expect(read.map(({ id }) => id)).toEqual(events.map(({ id }) => id));
    expect(mockOpenmrsFetch.mock.calls.map(([url]) => String(url))).toEqual([
      expect.stringMatching(/eventType=LOGIN_FAILURE&page=0&size=100$/),
      expect.stringMatching(/eventType=LOGIN_FAILURE&page=1&size=100$/),
    ]);
  });
});
