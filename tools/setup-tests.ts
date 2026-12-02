import '@testing-library/jest-dom/vitest';
import { useEffect, useRef } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { openmrsFetch, useOpenmrsFetchAll } from '@openmrs/esm-framework';

afterEach(cleanup);

const never = new Promise<never>(() => undefined);

// Give the real hook the mocked openmrsFetch, as the framework's openmrsFetchAll mock does.
beforeEach(() => {
  const real = vi.mocked(useOpenmrsFetchAll).getMockImplementation();
  vi.mocked(useOpenmrsFetchAll).mockImplementation((url, options = {}) => {
    const mounted = useRef(true);
    useEffect(() => {
      mounted.current = true;
      return () => {
        mounted.current = false;
      };
    }, []);
    // Keep: a page settling after a test's own SWRConfig unmounts makes the hook mutate a deleted cache.
    const fetcher = (...args: Parameters<typeof openmrsFetch>) =>
      openmrsFetch(...args).then(
        (response) => (mounted.current ? response : never),
        (error) => (mounted.current ? Promise.reject(error) : never),
      );
    return real(url, { fetcher: fetcher as never, ...options });
  });
});
