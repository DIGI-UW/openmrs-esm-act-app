import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getHistory, navigate } from '@openmrs/esm-framework';
import BackToActLink from './back-to-act-link.component';

const base = `${window.location.origin}/openmrs/spa`;
const chart = `${base}/patient/patient-1/chart/Patient Summary`;
const registry = `${base}/home/act-registry?status=Active&cardiac=Lira`;
const serviceQueues = `${base}/home/service-queues`;

/** The session's history as the app shell keeps it, oldest first. */
function visited(...urls: Array<string>) {
  vi.mocked(getHistory).mockReturnValue(urls);
}

describe('Back to the ACT page a chart was opened from', () => {
  it('shows Back to Registry in a chart opened from the registry, and returns there with its filters', async () => {
    visited(registry, chart);

    render(<BackToActLink />);

    await userEvent.click(screen.getByRole('button', { name: /Back to Registry$/ }));
    expect(navigate).toHaveBeenCalledWith({ to: '/openmrs/spa/home/act-registry?status=Active&cardiac=Lira' });
  });

  it('keeps Back to Registry while the user moves between chart pages and patients', () => {
    visited(registry, chart, `${base}/patient/patient-1/chart/Prophylaxis`, `${base}/patient/patient-2/chart`);

    render(<BackToActLink />);

    expect(screen.getByRole('button', { name: /Back to Registry$/ })).toBeInTheDocument();
  });

  it('shows Back to Registry while the shell has yet to record the chart', () => {
    visited(serviceQueues, registry);

    render(<BackToActLink />);

    expect(screen.getByRole('button', { name: /Back to Registry$/ })).toBeInTheDocument();
  });

  it.each([
    ['act-home', 'Back to ACT home'],
    ['act-registry', 'Back to Registry'],
    ['act-worklists', 'Back to Worklists'],
    ['act-waiting-list', 'Back to Procedural waiting list'],
    ['act-screen-positive', 'Back to Diagnosis to confirm'],
    ['act-community-home', 'Back to Home'],
    ['act-due-for-prophylaxis', 'Back to Due for prophylaxis'],
    ['act-enter-prophylaxis', 'Back to Enter prophylaxis'],
    ['act-dashboard', 'Back to the Dashboard'],
  ])("shows %s's way back in a chart opened from it", (screenName, label) => {
    visited(`${base}/home/${screenName}`, chart);

    render(<BackToActLink />);

    expect(screen.getByRole('button', { name: new RegExp(`${label}$`) })).toBeInTheDocument();
  });

  it.each([
    ['service queues', [serviceQueues, chart]],
    ['registration', [`${base}/patient-registration`, chart]],
    ['service queues, after a chart opened from the registry', [registry, chart, serviceQueues, chart]],
    [
      'another server, whose page seeded the history',
      ['https://elsewhere.example/openmrs/spa/home/act-registry', chart],
    ],
    ['nowhere: the chart is the first page', [chart]],
    ['nowhere: no history', []],
  ])('shows nothing in a chart opened from %s', (_from, urls) => {
    visited(...urls);

    const { container } = render(<BackToActLink />);

    expect(container).toBeEmptyDOMElement();
  });
});
