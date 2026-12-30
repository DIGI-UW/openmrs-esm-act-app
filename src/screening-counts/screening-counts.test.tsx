import React from 'react';
import dayjs from 'dayjs';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openmrsFetch, showSnackbar, useSession } from '@openmrs/esm-framework';
import { signInWith } from '../access/sign-in.test-helper';
import ScreeningCounts from './screening-counts.component';
import { type Counts, type ScreeningMonth } from './screening-counts.resource';

const mockOpenmrsFetch = vi.mocked(openmrsFetch);
/** The server's month, and the one before it, which ACT Core opens on. */
let serverMonth: string;
let lastMonth: string;

/** The design's September at Akunalaber: school, community and health facility, as entered. */
const september: Counts = {
  school_screened: 412,
  school_children: 96,
  school_adolescents: 316,
  school_adults: 0,
  school_females: 231,
  school_positive: 14,
  community_screened: 138,
  community_children: 22,
  community_adolescents: 61,
  community_adults: 55,
  community_females: 80,
  community_positive: 6,
  facility_screened: 57,
  facility_children: 4,
  facility_adolescents: 19,
  facility_adults: 34,
  facility_females: 36,
  facility_positive: 5,
};
const zeros = Object.fromEntries(Object.keys(september).map((key) => [key, 0]));

const posted: Array<{ url: string; body: unknown }> = [];

/** Akunalaber, a primary care clinic, and Gulu, a cardiac one; Akunalaber's last month is entered, and a save sticks. */
type Answer = Omit<ScreeningMonth, 'currentMonth'>;

function backendAnswers(save?: (body: { counts: Counts; notes: string }) => Promise<Answer>) {
  const savedMonths = new Map<string, ScreeningMonth>();
  mockOpenmrsFetch.mockImplementation((async (url: string, init?: { method?: string; body?: unknown }) => {
    if (url.includes('/location?tag=RHD%20Community')) {
      return { data: { results: [{ uuid: 'akunalaber', display: 'Akunalaber HCIII' }], totalCount: 1 } };
    }
    if (url.includes('/location?tag=RHD%20Tertiary')) {
      return { data: { results: [{ uuid: 'gulu', display: 'Gulu RRH' }], totalCount: 1 } };
    }
    if (url.includes('/location?tag=')) {
      return { data: { results: [], totalCount: 0 } };
    }
    if (url.includes('/location/')) {
      return { data: { display: url.includes('/gulu') ? 'Gulu RRH' : 'Akunalaber HCIII' } };
    }
    const [, clinic, asked] = url.match(/clinic=([^&]+)(?:&month=(.+))?$/) ?? [];
    // As ACT Core answers: no month is its last one ended, and every answer gives its month.
    const month = asked ?? lastMonth;
    const key = `${clinic}/${month}`;
    if (init?.method === 'POST') {
      posted.push({ url, body: init.body });
      savedMonths.set(key, { ...(await save(init.body as never)), currentMonth: serverMonth });
      return { data: savedMonths.get(key) };
    }
    if (savedMonths.has(key)) {
      return { data: savedMonths.get(key) };
    }
    const entered = clinic === 'akunalaber' && month === lastMonth;
    return {
      data: {
        currentMonth: serverMonth,
        clinic,
        month,
        saved: entered,
        counts: entered ? september : zeros,
        notes: entered ? 'Two primary schools visited' : null,
      },
    };
  }) as never);
}

function renderPage() {
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <ScreeningCounts />
    </SWRConfig>,
  );
}

const rowError = () => screen.getByTestId('screening-row-error');

/** A month as O3 names it in English, which says Sept where dayjs says Sep. */
const enMonth = (month: string, options: Intl.DateTimeFormatOptions = {}) =>
  new Intl.DateTimeFormat('en-GB', { month: 'short', ...options }).format(dayjs(`${month}-01`).toDate());

const cell = (setting: string, metric: string) => screen.getByLabelText(new RegExp(`^${setting}, ${metric}$`));

describe('Screening counts', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date());
    serverMonth = dayjs().format('YYYY-MM');
    lastMonth = dayjs().subtract(1, 'month').format('YYYY-MM');
    vi.clearAllMocks();
    posted.length = 0;
    await signInWith(['App: act.screeningCounts', 'Task: act.enterScreeningCounts']);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('heads the page with the data entry pictogram', async () => {
    backendAnswers();
    renderPage();

    expect(within(screen.getByTestId('act-page-header')).getByText('DataEntryPictogram')).toBeInTheDocument();
    expect(await screen.findByDisplayValue('412')).toBeInTheDocument();
  });

  it("opens on the first clinic's last month, cardiac and primary care clinics both offered", async () => {
    backendAnswers();
    renderPage();

    expect(await screen.findByDisplayValue('412')).toBeInTheDocument();
    const clinics = within(screen.getByLabelText('Clinic')).getAllByRole('option');
    expect(clinics.map((option) => option.textContent)).toEqual(['Akunalaber HCIII', 'Gulu RRH']);
    expect(screen.getByLabelText('Month')).toHaveValue(lastMonth);
    expect(cell('Community', 'Adults 20\\+')).toHaveValue('55');
    expect(cell('Health facility', 'Positive')).toHaveValue('5');
    expect(screen.getByLabelText('Notes')).toHaveValue('Two primary schools visited');
    expect(screen.getByText("Each row's age groups add up to its screened total.")).toBeInTheDocument();
  });

  it("opens on the server's last month ended and offers months from the server's, whatever the browser's month", async () => {
    vi.setSystemTime(new Date(2027, 0, 1, 0, 30));
    serverMonth = '2026-12';
    lastMonth = '2026-11';
    backendAnswers();
    renderPage();

    expect(await screen.findByDisplayValue('412')).toBeInTheDocument();
    expect(screen.getByLabelText('Month')).toHaveValue('2026-11');
    const offered = within(screen.getByLabelText('Month'))
      .getAllByRole('option')
      .map((option) => (option as HTMLOptionElement).value);
    expect(offered.slice(0, 2)).toEqual(['2026-12', '2026-11']);
    expect(offered).toHaveLength(36);
    const asked = mockOpenmrsFetch.mock.calls
      .map(([url]) => String(url))
      .filter((url) => url.includes('/screeningcounts'));
    expect(asked.every((url) => !url.includes('month='))).toBe(true);
  });

  it('opens on the clinic the user is signed in at, and names it when the month is saved', async () => {
    const session = vi.mocked(useSession)();
    vi.mocked(useSession).mockReturnValue({
      ...session,
      sessionLocation: { uuid: 'gulu', display: 'Gulu RRH' },
    } as never);
    backendAnswers(async ({ counts, notes }) => ({ clinic: 'gulu', month: lastMonth, saved: true, counts, notes }));
    renderPage();

    await vi.waitFor(() => expect(screen.getByLabelText('Clinic')).toHaveValue('gulu'));
    await screen.findAllByDisplayValue('0');
    await userEvent.click(screen.getByRole('button', { name: /^Save / }));

    expect(posted[0].url).toMatch(/clinic=gulu&/);
    expect(showSnackbar).toHaveBeenCalledWith(
      expect.objectContaining({
        title: `Screening counts for Gulu RRH, ${enMonth(lastMonth, { year: 'numeric' })} saved`,
      }),
    );
  });

  it('says a month nobody has entered is not entered yet, rather than showing its zeros as counts', async () => {
    backendAnswers();
    renderPage();
    await screen.findByDisplayValue('412');
    expect(screen.queryByTestId('screening-not-entered')).not.toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('Clinic'), 'gulu');

    expect(await screen.findByTestId('screening-not-entered')).toHaveTextContent(
      `Not entered yet: no counts for Gulu RRH, ${enMonth(lastMonth, { year: 'numeric' })}`,
    );
  });

  it('keeps what was typed while another month is looked at', async () => {
    backendAnswers();
    renderPage();
    await screen.findByDisplayValue('412');

    await userEvent.clear(cell('School', 'Screened'));
    await userEvent.type(cell('School', 'Screened'), '9');
    await userEvent.type(screen.getByLabelText('Notes'), ', and a market');
    await userEvent.selectOptions(
      screen.getByLabelText('Month'),
      dayjs(`${serverMonth}-01`).subtract(2, 'month').format('YYYY-MM'),
    );
    expect(await screen.findAllByDisplayValue('0')).toHaveLength(18);
    await userEvent.selectOptions(screen.getByLabelText('Month'), lastMonth);

    expect(await screen.findByDisplayValue('9')).toBe(cell('School', 'Screened'));
    expect(screen.getByLabelText('Notes')).toHaveValue('Two primary schools visited, and a market');
  });

  it('loads the month again on Try again', async () => {
    backendAnswers();
    const answer = mockOpenmrsFetch.getMockImplementation();
    let failing = true;
    mockOpenmrsFetch.mockImplementation(((url: string, init?: unknown) =>
      failing && url.includes('/screeningcounts?')
        ? Promise.reject(new Error('The server did not answer'))
        : answer(url, init as never)) as never);
    renderPage();

    expect(await screen.findByText('Could not load the screening counts')).toBeInTheDocument();
    failing = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByDisplayValue('412')).toBeInTheDocument();
  });

  it('saves the month as typed, every count a number, and says so', async () => {
    backendAnswers(async ({ counts, notes }) => ({
      clinic: 'akunalaber',
      month: lastMonth,
      saved: true,
      counts,
      notes,
    }));
    renderPage();
    await screen.findByDisplayValue('412');

    await userEvent.clear(cell('School', 'Screened'));
    await userEvent.type(cell('School', 'Screened'), '0413');
    await userEvent.clear(cell('School', 'Adults 20\\+'));
    await userEvent.type(cell('School', 'Adults 20\\+'), '1');
    await userEvent.click(screen.getByRole('button', { name: `Save ${enMonth(lastMonth)}` }));

    expect(posted).toHaveLength(1);
    expect(posted[0].url).toMatch(new RegExp(`/actcore/screeningcounts\\?clinic=akunalaber&month=${lastMonth}$`));
    expect(posted[0].body).toEqual({
      counts: { ...september, school_screened: 413, school_adults: 1 },
      notes: 'Two primary schools visited',
    });
    expect(showSnackbar).toHaveBeenCalledWith(expect.objectContaining({ kind: 'success' }));
    expect(cell('School', 'Screened')).toHaveValue('413');
  });

  it('keeps a month saved while another is looked at to the month it was saved for', async () => {
    let answer: (month: Answer) => void;
    backendAnswers(() => new Promise((resolve) => (answer = resolve)));
    renderPage();
    await screen.findByDisplayValue('412');
    const twoMonthsAgo = dayjs(`${serverMonth}-01`).subtract(2, 'month').format('YYYY-MM');

    await userEvent.type(screen.getByLabelText('Notes'), ', and a market');
    await userEvent.click(screen.getByRole('button', { name: /^Save / }));
    await userEvent.selectOptions(screen.getByLabelText('Month'), twoMonthsAgo);
    await screen.findByTestId('screening-not-entered');
    await userEvent.clear(cell('School', 'Children 0-9'));
    await userEvent.type(cell('School', 'Children 0-9'), '7');
    answer({ clinic: 'akunalaber', month: lastMonth, saved: true, counts: september, notes: 'Saved' });

    await vi.waitFor(() => expect(showSnackbar).toHaveBeenCalled());
    expect(screen.getByTestId('screening-not-entered')).toBeInTheDocument();
    expect(cell('School', 'Screened')).toHaveValue('0');
    expect(cell('School', 'Children 0-9')).toHaveValue('7');
    await userEvent.selectOptions(screen.getByLabelText('Month'), lastMonth);
    expect(await screen.findByDisplayValue('Saved')).toBe(screen.getByLabelText('Notes'));
  });

  it('keeps what was typed into the month while it was being saved', async () => {
    let answer: (month: Answer) => void;
    backendAnswers(() => new Promise((resolve) => (answer = resolve)));
    renderPage();
    await screen.findByDisplayValue('412');

    await userEvent.click(screen.getByRole('button', { name: /^Save / }));
    await userEvent.type(screen.getByLabelText('Notes'), ', and a market');
    answer({ clinic: 'akunalaber', month: lastMonth, saved: true, counts: september, notes: 'Saved' });

    await vi.waitFor(() => expect(showSnackbar).toHaveBeenCalled());
    expect(screen.getByLabelText('Notes')).toHaveValue('Two primary schools visited, and a market');
  });

  it("says which row's age groups do not add up, or count more females or positives than screened, and will not save", async () => {
    backendAnswers();
    renderPage();
    await screen.findByDisplayValue('412');
    const saveButton = screen.getByRole('button', { name: /^Save / });

    await userEvent.clear(cell('Community', 'Children 0-9'));
    await userEvent.type(cell('Community', 'Children 0-9'), '21');
    expect(rowError()).toHaveTextContent('Community: The age groups add up to 137, not the 138 screened');
    expect(saveButton).toBeDisabled();

    await userEvent.clear(cell('Community', 'Children 0-9'));
    await userEvent.type(cell('Community', 'Children 0-9'), '22');
    await userEvent.clear(cell('Health facility', 'Female'));
    await userEvent.type(cell('Health facility', 'Female'), '58');
    expect(rowError()).toHaveTextContent('Health facility: Female and positive cannot be more than the 57');
    expect(saveButton).toBeDisabled();

    await userEvent.clear(cell('Health facility', 'Female'));
    await userEvent.type(cell('Health facility', 'Female'), '5.5');
    expect(rowError()).toHaveTextContent('Enter whole numbers, 0 or more');
    expect(saveButton).toBeDisabled();
  });

  it("shows ACT Core's reason when it refuses the month", async () => {
    backendAnswers(() =>
      Promise.reject({ responseBody: { error: { message: 'The school age groups add up to 1, not the 2 screened' } } }),
    );
    renderPage();
    await screen.findByDisplayValue('412');

    await userEvent.click(screen.getByRole('button', { name: /^Save / }));

    expect(await screen.findByText('The school age groups add up to 1, not the 2 screened')).toBeInTheDocument();
    expect(showSnackbar).not.toHaveBeenCalled();
  });

  it('puts the saved counts back on Cancel', async () => {
    backendAnswers();
    renderPage();
    await screen.findByDisplayValue('412');

    await userEvent.clear(cell('School', 'Screened'));
    await userEvent.type(cell('School', 'Screened'), '9');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(cell('School', 'Screened')).toHaveValue('412');
  });

  it('says the clinics could not load, rather than that there are none', async () => {
    backendAnswers();
    const answer = mockOpenmrsFetch.getMockImplementation();
    mockOpenmrsFetch.mockImplementation(((url: string, init?: unknown) =>
      url.includes('/location?tag=')
        ? Promise.reject(new Error('The server did not answer'))
        : answer(url, init as never)) as never);
    renderPage();

    expect(await screen.findByText('Could not load the clinics')).toBeInTheDocument();
    expect(screen.queryByText('There are no clinics to enter counts for.')).not.toBeInTheDocument();
  });

  it('shows no clinics message while the clinics load', async () => {
    backendAnswers();
    const answer = mockOpenmrsFetch.getMockImplementation();
    let release: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    mockOpenmrsFetch.mockImplementation((async (url: string, init?: unknown) => {
      if (url.includes('/location?tag=')) {
        await released;
      }
      return answer(url, init as never);
    }) as never);
    renderPage();

    await vi.waitFor(() => expect(mockOpenmrsFetch).toHaveBeenCalled());
    expect(screen.queryByText('There are no clinics to enter counts for.')).not.toBeInTheDocument();
    release();
    expect(await screen.findByDisplayValue('412')).toBeInTheDocument();
  });

  it('loads another month or clinic, a month not entered being zeros', async () => {
    backendAnswers();
    renderPage();
    await screen.findByDisplayValue('412');

    await userEvent.selectOptions(screen.getByLabelText('Clinic'), 'gulu');

    expect(await screen.findAllByDisplayValue('0')).toHaveLength(18);
    expect(screen.getByLabelText('Notes')).toHaveValue('');
  });

  it('shows the counts without inputs or a save to a user who may only read them', async () => {
    await signInWith(['App: act.screeningCounts']);
    backendAnswers();
    renderPage();

    expect(await screen.findByTestId('screening-school_screened')).toHaveTextContent('412');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Save / })).not.toBeInTheDocument();
    expect(screen.getByText('Two primary schools visited')).toBeInTheDocument();
    expect(screen.queryByText("Each row's age groups add up to its screened total.")).not.toBeInTheDocument();
  });

  it('offers a site administrator only the clinics on their account', async () => {
    await signInWith(['App: act.screeningCounts', 'Task: act.enterScreeningCounts', 'Edit Users']);
    const session = vi.mocked(useSession)();
    vi.mocked(useSession).mockReturnValue({
      ...session,
      user: { ...session.user, userProperties: { 'actcore.clinics': 'gulu' } },
    } as never);
    backendAnswers();
    renderPage();

    await vi.waitFor(() =>
      expect(
        within(screen.getByLabelText('Clinic'))
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual(['Gulu RRH']),
    );
  });
});
