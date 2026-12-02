import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { openmrsFetch, useOpenmrsFetchAll } from '@openmrs/esm-framework';

afterEach(cleanup);

// Give the real hook the mocked openmrsFetch, as the framework's openmrsFetchAll mock does.
beforeEach(() => {
  const real = vi.mocked(useOpenmrsFetchAll).getMockImplementation();
  vi.mocked(useOpenmrsFetchAll).mockImplementation((url, options = {}) =>
    real(url, { fetcher: openmrsFetch as never, ...options }),
  );
});
