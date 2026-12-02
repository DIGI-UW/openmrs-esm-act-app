import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { openmrsFetch, useOpenmrsFetchAll } from '@openmrs/esm-framework';

afterEach(cleanup);

// The framework mock keeps the real hook's own openmrsFetch; give it the mocked one, as its openmrsFetchAll mock does.
beforeEach(() => {
  const real = vi.mocked(useOpenmrsFetchAll).getMockImplementation();
  vi.mocked(useOpenmrsFetchAll).mockImplementation((url, options = {}) =>
    real(url, { fetcher: openmrsFetch as never, ...options }),
  );
});
