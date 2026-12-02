import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { openmrsFetch, useOpenmrsFetchAll } from '@openmrs/esm-framework';

afterEach(cleanup);

// The real hook fetches through esm-api's own openmrsFetch, which no test can mock: page it through the mocked one.
beforeEach(() => {
  const real = vi.mocked(useOpenmrsFetchAll).getMockImplementation();
  vi.mocked(useOpenmrsFetchAll).mockImplementation((url, options = {}) =>
    real(url, { fetcher: openmrsFetch as never, ...options }),
  );
});
