import React from 'react';
import dayjs from 'dayjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SWRConfig, useSWRConfig } from 'swr';
import { DashboardExtension, getDefaultsFromConfigSchema, openmrsFetch, useSession } from '@openmrs/esm-framework';
import { type Config, configSchema } from '../config-schema';
import { homePrivilege, signInWith } from '../access/sign-in.test-helper';
import { type ClinicLimit, useClinicLimit } from '../clinic-limit';
import { useReportDataset } from '../reports/report-dataset.resource';
import Reports from './reports.component';
import FacilityReports from './facility-reports.component';
import FacilityReportsDashboardLink from './facility-reports-dashboard-link.component';

vi.mock('../reports/report-dataset.resource', () => ({ useReportDataset: vi.fn() }));
vi.mock('../clinic-limit', () => ({ useClinicLimit: vi.fn() }));
vi.mock('@openmrs/esm-framework', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  DashboardExtension: vi.fn(() => null),
}));

const rows = [
  {
    facility: 'Akunalaber HCIII',
    facility_uuid: 'akunalaber',
    active_patients: 12,
    due_this_week: 3,
    overdue: 2,
    bpg_on_time: 8,
    bpg_timed: 10,
    adherence: 91,
    data_tag: 'Complete',
  },
  {
    facility: 'Anyeke HCIV',
    facility_uuid: 'anyeke',
    active_patients: 5,
    due_this_week: 1,
    overdue: 4,
    bpg_on_time: 1,
    bpg_timed: 2,
    adherence: 78,
    data_tag: 'Review',
  },
  {
    facility: 'No primary care clinic',
    facility_uuid: null,
    active_patients: 1,
    due_this_week: 0,
    overdue: 0,
    bpg_on_time: 0,
    bpg_timed: 0,
    adherence: null,
    data_tag: 'Duplicates',
  },
];

async function atLocation(tags: Array<string> | null, privileges = ['App: act.reports']) {
  await signInWith(privileges);
  const session = vi.mocked(useSession)();
  vi.mocked(useSession).mockReturnValue({
    ...session,
    sessionLocation: tags ? { uuid: 'session-location', display: 'Gulu RRH' } : undefined,
  } as never);
  vi.mocked(openmrsFetch).mockImplementation(((url: string) =>
    Promise.resolve({
      data: url.includes('/location?tag=RHD%20Tertiary')
        ? { results: [{ uuid: 'session-location', display: 'Gulu RRH' }], totalCount: 1 }
        : url.includes('/location?tag=RHD%20Community')
          ? { results: [{ uuid: 'acimi', display: 'Acimi HCIII' }], totalCount: 1 }
          : url.includes('/location?tag=')
            ? { results: [], totalCount: 0 }
            : { tags: (tags ?? []).map((display) => ({ display })) },
    })) as never);
}

const cascadeRows = [
  { step: 'Active', patients: 18 },
  { step: 'Prescribed', patients: 15 },
  { step: 'Initiated', patients: 11 },
  { step: 'Covered today', patients: 9 },
  { step: 'Adherent (80%+)', patients: 4 },
];

/** The server's today the mocked reports answer with; the browser's day unless a test sets it. */
let serverToday: string | undefined;

function dataset(value: Partial<ReturnType<typeof useReportDataset>> = {}) {
  const { careCascade, programmeReport } = getDefaultsFromConfigSchema(configSchema) as Config;
  vi.mocked(useReportDataset).mockImplementation((report) => ({
    columns: [],
    rows: report === careCascade.report ? cascadeRows : report === programmeReport.report ? rows : [],
    today: serverToday ?? dayjs().format('YYYY-MM-DD'),
    isLoading: false,
    error: undefined,
    mutate: vi.fn(),
    ...value,
  }));
}

function renderPage(Page: React.ComponentType = Reports) {
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <Page />
    </SWRConfig>,
  );
}

const limitTo = (limit: ClinicLimit) => vi.mocked(useClinicLimit).mockReturnValue(limit);
const reportCalls = (report: string) => vi.mocked(useReportDataset).mock.calls.filter(([uuid]) => uuid === report);
const programmeUuid = () => (getDefaultsFromConfigSchema(configSchema) as Config).programmeReport.report;
const cascadeUuid = () => (getDefaultsFromConfigSchema(configSchema) as Config).careCascade.report;
const lastParams = () => reportCalls(programmeUuid()).at(-1)[1];
const tile = (label: string) => screen.getAllByTestId('report-tile').find((t) => t.textContent.startsWith(label));

describe('Reports', () => {
  beforeEach(() => {
    vi.mocked(useReportDataset).mockReset();
    serverToday = undefined;
    dataset();
    limitTo({ status: 'none' });
    window.getOpenmrsSpaBase = () => '/openmrs/spa/';
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("totals the facilities' rows in the tiles, the on-time rate over the period's timed injections", async () => {
    vi.useFakeTimers({ now: new Date('2026-09-15T09:00:00Z'), toFake: ['Date'] });
    await atLocation(['RHD Tertiary']);

    renderPage();

    await waitFor(() => expect(tile('Active patients')).toHaveTextContent('Active patients18'));
    expect(tile('Prophylaxis due this week')).toHaveTextContent('4');
    expect(tile('Prophylaxis due this week')).toHaveTextContent('Next dose due within 7 days');
    expect(tile('Overdue')).toHaveTextContent('6');
    // 9 of 12 timed injections on time.
    expect(tile('BPG on-time rate')).toHaveTextContent('75%Sept 2026');
  });

  it('shows no rate when no injection in the period was timed', async () => {
    await atLocation(['RHD Tertiary']);
    dataset({ rows: [{ ...rows[2] }] });

    renderPage();

    await waitFor(() => expect(tile('BPG on-time rate')).toHaveTextContent('BPG on-time rate–'));
  });

  it("draws the care cascade as ACT home does, today's steps at the clinic the report is for", async () => {
    await atLocation(['RHD Community']);

    renderPage();

    const steps = await screen.findAllByTestId('cascade-step');
    expect(steps.map((step) => step.textContent)).toEqual([
      'active18',
      'prescribed15',
      'initiated11',
      'coveredToday9',
      'adherentEightyPercent4',
    ]);
    expect(screen.getByRole('heading', { name: 'Care cascade' })).toBeInTheDocument();
    expect(reportCalls(cascadeUuid()).at(-1)[1]).toEqual({
      primaryCareClinic: 'session-location',
    });
  });

  it('counts the cascade at the clinic the page is for, and does not link to itself', async () => {
    await atLocation(['RHD Tertiary']);

    renderPage();
    await screen.findAllByTestId('cascade-step');

    expect(reportCalls(cascadeUuid()).at(-1)[1]).toEqual({
      cardiacClinic: 'session-location',
    });
    expect(screen.queryByRole('link', { name: /Report/ })).not.toBeInTheDocument();
  });

  it('lists the reports that open as a table, linked by the id the report page reads, on Reports only', async () => {
    await atLocation(['RHD Tertiary']);

    renderPage();

    const link = await screen.findByRole('link', { name: /^Visits/ });
    expect(link).toHaveAttribute('href', expect.stringContaining('/home/act-report?report=visits'));
    expect(
      within(link).getByText('Each RHD clinic visit in a period, with its encounters and the patient.'),
    ).toBeVisible();
    expect(within(link).getByText('Opens as a table · Download CSV')).toBeVisible();
    expect(screen.getByRole('link', { name: /^Encounters/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^INR monitoring/ })).toBeInTheDocument();
    expect(screen.queryByText(/these tables show/i)).not.toBeInTheDocument();
  });

  it.each([
    [
      ['acimi', 'lira'],
      ['Acimi HCIII', 'Lira HCIII'],
      "These tables show your clinics' rows: Acimi HCIII, Lira HCIII.",
    ],
    [[], [], 'Your account holds no clinic, so these tables show no rows.'],
    [['acimi'], [], 'Your clinics could not be read, so these tables show no rows.'],
  ])('tells a limited administrator with clinics %j whose rows the reports hold', async (uuids, names, line) => {
    await atLocation(['RHD Tertiary']);
    limitTo({ status: 'ready', uuids, names });

    renderPage();

    expect(await screen.findByText(line)).toBeInTheDocument();
  });

  it('offers no report list on Facility reports', async () => {
    await atLocation(['RHD Community'], ['App: act.reports']);

    renderPage(FacilityReports);

    await waitFor(() => expect(tile('Active patients')).toHaveTextContent('Active patients18'));
    expect(screen.queryByRole('heading', { name: 'All reports' })).not.toBeInTheDocument();
  });

  it('leaves the care cascade off Facility reports', async () => {
    await atLocation(['RHD Community'], ['App: act.reports']);

    renderPage(FacilityReports);

    await waitFor(() => expect(tile('Active patients')).toHaveTextContent('Active patients18'));
    expect(screen.queryByRole('heading', { name: 'Care cascade' })).not.toBeInTheDocument();
    expect(reportCalls(cascadeUuid())).toHaveLength(0);
  });

  it("sends a limited administrator's clinics with the programme report, as the server holds the rows to them", async () => {
    await atLocation(['Visit Location']);
    limitTo({ status: 'ready', uuids: ['gulu', 'acimi'], names: ['Gulu RRH', 'Acimi HCIII'] });

    renderPage();

    await waitFor(() => expect(lastParams()).toEqual(expect.objectContaining({ clinics: 'gulu,acimi' })));
  });

  it('evaluates no programme report for a limited administrator whose account holds no clinic', async () => {
    await atLocation(['Visit Location']);
    limitTo({ status: 'ready', uuids: [], names: [] });

    renderPage();

    await waitFor(() => expect(tile('Active patients')).toHaveTextContent('Active patients0'));
    expect(reportCalls(programmeUuid())).toHaveLength(0);
  });

  it.each([
    ['at every clinic', ['Visit Location'], ['gulu', 'acimi'], {}],
    ['at a clinic that is not theirs', ['RHD Community'], ['acimi'], { primaryCareClinic: 'session-location' }],
    ['at their own clinic', ['RHD Community'], ['session-location'], { primaryCareClinic: 'session-location' }],
  ])(
    'draws the care cascade for a limited administrator %s, over their clinics only',
    async (_, tags, uuids, scope) => {
      await atLocation(tags);
      limitTo({ status: 'ready', uuids, names: uuids });

      renderPage();

      await screen.findAllByTestId('cascade-step');
      expect(reportCalls(cascadeUuid()).at(-1)[1]).toEqual({
        ...scope,
        clinics: uuids.join(','),
      });
    },
  );

  it.each([
    ['at every clinic', ['Visit Location']],
    ['at a clinic', ['RHD Community']],
  ])('evaluates no care cascade for a limited administrator whose account holds no clinic, %s', async (_, tags) => {
    await atLocation(tags);
    limitTo({ status: 'ready', uuids: [], names: [] });

    renderPage();

    await waitFor(() => expect(tile('Active patients')).toHaveTextContent('Active patients0'));
    expect(screen.getByText('No care cascade data')).toBeInTheDocument();
    expect(screen.queryByTestId('cascade-loading')).not.toBeInTheDocument();
    expect(reportCalls(cascadeUuid())).toHaveLength(0);
  });

  it("sends the care cascade nothing for a user who is not limited, so it counts to the server's today", async () => {
    await atLocation(['Visit Location']);

    renderPage();

    await screen.findAllByTestId('cascade-step');
    expect(reportCalls(cascadeUuid()).at(-1)[1]).toEqual({});
  });

  it("counts the care cascade over a limited administrator's clinics at the clinics they choose", async () => {
    await atLocation(['RHD Tertiary']);
    limitTo({ status: 'ready', uuids: ['acimi'], names: ['Acimi HCIII'] });

    renderPage();

    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Primary care clinic' }), 'acimi');

    await waitFor(() => expect(reportCalls(cascadeUuid()).at(-1)[1]).toHaveProperty('primaryCareClinic', 'acimi'));
    expect(reportCalls(cascadeUuid()).at(-1)[1]).toEqual({
      cardiacClinic: 'session-location',
      primaryCareClinic: 'acimi',
      clinics: 'acimi',
    });
  });

  it('draws the care cascade loading, with nothing evaluated, while the limit is pending', async () => {
    await atLocation(['RHD Community']);
    limitTo({ status: 'pending' });

    renderPage();

    // Wait for the scope, so a skeleton can only mean the limit is still pending.
    await screen.findByRole('combobox', { name: 'Cardiac clinic' });
    expect(reportCalls(programmeUuid())).toHaveLength(0);
    // The tiles wait for the limit rather than reading 0.
    expect(tile('Active patients')).toHaveTextContent(/^Active patients$/);
    expect(screen.getByTestId('cascade-loading')).toBeInTheDocument();
    expect(reportCalls(cascadeUuid())).toHaveLength(0);
  });

  it('says what a facility row is: a primary care clinic, with its patients, adherence and data status', async () => {
    await atLocation(['RHD Tertiary']);

    renderPage();

    expect(
      await screen.findByText(/Each patient's primary care clinic: active patients, mean adherence and data status/),
    ).toBeInTheDocument();
  });

  it('lists each facility with its active patients, adherence and data tag', async () => {
    await atLocation(['RHD Tertiary']);

    renderPage();

    const table = await screen.findByRole('table');
    expect(
      within(table)
        .getAllByRole('row')
        .map((row) =>
          within(row)
            .queryAllByRole('cell')
            .map((cell) => cell.textContent),
        ),
    ).toEqual([
      [],
      ['Akunalaber HCIII', '12 active', '91%', 'Complete'],
      ['Anyeke HCIV', '5 active', '78%', 'Review'],
      ['No primary care clinic', '1 active', '', 'Duplicates'],
    ]);
  });

  it.each([
    [['RHD Tertiary'], { cardiacClinic: 'session-location' }],
    [['RHD Community'], { primaryCareClinic: 'session-location' }],
    [['Visit Location'], {}],
  ])('at a location tagged %j, scopes the report to %j', async (tags, scope) => {
    await atLocation(tags);

    renderPage();

    await waitFor(() => expect(reportCalls(programmeUuid()).length).toBeGreaterThan(0));
    expect(lastParams()).toEqual(scope);
  });

  it("runs the report over the server's month with no dates, then over the quarter chosen as plain dates", async () => {
    serverToday = '2026-11-20';
    await atLocation(['RHD Tertiary']);
    renderPage();
    await screen.findByRole('combobox', { name: 'Period' });
    expect(lastParams()).toEqual({ cardiacClinic: 'session-location' });

    await userEvent.click(screen.getByRole('tab', { name: 'Quarter' }));
    const quarters = screen.getByRole('combobox', { name: 'Period' });
    expect(lastParams()).toEqual({ startDate: '2026-10-01', endDate: '2026-12-31', cardiacClinic: 'session-location' });
    await userEvent.selectOptions(quarters, within(quarters).getAllByRole('option')[1]);

    expect(lastParams()).toEqual({ startDate: '2026-07-01', endDate: '2026-09-30', cardiacClinic: 'session-location' });
  });

  it.each([
    ['ahead of', new Date(2026, 9, 1, 0, 30), '2026-09-30', 'Sept 2026', 'Aug 2026'],
    ['behind', new Date(2026, 8, 30, 23, 30), '2026-10-01', 'Oct 2026', 'Sept 2026'],
  ])(
    "offers the server's month first when the browser's clock is %s it across a month's end",
    async (_, browser, server, first, second) => {
      vi.useFakeTimers({ now: browser, toFake: ['Date'] });
      serverToday = server;
      await atLocation(['RHD Tertiary']);

      renderPage();

      const months = await screen.findByRole('combobox', { name: 'Period' });
      expect(
        within(months)
          .getAllByRole('option')
          .map((option) => option.textContent)
          .slice(0, 2),
      ).toEqual([first, second]);
      expect(tile('BPG on-time rate')).toHaveTextContent(first);
      expect(lastParams()).toEqual({ cardiacClinic: 'session-location' });
    },
  );

  it('says so when the report cannot be loaded', async () => {
    await atLocation(['RHD Tertiary']);
    dataset({ rows: [], error: new Error('boom') });

    renderPage();

    expect(await screen.findByText('Could not load the report')).toBeInTheDocument();
  });

  it.each([
    ['the report cannot be loaded', () => dataset({ rows: [], error: new Error('boom'), today: undefined })],
    [
      'a limited administrator holds no clinic, so nothing is asked',
      () => {
        limitTo({ status: 'ready', uuids: [], names: [] });
        dataset({ today: undefined });
      },
    ],
  ])("still offers the periods, from the browser's month, when %s", async (_, given) => {
    vi.useFakeTimers({ now: new Date(2026, 10, 20, 12), toFake: ['Date'] });
    await atLocation(['RHD Tertiary']);
    given();

    renderPage();

    const months = await screen.findByRole('combobox', { name: 'Period' });
    expect(within(months).getAllByRole('option')[0]).toHaveTextContent('Nov 2026');
  });

  it('still lists the reports that open as a table when the programme report cannot be loaded', async () => {
    await atLocation(['RHD Tertiary']);
    dataset({ rows: [], error: new Error('boom') });

    renderPage();

    expect(await screen.findByText('Could not load the report')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Visits/ })).toBeInTheDocument();
  });

  it("lets the clinic be changed, starting at the session location's, as ACT 2.0's dashboard did", async () => {
    await atLocation(['RHD Tertiary']);
    renderPage();

    const cardiac = await screen.findByRole('combobox', { name: 'Cardiac clinic' });
    await waitFor(() => expect(cardiac).toHaveValue('session-location'));
    expect(screen.getByRole('combobox', { name: 'Primary care clinic' })).toHaveValue('');

    await userEvent.selectOptions(cardiac, '');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Primary care clinic' }), 'acimi');

    expect(lastParams()).not.toHaveProperty('cardiacClinic');
    expect(lastParams()).toHaveProperty('primaryCareClinic', 'acimi');
  });

  it('keeps Facility reports at the session location, with no clinic filters', async () => {
    await atLocation(['RHD Community'], ['App: act.dataClerk']);

    renderPage(FacilityReports);

    await waitFor(() => expect(lastParams()).toHaveProperty('primaryCareClinic', 'session-location'));
    expect(screen.queryByRole('combobox', { name: 'Cardiac clinic' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Primary care clinic' })).not.toBeInTheDocument();
  });

  it("keeps Facility reports at a location that is no RHD clinic, so it never shows other clinics' numbers", async () => {
    await atLocation(['Visit Location'], ['App: act.dataClerk']);

    renderPage(FacilityReports);

    await waitFor(() =>
      expect(lastParams()).toEqual({
        primaryCareClinic: 'session-location',
      }),
    );
  });

  it('with no session location, starts Reports at every clinic and gives Facility reports none', async () => {
    await atLocation(null, ['App: act.reports', 'App: act.dataClerk']);

    const { unmount } = renderPage();
    await waitFor(() => expect(lastParams()).toEqual({}));
    unmount();
    vi.mocked(useReportDataset).mockClear();

    renderPage(FacilityReports);

    expect(await screen.findByText('Could not load the report')).toBeInTheDocument();
    expect(vi.mocked(useReportDataset).mock.calls.every(([report]) => report === null)).toBe(true);
  });

  it("keeps the session location's clinic when a later lookup of it fails", async () => {
    await atLocation(['RHD Community'], ['App: act.dataClerk']);
    let revalidate: ReturnType<typeof useSWRConfig>['mutate'];
    function Revalidator() {
      revalidate = useSWRConfig().mutate;
      return null;
    }
    render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <FacilityReports />
        <Revalidator />
      </SWRConfig>,
    );
    await waitFor(() => expect(lastParams()).toHaveProperty('primaryCareClinic', 'session-location'));

    vi.mocked(openmrsFetch).mockRejectedValue(new Error('timeout'));
    await act(() => revalidate(() => true));

    expect(screen.queryByText('Could not load the report')).not.toBeInTheDocument();
    expect(lastParams()).toHaveProperty('primaryCareClinic', 'session-location');
  });

  it.each([
    ['Reports', Reports],
    ['Facility reports', FacilityReports],
  ])("%s says so, and runs no report, when the session location's clinic cannot be looked up", async (_, Page) => {
    await atLocation(['RHD Community'], ['App: act.reports', 'App: act.dataClerk']);
    vi.mocked(openmrsFetch).mockRejectedValue(new Error('timeout'));

    renderPage(Page);

    expect(await screen.findByText('Could not load the report')).toBeInTheDocument();
    expect(vi.mocked(useReportDataset).mock.calls.every(([report]) => report === null)).toBe(true);
  });

  it("names the session's clinic in its filter while the clinic list loads, rather than All", async () => {
    await atLocation(['RHD Tertiary']);
    const tagsOnly = vi.mocked(openmrsFetch).getMockImplementation();
    vi.mocked(openmrsFetch).mockImplementation(((url: string) =>
      url.includes('/location?tag=') ? new Promise(() => undefined) : tagsOnly(url)) as never);

    renderPage();

    const cardiac = await screen.findByRole('combobox', { name: 'Cardiac clinic' });
    expect(cardiac).toHaveValue('session-location');
    expect(within(cardiac).getByRole('option', { selected: true })).toHaveTextContent('Gulu RRH');
  });

  it('is the same page as Facility reports, under its own title', async () => {
    await atLocation(['RHD Community'], ['App: act.dataClerk']);

    renderPage(FacilityReports);

    expect(within(screen.getByTestId('act-page-header')).getByText('Facility reports')).toBeInTheDocument();
    await waitFor(() => expect(tile('Overdue')).toHaveTextContent('6'));
  });
});

describe('FacilityReportsDashboardLink', () => {
  beforeEach(() => {
    window.spaBase = '/openmrs/spa';
    vi.mocked(DashboardExtension).mockClear();
  });

  it('links the home left nav to /home/act-facility-reports', async () => {
    await signInWith(['App: act.dataClerk']);

    render(<FacilityReportsDashboardLink />);

    expect(vi.mocked(DashboardExtension).mock.calls[0][0]).toEqual(
      expect.objectContaining({ path: 'act-facility-reports', title: 'Facility reports' }),
    );
  });

  it('is left out for a user whose home is ACT home, who has Reports', async () => {
    await signInWith(['App: act.dataClerk', homePrivilege]);

    render(<FacilityReportsDashboardLink />);

    expect(DashboardExtension).not.toHaveBeenCalled();
  });
});
