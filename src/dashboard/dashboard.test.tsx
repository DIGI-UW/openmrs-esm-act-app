import React from 'react';
import dayjs from 'dayjs';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DonutChart, SimpleBarChart } from '@carbon/charts-react';
import {
  getDefaultsFromConfigSchema,
  launchWorkspace2,
  openmrsFetch,
  showSnackbar,
  useLayoutType,
  useSession,
} from '@openmrs/esm-framework';
import { useTranslation } from 'react-i18next';
import { signInWith } from '../access/sign-in.test-helper';
import { type Config, configSchema } from '../config-schema';
vi.mock('../table-filters/csv', () => ({ downloadCsv: vi.fn() }));
import { downloadCsv } from '../table-filters/csv';
vi.mock('./dashboard-images', () => ({ sectionPng: vi.fn(async () => new Uint8Array([1, 2, 3])) }));
import { sectionPng } from './dashboard-images';
import { useReportDataset } from '../reports/report-dataset.resource';
import Dashboard from './dashboard.component';
import { exportSections } from './dashboard-export';
import DashboardExportWorkspace, { type DashboardExportWorkspaceProps } from './dashboard-export.workspace';

vi.mock('../reports/report-dataset.resource', () => ({ useReportDataset: vi.fn() }));
// The card has its own tests; here it only shows what the Dashboard hands it.
vi.mock('../run-charts/run-chart-card.component', () => ({
  RunChartCard: ({ scope, asOf }: { scope: Record<string, string>; asOf: string }) => (
    <div data-testid="run-chart-card" data-as-of={asOf}>
      {JSON.stringify(scope)}
    </div>
  ),
}));

// Carbon charts draw into an SVG the test DOM cannot lay out, so each only records its props.
vi.mock('@carbon/charts-react', async () => ({
  ...(await vi.importActual<object>('@carbon/charts-react')),
  DonutChart: vi.fn(() => null),
  SimpleBarChart: vi.fn(() => null),
}));

const REGISTRY = 'f1a2b3c4-d5e6-7890-abcd-ef1234567890';
const REGISTRANTS = '3b0a6c2e-8f41-5d7b-9e15-6a2c4d8f0b71';
const DASHBOARD_WAITLIST = '9d4e2f7a-1c63-5b08-8a2d-4f6e1b9c3a52';
const REGISTRANT_PATIENTS = 'e8296d2d-def8-5f8e-ba2d-78c59859b9e3';
const WAITLIST_PATIENTS = 'bc987343-8b70-5f95-84a8-d017cffa14da';
const OPTIMISATION_PATIENTS = '45c646b2-f223-585e-963a-3c74fe883ae4';
const SCREENING_REGISTRATIONS = '0f4b7c2d-6a1e-5d93-8b47-2c9e1f5a3d68';

const screeningRows = [
  { breakdown: 'total', label: 'Registered', patients: 5 },
  { breakdown: 'female', label: 'Female', patients: 3 },
  { breakdown: 'screen', label: 'Yes', patients: 2 },
  { breakdown: 'screen', label: 'No', patients: 2 },
  { breakdown: 'screen', label: 'Not recorded', patients: 1 },
  { breakdown: 'age', label: 'Adults 20+', patients: 1 },
  { breakdown: 'age', label: 'Children 0-9', patients: 1 },
  { breakdown: 'age', label: 'Adolescents 10-19', patients: 3 },
  // The two Yes were screened at school; one No was found by clinical presentation, an answer ACT 2.0 asked of everyone;
  // the other No and the unanswered were never asked where they were screened.
  { breakdown: 'detected', label: 'Not screen-positive', patients: 2 },
  { breakdown: 'detected', label: 'School', patients: 2 },
  { breakdown: 'detected', label: 'Clinical presentation', patients: 1 },
];

/** The design's twelve months at one clinic: 6,840 screened, whose settings ACT 2.0 would have truncated to 99%. */
const screeningSummary = {
  startMonth: '2025-10',
  endMonth: '2026-09',
  months: 12,
  screened: 6840,
  females: 3899,
  positive: 291,
  negative: 6549,
  children: 1348,
  adolescents: 3896,
  adults: 1596,
  settings: { school: 4624, community: 1537, facility: 679 },
};

/** As ACT Core answers: the months asked for, else the twelve to the last one ended in the server's month. */
function summaryFor(url: string) {
  const asked = (name: string) => new URL(url, 'http://host').searchParams.get(name);
  const endMonth = asked('endMonth') ?? dayjs(`${serverMonth}-01`).subtract(1, 'month').format('YYYY-MM');
  const startMonth = asked('startMonth') ?? dayjs(`${endMonth}-01`).subtract(11, 'month').format('YYYY-MM');
  return { ...screeningSummary, startMonth, endMonth, currentMonth: serverMonth };
}

const patientRow = (name: string, value: string, date: string | null = null) => ({
  patient_uuid: `uuid-${name}`,
  rhd_id: `rhd-${name}`,
  full_name: name,
  sex: 'F',
  age_years: 14,
  cardiac_clinic: 'Gulu RRH',
  primary_care_clinic: 'Acimi HCIII',
  figure_value: value,
  figure_date: date,
});
const CARE_CASCADE = '9c6751ae-65fc-5f25-9aa6-8c65cb1dff68';
const WAITLIST = '5b0f1c2e-9d3a-4c1b-8f6e-2a7d9e4b3c10';
const OPTIMISATION = '733a512c-3243-4e91-a44a-06a8e5384606';
const SCREENING = '8b257a0c-7e96-5a01-9672-975cae3b0419';
const DIAGNOSES = '6ddf6b36-2789-4733-8433-a877d54795cf';

let today: string;
/** The server's today, which the mocked reports answer with; the browser's own day unless a test moves it. */
let serverToday: string;
/** The month ACT Core's screening counts answer is in. */
let serverMonth: string;

const EMERGENT = '1: emergent (24 hours)';
const URGENT = '2: urgent (60 days/2 months)';

const counted = (breakdown: string, counts: Record<string, number>) =>
  Object.entries(counts).map(([label, patients]) => ({ breakdown, label, patients }));

const recommendations = (procedure: string, urgency: string, patients: number, count = patients) => ({
  breakdown: 'open',
  procedure,
  urgency,
  patients,
  recommendations: count,
});

const performed = (bmv: number, surgery: number) => [
  {
    breakdown: 'performed',
    procedure: 'Mitral balloon valvuloplasty',
    urgency: null,
    patients: bmv,
    recommendations: bmv,
  },
  { breakdown: 'performed', procedure: 'Surgery', urgency: null, patients: surgery, recommendations: surgery },
];

/** The registrants and waitlist reports' rows for every clinic, for Lira, and for a clinic with no patients. */
const dashboardRows = (clinic?: string): Record<string, Array<Record<string, unknown>>> =>
  clinic === 'lira'
    ? {
        [REGISTRANTS]: [
          ...counted('status', { Active: 1 }),
          ...counted('sex', { Female: 1 }),
          ...counted('age', { '10-19': 1 }),
          ...counted('disease', { 'RHD B': 1 }),
        ],
        [DASHBOARD_WAITLIST]: [
          recommendations('Mitral valve repair/replacement', EMERGENT, 1),
          { breakdown: 'total', procedure: 'All', urgency: null, patients: 1, recommendations: 1 },
          ...performed(0, 0),
        ],
      }
    : ['mbarara', 'arua'].includes(clinic)
      ? {
          [REGISTRANTS]: [],
          [DASHBOARD_WAITLIST]: [
            { breakdown: 'total', procedure: 'All', urgency: null, patients: 0, recommendations: 0 },
            ...performed(0, 0),
          ],
        }
      : {
          [REGISTRANTS]: [
            ...counted('status', { Active: 3, 'Voluntary inactivity': 1 }),
            ...counted('sex', { Female: 2, Male: 1 }),
            ...counted('age', { '20-39': 1, '10-19': 2 }),
            ...counted('disease', { 'RHD B': 2, 'RHD A': 1 }),
          ],
          [DASHBOARD_WAITLIST]: [
            recommendations('Balloon valvuloplasty', EMERGENT, 1),
            recommendations('Mitral valve repair/replacement', EMERGENT, 1),
            recommendations('Mitral valve repair/replacement', URGENT, 1),
            { breakdown: 'total', procedure: 'All', urgency: null, patients: 2, recommendations: 3 },
            ...performed(2, 1),
          ],
          [SCREENING_REGISTRATIONS]: screeningRows,
        };

/** The count reports' rows as the server returns them: every step or measure, whatever its count. */
const countRows = (zero: boolean): Record<string, Array<Record<string, unknown>>> => {
  const n = (count: number) => (zero ? 0 : count);
  return {
    [CARE_CASCADE]: [
      { step: 'Active', patients: n(4) },
      { step: 'Prescribed', patients: n(3) },
      { step: 'Oral', patients: n(1) },
      { step: 'BPG', patients: n(2) },
      { step: 'Initiated', patients: n(3) },
      { step: 'Covered today', patients: n(2) },
      { step: 'Adherent (80%+)', patients: n(1) },
    ],
    [OPTIMISATION]: [
      { measure: 'consultations', done: n(12), not_done: null },
      { measure: 'echocardiogram', done: n(3), not_done: n(7) },
      { measure: 'retainedInCare', done: n(8), not_done: n(2) },
      { measure: 'interventionAssigned', done: n(2), not_done: n(8) },
      { measure: 'interventions', done: n(1), not_done: n(3) },
      { measure: 'warfarin', done: n(1), not_done: n(1) },
    ],
    [SCREENING]: [
      { step: 'Active', patients: n(9) },
      { step: 'Confirmatory Diagnosis', patients: n(4) },
      { step: 'Diagnosed', patients: n(4) },
      { step: 'Heart Disease', patients: n(3) },
    ],
    [DIAGNOSES]: zero
      ? []
      : [
          { breakdown: 'category', category: 'Rheumatic Heart Disease/Rheumatic Fever', details: null, patients: 3 },
          { breakdown: 'category', category: 'Normal', details: null, patients: 1 },
          {
            breakdown: 'rhdDetails',
            category: 'Rheumatic Heart Disease/Rheumatic Fever',
            details: 'RHD A',
            patients: 2,
          },
        ],
  };
};

const mutates: Record<string, ReturnType<typeof vi.fn>> = {};

/**
 * Signs in, by default at a location of neither clinic kind, so the dashboard opens on every clinic, with Gulu, Lira and
 * Mbarara to choose. Mbarara and Arua have no patients, so their count reports return their rows with every count zero.
 */
async function signIn(
  failing?: string,
  overrides: Record<string, Array<Record<string, unknown>>> = {},
  sessionLocation = { uuid: 'hq', display: 'Head office', tags: [] as Array<{ display: string }> },
  limitedTo?: string,
  config: Parameters<typeof signInWith>[1] = {},
) {
  await signInWith(limitedTo === undefined ? ['App: act.dashboard'] : ['App: act.dashboard', 'Edit Users'], config);
  const session = vi.mocked(useSession)();
  vi.mocked(useSession).mockReturnValue({
    ...session,
    ...(limitedTo !== undefined && {
      user: { ...session.user, userProperties: { 'actcore.clinics': limitedTo } },
    }),
    sessionLocation: { uuid: sessionLocation.uuid, display: sessionLocation.display },
  } as never);
  vi.mocked(openmrsFetch).mockImplementation(((url: string) =>
    Promise.resolve({
      data: url.includes('/actcore/screeningcounts/summary')
        ? /clinic=(mbarara|arua)/.test(url)
          ? { ...screeningSummary, months: 0, screened: 0, females: 0, positive: 0, negative: 0 }
          : summaryFor(url)
        : url.includes('/location?tag=RHD%20Tertiary')
          ? {
              results: [
                { uuid: 'gulu', display: 'Gulu RRH' },
                { uuid: 'lira', display: 'Lira RRH' },
                { uuid: 'mbarara', display: 'Mbarara RRH' },
              ],
              totalCount: 3,
            }
          : url.includes('/location?tag=')
            ? { results: [], totalCount: 0 }
            : url.includes('/concept/1a5aa050-661d-5e89-95d7-c1eba476df22')
              ? {
                  answers: [
                    { uuid: 'rhd-category', display: 'Rheumatic Heart Disease/Rheumatic Fever' },
                    { uuid: 'congenital-category', display: 'Congenital heart disease' },
                  ],
                }
              : url.includes('?v=custom:(display)')
                ? { display: url.includes('/gulu') ? 'Gulu RRH' : 'Lira RRH' }
                : { tags: sessionLocation.tags },
    })) as never);
  vi.mocked(useReportDataset).mockImplementation((report, params) => {
    const counts = {
      ...countRows(['mbarara', 'arua'].includes(params?.cardiacClinic)),
      ...dashboardRows(params?.cardiacClinic),
    };
    if (params?.category) {
      counts[REGISTRANTS] = [
        ...counts[REGISTRANTS].filter((row) => row.breakdown === 'status'),
        ...(params.category === 'rhd-category'
          ? [...counted('sex', { Female: 1 }), ...counted('age', { '10-19': 1 }), ...counted('disease', { 'RHD B': 1 })]
          : []),
      ];
    }
    mutates[String(report)] ??= vi.fn();
    // As the server answers: a date left out is the report's default, counted from the server's today.
    const endDate = params?.endDate ?? serverToday;
    const startDate =
      params?.startDate ??
      (report === SCREENING_REGISTRATIONS ? dayjs(endDate).subtract(364, 'day').format('YYYY-MM-DD') : undefined);
    return {
      columns: [],
      today: serverToday,
      startDate,
      endDate,
      rows: report === failing ? [] : (overrides[String(report)] ?? counts[String(report)] ?? []),
      isLoading: false,
      error: report === failing ? new Error('The server did not answer') : undefined,
      mutate: mutates[String(report)] as never,
    };
  });
}

/** Answers the Category at Diagnosis concept fetch with the result given; other requests go to the mock already set. */
function conceptAnswers(result: () => Promise<unknown>) {
  const served = vi.mocked(openmrsFetch).getMockImplementation();
  vi.mocked(openmrsFetch).mockImplementation(((url: string, init?: unknown) =>
    url.includes('/concept/') ? result() : served(url, init as never)) as never);
}

const summaryUrls = () =>
  vi
    .mocked(openmrsFetch)
    .mock.calls.map(([url]) => String(url))
    .filter((url) => url.includes('/actcore/screeningcounts/summary'));

const texts = (testId: string) => screen.getAllByTestId(testId).map((element) => element.textContent);

const exportSection = (section: string) =>
  // eslint-disable-next-line testing-library/no-node-access
  document.querySelector<HTMLElement>(`[data-export-section="${section}"]`);

function chartData(chart: unknown, title: string) {
  const calls = vi.mocked(chart as typeof DonutChart).mock.calls.map(([props]) => props);
  return calls.filter((props) => props.options?.accessibility?.svgAriaLabel === title).at(-1)?.data;
}

/** Each segment of each row with the test id, by the name and count it shows on hover. */
const segmentsOf = (testId: string) =>
  screen.getAllByTestId(testId).map((row) =>
    within(row)
      .queryAllByTestId('dashboard-segment')
      .map((segment) => segment.getAttribute('title')),
  );

/** The colour the key above a segmented chart gives each of its segments. */
const keyColours = (name: string) =>
  Object.fromEntries(
    within(screen.getByRole('list', { name }))
      .getAllByRole('listitem')
      .map((item) => [
        item.textContent,
        // eslint-disable-next-line testing-library/no-node-access
        (within(item).getByRole('button').firstElementChild as HTMLElement).style.backgroundColor,
      ]),
  );

function chartOptions(chart: unknown, title: string) {
  const calls = vi.mocked(chart as typeof DonutChart).mock.calls.map(([props]) => props);
  const options = calls.filter((props) => props.options?.accessibility?.svgAriaLabel === title).at(-1)?.options;
  return options as { axes: Record<string, object>; legend: object };
}

const paramsOf = (report: string) =>
  vi
    .mocked(useReportDataset)
    .mock.calls.filter(([uuid]) => uuid === report)
    .at(-1)?.[1];

const page = () => (
  <SWRConfig value={{ provider: () => new Map() }}>
    <Dashboard />
  </SWRConfig>
);

function renderPage() {
  return render(page());
}

describe('Dashboard', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date());
    today = dayjs().format('YYYY-MM-DD');
    serverToday = today;
    serverMonth = dayjs().format('YYYY-MM');
    window.history.replaceState(null, '', '/openmrs/spa/home/act-dashboard');
    window.localStorage.removeItem('act.dashboard.collapsed');
    window.getOpenmrsSpaBase = () => '/openmrs/spa/';
    vi.mocked(useReportDataset).mockReset();
    Object.keys(mutates).forEach((report) => delete mutates[report]);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the registered, active, prophylaxis and waiting figures as tiles', async () => {
    await signIn();

    renderPage();

    expect(await screen.findAllByTestId('dashboard-tile')).toHaveLength(4);
    expect(texts('dashboard-tile')).toEqual([
      '4Registeredevery status',
      '3Activeenrolled and alive',
      '3On secondary prophylaxis75% of active RHD',
      '2Waiting for a procedure3 open recommendations',
    ]);
  });

  it('keeps the page header and jumps to the section chosen in the toolbar', async () => {
    const scrolled: Array<string> = [];
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      scrolled.push(this.getAttribute('data-export-section') ?? this.getAttribute('data-jump'));
    });
    await signIn();

    renderPage();
    await screen.findAllByTestId('dashboard-tile');

    expect(screen.getByTestId('act-page-header')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Jump to'), 'Procedural waitlist');
    await userEvent.selectOptions(screen.getByLabelText('Jump to'), 'Overview');
    expect(scrolled).toEqual(['waitlist', 'keyFigures']);
  });

  it('draws registrant status as a donut, printing the count and share of each status', async () => {
    await signIn();

    renderPage();

    expect(await screen.findByText('All 4 registrants, by where their registration stands')).toBeInTheDocument();
    expect(texts('dashboard-status')).toEqual(['Active375%', 'Voluntary inactivity125%']);
    expect(chartData(DonutChart, 'Registrant status')).toEqual([
      { group: 'Active', value: 3 },
      { group: 'Voluntary inactivity', value: 1 },
    ]);
  });

  it('draws the sex of the active registrants as a donut, their ages as columns and their disease as bars, each with its counts', async () => {
    await signIn();

    renderPage();

    expect(await screen.findByText('Active registrants: 3')).toBeInTheDocument();
    expect(texts('dashboard-sex')).toEqual(['Female267%', 'Male133%']);
    expect((chartOptions(DonutChart, 'Sex') as unknown as { color: { scale: object } }).color.scale).toEqual({
      Female: '#6929c4',
      Male: '#1192e8',
    });
    // Each column reads its count, its share of the whole and its band.
    expect(texts('dashboard-age')).toEqual(['267%10-19', '133%20-39']);
    expect(screen.getByRole('list', { name: 'Age' })).toBeInTheDocument();
    expect(texts('dashboard-category')).toEqual(['RHD A1', 'RHD B2']);
  });

  it("draws the RHD care cascade's steps as bars, printing each step's count and share of the step before", async () => {
    await signIn();

    renderPage();

    expect(await screen.findAllByTestId('dashboard-cascade-step')).toHaveLength(5);
    expect(texts('dashboard-cascade-step')).toEqual([
      'active4',
      'prescribed375%',
      'initiated3100%',
      'coveredToday267%',
      'adherentEightyPercent133%',
    ]);
    expect(chartData(SimpleBarChart, 'RHD care cascade')).toEqual([
      { group: 'active', value: 4 },
      { group: 'prescribed', value: 3 },
      { group: 'initiated', value: 3 },
      { group: 'coveredToday', value: 2 },
      { group: 'adherentEightyPercent', value: 1 },
    ]);
  });

  it('draws a status alone when its colour is clicked, adds another, and draws them all again from the only one left', async () => {
    await signIn();
    renderPage();
    await screen.findAllByTestId('dashboard-status');
    const legend = (label: string) =>
      within(screen.getAllByTestId('dashboard-status').find((row) => row.textContent.startsWith(label))).getByRole(
        'button',
      );
    const drawn = () => chartData(DonutChart, 'Registrant status').map(({ group }) => group);

    expect(drawn()).toEqual(['Active', 'Voluntary inactivity']);
    expect(legend('Active')).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(legend('Voluntary inactivity'));
    expect(drawn()).toEqual(['Voluntary inactivity']);
    expect(legend('Active')).toHaveAttribute('aria-pressed', 'false');
    // The counts and shares stay those of every status.
    expect(texts('dashboard-status')).toEqual(['Active375%', 'Voluntary inactivity125%']);

    await userEvent.click(legend('Active'));
    expect(drawn()).toEqual(['Active', 'Voluntary inactivity']);
    await userEvent.click(legend('Active'));
    expect(drawn()).toEqual(['Voluntary inactivity']);
    await userEvent.click(legend('Voluntary inactivity'));
    expect(drawn()).toEqual(['Active', 'Voluntary inactivity']);
  });

  it("draws or leaves out a cascade step, an age band, a disease and a waitlist urgency from its chart's legend", async () => {
    await signIn();
    renderPage();
    await screen.findAllByTestId('dashboard-cascade-step');
    const fills = () => screen.getAllByTestId('dashboard-bar-fill').map((fill) => fill.style.width);

    await userEvent.click(within(screen.getAllByTestId('dashboard-cascade-step')[1]).getByRole('button'));
    expect(chartData(SimpleBarChart, 'RHD care cascade')).toEqual([{ group: 'prescribed', value: 3 }]);

    const ages = screen.getByRole('list', { name: 'Age' });
    await userEvent.click(within(ages).getByRole('button', { name: '20-39' }));
    expect(
      within(ages)
        .getAllByTestId('dashboard-column-fill')
        .map((fill) => fill.style.height),
    ).toEqual(['0%', '100%']);

    const diseases = screen.getAllByTestId('dashboard-category');
    expect(fills().slice(0, 2)).toEqual(['50%', '100%']);
    await userEvent.click(within(diseases[0]).getByRole('button', { name: 'RHD A' }));
    // The one disease left drawn fills the width.
    expect(fills().slice(0, 2)).toEqual(['100%', '0%']);

    await userEvent.click(within(screen.getByRole('list', { name: 'Urgency' })).getByRole('button', { name: URGENT }));
    expect(segmentsOf('dashboard-waitlist-total')).toEqual([[], [`${URGENT}: 1`]]);
  });

  it("keeps a measure's not done to its share of the measure when done is left out", async () => {
    await signIn();
    renderPage();
    await screen.findAllByTestId('dashboard-measure');

    await userEvent.click(within(screen.getByRole('list', { name: 'Outcome' })).getByRole('button', { name: 'No' }));
    const echo = screen.getAllByTestId('dashboard-measure')[1];
    expect(
      within(echo)
        .getAllByTestId('dashboard-segment')
        .map((segment) => segment.title),
    ).toEqual(['No: 7']);
    expect(within(echo).getByTestId('dashboard-segment-fill')).toHaveStyle({ width: '70%' });
  });

  it('stacks the waitlist by urgency with a total on each procedure, and shows it as a table on request', async () => {
    await signIn();

    renderPage();

    expect(
      await screen.findByText('Procedural waitlist: 2 of 3 active patients are waiting for a procedure'),
    ).toBeInTheDocument();
    expect(texts('dashboard-waitlist-total')).toEqual(['Balloon valvuloplasty1', 'Mitral valve repair/replacement2']);
    expect(segmentsOf('dashboard-waitlist-total')).toEqual([[`${EMERGENT}: 1`], [`${EMERGENT}: 1`, `${URGENT}: 1`]]);
    expect(screen.queryByTestId('dashboard-waitlist-row')).not.toBeInTheDocument();
    // The button sits by the waiting chart it switches, before the Done bar and the performed counts it leaves alone.
    const toggle = screen.getByRole('button', { name: 'Show as a table' });
    const follows = (element: HTMLElement) =>
      Boolean(toggle.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows((await screen.findAllByTestId('dashboard-procedure-measure'))[0])).toBe(true);
    expect(follows(screen.getByTestId('dashboard-performed'))).toBe(true);

    await userEvent.click(toggle);

    expect(
      screen.getAllByTestId('dashboard-waitlist-row').map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((cell) => cell.textContent),
      ),
    ).toEqual([
      ['Balloon valvuloplasty', '1', '0'],
      ['Mitral valve repair/replacement', '1', '1'],
    ]);
  });

  it('opens the waitlist as a table on a phone, and as a chart on a tablet', async () => {
    await signIn();
    vi.mocked(useLayoutType).mockReturnValue('phone');

    const { unmount } = renderPage();

    expect(await screen.findAllByTestId('dashboard-waitlist-row')).toHaveLength(2);
    expect(screen.queryByTestId('dashboard-waitlist-total')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show as a chart' })).toBeInTheDocument();

    unmount();
    vi.mocked(useLayoutType).mockReturnValue('tablet');
    renderPage();

    expect(await screen.findAllByTestId('dashboard-waitlist-total')).toHaveLength(2);
    expect(screen.queryByTestId('dashboard-waitlist-row')).not.toBeInTheDocument();
  });

  it('stacks each medical optimisation answer, yes against no, printing both counts and the denominator', async () => {
    await signIn();

    renderPage();

    expect(await screen.findAllByTestId('dashboard-measure')).toHaveLength(3);
    expect(texts('dashboard-measure')).toEqual([
      'Retained in care (seen or given prophylaxis in the last 7 months)80%8 yes, 2 no, of 10',
      'Echocardiogram in the last 13 months30%3 yes, 7 no, of 10',
      'On warfarin, with an INR in the last 90 days50%1 yes, 1 no, of 2',
    ]);
    expect(texts('dashboard-measure-count')).toEqual(['Consultation visits in the last year12']);
    expect(
      within(exportSection('optimisation')).getByText(
        /^Of the \d+ active registrants, except the warfarin row, which counts only those on warfarin$/,
      ),
    ).toBeInTheDocument();
    expect(segmentsOf('dashboard-measure')[1]).toEqual(['Yes: 3', 'No: 7']);
    expect(keyColours('Outcome')).toEqual({ Yes: '#009d9a', No: '#d0e2ff' });
  });

  it('draws the recommendations done in the Procedural waitlist, and counts the patients waiting in its title', async () => {
    await signIn();

    renderPage();

    await screen.findAllByTestId('dashboard-procedure-measure');
    const waitlist = exportSection('waitlist');
    expect(
      within(waitlist)
        .getAllByTestId('dashboard-procedure-measure')
        .map((row) => row.textContent),
    ).toEqual(['Latest recommendations carried out25%1 done, 3 still waiting, of 4 recommendations']);
    expect(within(waitlist).queryByText(/except the warfarin row/)).not.toBeInTheDocument();
    expect(
      within(waitlist).getByText("Open recommendations in each active patient's latest consultation, by urgency"),
    ).toBeInTheDocument();
    expect(segmentsOf('dashboard-procedure-measure')[0]).toEqual(['Done: 1', 'Still waiting: 3']);
  });

  describe('when nobody is waiting for a procedure', () => {
    const nobodyWaiting = {
      [DASHBOARD_WAITLIST]: [
        { breakdown: 'total', procedure: 'All', urgency: null, patients: 0, recommendations: 0 },
        ...performed(0, 0),
      ],
    };

    it('still draws the recommendation figures in the Procedural waitlist', async () => {
      await signIn(undefined, nobodyWaiting);
      renderPage();

      expect(await screen.findAllByTestId('dashboard-procedure-measure')).toHaveLength(1);
    });

    it('still says the recommendation figures could not load when their report fails', async () => {
      await signIn(OPTIMISATION, nobodyWaiting);
      renderPage();

      expect(await screen.findByText('Latest recommendations carried out could not load')).toBeInTheDocument();
    });
  });

  it('says Medical optimisation has nobody to count when only the recommendation figures have patients', async () => {
    await signIn(undefined, {
      [OPTIMISATION]: [
        { measure: 'consultations', done: 0, not_done: null },
        { measure: 'echocardiogram', done: 0, not_done: 0 },
        { measure: 'retainedInCare', done: 0, not_done: 0 },
        { measure: 'interventionAssigned', done: 2, not_done: 8 },
        { measure: 'interventions', done: 1, not_done: 3 },
        { measure: 'warfarin', done: 0, not_done: 0 },
      ],
    });
    renderPage();

    expect(await screen.findAllByTestId('dashboard-procedure-measure')).toHaveLength(1);
    expect(within(exportSection('optimisation')).getByText('No patients to count')).toBeInTheDocument();
    expect(screen.queryByTestId('dashboard-measure')).not.toBeInTheDocument();
  });

  it('draws the screening cascade as bars and the diagnoses as a donut, each printing its counts', async () => {
    await signIn();

    renderPage();

    // The report's Active step counts active RHD, not screening, so the cascade starts at Screen + Yes.
    expect(await screen.findAllByTestId('dashboard-screening-step')).toHaveLength(3);
    expect(texts('dashboard-screening-step')).toEqual([
      'Screened positive4',
      'Diagnosis recorded4100%',
      'Heart disease375%',
    ]);
    expect(screen.getByText('Screening programme sites')).toBeInTheDocument();
    expect(texts('dashboard-screening-category')).toEqual(['RHD3', 'Normal1']);
    expect(screen.getByRole('heading', { name: 'RHD details of the 2' })).toBeInTheDocument();
    expect(texts('dashboard-screening-details')).toEqual(['RHD A2']);
    expect(chartData(SimpleBarChart, 'Screening cascade')).toHaveLength(3);
    expect(chartData(DonutChart, 'What the diagnosis found')).toEqual([
      { group: 'RHD', value: 3 },
      { group: 'Normal', value: 1 },
    ]);
  });

  it('gives a status or diagnosis one colour on every donut, active patients teal and RHD a darker teal', async () => {
    await signIn();
    renderPage();
    await screen.findAllByTestId('dashboard-screening-category');

    const scaleOf = (title: string) =>
      (chartOptions(DonutChart, title) as unknown as { color: { scale: object } }).color.scale;
    expect(scaleOf('Registrant status')).toEqual({ Active: '#009d9a', 'Voluntary inactivity': '#ba4e00' });
    expect(scaleOf('What the diagnosis found')).toEqual({
      RHD: '#007d79',
      Normal: '#198038',
    });
  });

  it("fills each disease bar in its label's colour, as the charts draw it", async () => {
    await signIn();
    renderPage();

    const rows = await screen.findAllByTestId('dashboard-category');
    const fillOf = (label: string) =>
      within(rows.find((row) => row.textContent.startsWith(label))).getByTestId('dashboard-bar-fill').style
        .backgroundColor;
    expect(fillOf('RHD B')).toBe('#007d79');
  });

  it('evaluates the dated reports as of the date chosen', async () => {
    await signIn();
    renderPage();

    fireEvent.change(await screen.findByLabelText('Figures as of'), { target: { value: '2026-01-15' } });

    expect(paramsOf(CARE_CASCADE)).toEqual({ endDate: '2026-01-15' });
    expect(paramsOf(OPTIMISATION)).toEqual({ endDate: '2026-01-15' });
    expect(paramsOf(SCREENING)).toEqual({ endDate: '2026-01-15' });
    expect(paramsOf(DIAGNOSES)).toEqual({ endDate: '2026-01-15' });
    // The run chart card follows the date too, rather than always charting the 12 months to today.
    expect(screen.getByTestId('run-chart-card')).toHaveAttribute('data-as-of', '2026-01-15');
  });

  it('leaves out the cascade steps ACT Core counts only today when the date chosen is past, and says why', async () => {
    await signIn();
    renderPage();
    expect(await screen.findAllByTestId('dashboard-cascade-step')).toHaveLength(5);
    expect(screen.queryByText(/ACT Core keeps them only for today/)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Figures as of'), { target: { value: '2026-01-15' } });

    expect(texts('dashboard-cascade-step')).toEqual(['active4', 'prescribed375%', 'initiated3100%']);
    expect(chartData(SimpleBarChart, 'RHD care cascade')).toEqual([
      { group: 'active', value: 4 },
      { group: 'prescribed', value: 3 },
      { group: 'initiated', value: 3 },
    ]);
    expect(screen.getByText(/ACT Core keeps them only for today/)).toBeInTheDocument();
  });

  it("counts today's steps when the day picked is the server's today, though the browser is a day ahead", async () => {
    vi.setSystemTime(new Date(2026, 2, 9, 0, 30));
    serverToday = '2026-03-08';
    await signIn();
    renderPage();
    expect(await screen.findAllByTestId('dashboard-cascade-step')).toHaveLength(5);

    fireEvent.change(screen.getByLabelText('Figures as of'), { target: { value: '2026-03-08' } });

    expect(screen.getAllByTestId('dashboard-cascade-step')).toHaveLength(5);
    expect(screen.queryByText(/ACT Core keeps them only for today/)).not.toBeInTheDocument();
    expect(paramsOf(CARE_CASCADE)).toEqual({});
    expect(window.location.search).not.toContain('asOf');
  });

  it("keeps the server's today while another day's figures load, so picking today again clears the date", async () => {
    serverToday = '2026-03-08';
    await signIn();
    renderPage();
    expect(await screen.findAllByTestId('dashboard-cascade-step')).toHaveLength(5);
    // Answers still loading carry no day.
    serverToday = undefined as never;

    fireEvent.change(screen.getByLabelText('Figures as of'), { target: { value: '2026-01-15' } });
    fireEvent.change(screen.getByLabelText('Figures as of'), { target: { value: '2026-03-08' } });

    expect(window.location.search).not.toContain('asOf');
  });

  it("dates the figures with the server's day, not the browser's, when the browser is a day behind", async () => {
    vi.setSystemTime(new Date(2026, 2, 8, 23, 58));
    serverToday = '2026-03-09';
    await signIn();
    renderPage();

    expect(await screen.findByText(/figures as of 09-Mar-2026/)).toBeInTheDocument();
    expect(paramsOf(CARE_CASCADE)).toEqual({});
  });

  it('prints no figures-as-of date until a report has given the day', async () => {
    serverToday = undefined as never;
    await signIn();
    renderPage();

    expect(await screen.findByText(/^every clinic$/)).toBeInTheDocument();
    expect(screen.queryByText(/figures as of/)).not.toBeInTheDocument();
  });

  it("keeps the figures' day in the print header while another clinic's figures load", async () => {
    serverToday = '2026-03-09';
    await signIn();
    renderPage();
    expect(await screen.findByText(/figures as of 09-Mar-2026/)).toBeInTheDocument();
    // Answers still loading carry no day.
    serverToday = undefined as never;

    await userEvent.selectOptions(await screen.findByLabelText('Cardiac clinic'), 'lira');

    expect(paramsOf(REGISTRANTS)).toEqual({ cardiacClinic: 'lira' });
    expect(screen.getByText(/figures as of 09-Mar-2026/)).toBeInTheDocument();
  });

  it("writes out every step name on the cascade's axis, rather than cutting it short", async () => {
    await signIn();
    renderPage();
    await screen.findAllByTestId('dashboard-cascade-step');

    expect(chartOptions(SimpleBarChart, 'RHD care cascade').axes.bottom).toMatchObject({
      mapsTo: 'group',
      truncation: { type: 'none' },
    });
  });

  it('leaves out the Adherent step of the older cascade report, too, when the date chosen is past', async () => {
    await signIn(undefined, {
      [CARE_CASCADE]: [
        { step: 'Active', patients: 4 },
        { step: 'Initiated BPG', patients: 2 },
        { step: 'Adherent', patients: 1 },
      ],
    });
    renderPage();
    expect(await screen.findAllByTestId('dashboard-cascade-step')).toHaveLength(3);

    fireEvent.change(screen.getByLabelText('Figures as of'), { target: { value: '2026-01-15' } });

    expect(texts('dashboard-cascade-step')).toEqual(['active4', 'initiated250%']);
  });

  it('evaluates no report for a date before 1900, such as a year still being typed', async () => {
    await signIn();
    renderPage();
    await screen.findAllByTestId('dashboard-cascade-step');

    fireEvent.change(screen.getByLabelText('Figures as of'), { target: { value: '0202-01-01' } });

    expect(vi.mocked(useReportDataset).mock.calls.some(([, params]) => params?.endDate === '0202-01-01')).toBe(false);
    expect(paramsOf(CARE_CASCADE)).toEqual({});
  });

  it('narrows every section to the clinic chosen', async () => {
    await signIn();
    renderPage();

    await userEvent.selectOptions(await screen.findByLabelText('Cardiac clinic'), 'lira');

    expect(await screen.findByText('Active registrants: 1')).toBeInTheDocument();
    expect(screen.getByText(/^Procedural waitlist: 1 of 1 active patients /)).toBeInTheDocument();
    [CARE_CASCADE, OPTIMISATION, SCREENING, DIAGNOSES, REGISTRANTS, DASHBOARD_WAITLIST].forEach((report) =>
      expect(paramsOf(report)).toEqual({ cardiacClinic: 'lira' }),
    );
  });

  it('gives the run charts card the clinic chosen, as the sections have it', async () => {
    await signIn();
    renderPage();

    expect(await screen.findByTestId('run-chart-card')).toHaveTextContent(JSON.stringify({}));
    await userEvent.selectOptions(await screen.findByLabelText('Cardiac clinic'), 'lira');

    expect(JSON.parse(screen.getByTestId('run-chart-card').textContent as string)).toEqual({ cardiacClinic: 'lira' });
  });

  it('says which clinic has nobody to count, rather than drawing empty charts, and offers every clinic', async () => {
    await signIn();
    renderPage();

    await userEvent.selectOptions(await screen.findByLabelText('Cardiac clinic'), 'mbarara');

    expect(await screen.findAllByText('Nobody at Mbarara RRH to count')).toHaveLength(7);
    expect(screen.queryByTestId('dashboard-cascade-step')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dashboard-measure')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dashboard-screening-step')).not.toBeInTheDocument();

    await userEvent.click(screen.getAllByRole('button', { name: 'Show all clinics' })[0]);

    expect(screen.getByLabelText('Cardiac clinic')).toHaveValue('');
    expect(screen.queryByText('Nobody at Mbarara RRH to count')).not.toBeInTheDocument();
    expect(texts('dashboard-cascade-step')).toHaveLength(5);
  });

  it("shows a failed report's error in its own section only, and tries that report again", async () => {
    await signIn(OPTIMISATION);
    renderPage();

    expect(await screen.findByText('Medical optimisation could not load')).toBeInTheDocument();
    // The waitlist draws one of this report's figures, so it flags it and keeps its own counts.
    expect(screen.getByText('Latest recommendations carried out could not load')).toBeInTheDocument();
    expect(screen.getAllByText(/ could not load$/)).toHaveLength(2);
    expect(screen.getAllByTestId('dashboard-waitlist-total')).toHaveLength(2);
    expect(texts('dashboard-status')).toEqual(['Active375%', 'Voluntary inactivity125%']);
    expect(texts('dashboard-cascade-step')).toHaveLength(5);

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(mutates[OPTIMISATION]).toHaveBeenCalledTimes(1);
    expect(mutates[CARE_CASCADE]).not.toHaveBeenCalled();
    expect(mutates[REGISTRANTS]).not.toHaveBeenCalled();
  });

  it('shows no figure on a tile, and names the section rather than its count, when the registrant counts fail', async () => {
    await signIn(REGISTRANTS);
    renderPage();

    expect(await screen.findByText('Active registrants could not load')).toBeInTheDocument();
    expect(screen.getByText('Registrant status could not load')).toBeInTheDocument();
    expect(texts('dashboard-tile').slice(0, 2)).toEqual(['–Registeredcould not load', '–Activecould not load']);
    expect(texts('dashboard-tile')[2]).toBe('3On secondary prophylaxis75% of active RHD');
  });

  it('names the waitlist rather than its count when the waitlist counts fail', async () => {
    await signIn(DASHBOARD_WAITLIST);
    renderPage();

    expect(await screen.findByText('Procedural waitlist could not load')).toBeInTheDocument();
    expect(texts('dashboard-tile')[3]).toBe('–Waiting for a procedurecould not load');
  });

  it('still draws the recommendation figures in the waitlist when only the waitlist counts fail', async () => {
    await signIn(DASHBOARD_WAITLIST);
    renderPage();

    await screen.findByText('Procedural waitlist could not load');
    const waitlist = exportSection('waitlist');
    expect(within(waitlist).getByText('Procedural waitlist could not load')).toBeInTheDocument();
    expect(
      within(waitlist)
        .getAllByTestId('dashboard-procedure-measure')
        .map((row) => row.textContent),
    ).toEqual(['Latest recommendations carried out25%1 done, 3 still waiting, of 4 recommendations']);
    expect(within(waitlist).queryByTestId('dashboard-performed')).not.toBeInTheDocument();

    await userEvent.click(within(waitlist).getByRole('button', { name: 'Try again' }));

    expect(mutates[DASHBOARD_WAITLIST]).toHaveBeenCalledTimes(1);
    expect(mutates[OPTIMISATION]).not.toHaveBeenCalled();
  });

  it('draws no recommendation figures from a failed optimisation report that kept its earlier rows', async () => {
    await signIn(DASHBOARD_WAITLIST);
    const loaded = vi.mocked(useReportDataset).getMockImplementation();
    vi.mocked(useReportDataset).mockImplementation((report, params) => ({
      ...loaded(report, params),
      ...(report === OPTIMISATION && { error: new Error('The server did not answer') }),
    }));
    renderPage();

    expect(await screen.findByText('Medical optimisation could not load')).toBeInTheDocument();
    expect(screen.getByText('Procedural waitlist could not load')).toBeInTheDocument();
    expect(screen.queryByTestId('dashboard-procedure-measure')).not.toBeInTheDocument();

    await userEvent.click(within(exportSection('waitlist')).getByRole('button', { name: 'Try again' }));

    expect(mutates[DASHBOARD_WAITLIST]).toHaveBeenCalledTimes(1);
  });

  it('says the waitlist could not load while the optimisation report is still loading', async () => {
    await signIn(DASHBOARD_WAITLIST);
    const loaded = vi.mocked(useReportDataset).getMockImplementation();
    vi.mocked(useReportDataset).mockImplementation((report, params) => ({
      ...loaded(report, params),
      ...(report === OPTIMISATION && { rows: [], isLoading: true }),
    }));
    renderPage();

    expect(await screen.findByText('Procedural waitlist could not load')).toBeInTheDocument();
  });

  it('says a chart within a section has nobody to count, rather than drawing it empty', async () => {
    await signIn(undefined, {
      [DIAGNOSES]: [{ breakdown: 'category', category: 'Normal', details: null, patients: 1 }],
    });
    renderPage();

    expect(await screen.findAllByTestId('dashboard-screening-step')).toHaveLength(3);
    expect(screen.getAllByText('No patients to count')).toHaveLength(1);
    expect(screen.queryByTestId('dashboard-screening-details')).not.toBeInTheDocument();
  });

  it('tries again only the screening report that failed', async () => {
    await signIn(DIAGNOSES);
    renderPage();

    expect(await screen.findByText('Screening cascade could not load')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(mutates[DIAGNOSES]).toHaveBeenCalledTimes(1);
    expect(mutates[SCREENING]).not.toHaveBeenCalled();
  });

  it('reads the prophylaxis tile by its step, and says when the cascade does not report it', async () => {
    await signIn(undefined, {
      [CARE_CASCADE]: [
        { step: 'Active', patients: 4 },
        { step: 'Initiated', patients: 2 },
      ],
    });
    renderPage();

    expect(await screen.findAllByTestId('dashboard-tile')).toHaveLength(4);
    expect(texts('dashboard-tile')[2]).toBe('–On secondary prophylaxisnot reported');
  });

  it('colours each urgency by its number, whichever urgencies the clinic has', async () => {
    await signIn(undefined, {
      [DASHBOARD_WAITLIST]: [
        recommendations('Balloon valvuloplasty', URGENT, 1),
        { breakdown: 'total', procedure: 'All', urgency: null, patients: 1, recommendations: 1 },
      ],
    });
    renderPage();

    await screen.findByText(/^Procedural waitlist: 1 of /);
    expect(keyColours('Urgency')).toEqual({ [URGENT]: '#eb6200' });
  });

  it('colours two urgencies with one number apart, and heads a phone table by the numbers only when they differ', async () => {
    const waitlistOf = (...urgencies: Array<string>) => ({
      [DASHBOARD_WAITLIST]: [
        ...urgencies.map((urgency) => recommendations('Balloon valvuloplasty', urgency, 1)),
        { breakdown: 'total', procedure: 'All', urgency: null, patients: 2, recommendations: 2 },
      ],
    });
    await signIn(undefined, waitlistOf('2 - within 1 month', URGENT));
    const { unmount } = renderPage();

    await screen.findByText(/^Procedural waitlist: 2 of /);
    expect(keyColours('Urgency')).toEqual({ '2 - within 1 month': '#8a3800', [URGENT]: '#eb6200' });
    unmount();

    vi.mocked(useLayoutType).mockReturnValue('phone');
    const view = renderPage();
    await screen.findAllByTestId('dashboard-waitlist-row');
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Procedure',
      '2 - within 1 month',
      URGENT,
    ]);
    view.unmount();

    await signIn(undefined, waitlistOf('1: emergent (24 hours)', URGENT));
    renderPage();
    await screen.findAllByTestId('dashboard-waitlist-row');
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual(['Procedure', '1', '2']);
    expect(screen.getByText(`1: emergent (24 hours), ${URGENT}`)).toBeInTheDocument();
  });

  it('keeps drawing a chart with the same data, rather than redrawing it, when another part of the page changes', async () => {
    await signIn();
    renderPage();
    await screen.findAllByTestId('dashboard-status');
    const drawn = vi
      .mocked(DonutChart)
      .mock.calls.map(([props]) => props)
      .filter((props) => props.options?.accessibility?.svgAriaLabel === 'Registrant status');

    await userEvent.click(screen.getByRole('button', { name: 'Show as a table' }));

    const redrawn = vi
      .mocked(DonutChart)
      .mock.calls.map(([props]) => props)
      .filter((props) => props.options?.accessibility?.svgAriaLabel === 'Registrant status')
      .at(-1);
    expect(redrawn.data).toBe(drawn.at(-1).data);
    expect(redrawn.options).toBe(drawn.at(-1).options);
  });

  it('names the clinic opened at by the session location when it is not among the clinics listed, never by its uuid', async () => {
    await signIn(undefined, {}, { uuid: 'arua', display: 'Arua RRH', tags: [{ display: 'RHD Tertiary' }] });
    renderPage();

    expect(await screen.findAllByText('Nobody at Arua RRH to count')).toHaveLength(7);
    expect(await screen.findByText('No screening counts entered for Arua RRH in the period')).toBeInTheDocument();
    expect(screen.queryByText(/arua to count/)).not.toBeInTheDocument();
    // Two are in screening tabs not open yet.
    expect(screen.getAllByRole('button', { name: 'Show all clinics', hidden: true })).toHaveLength(8);
  });

  it('collapses a section to its title, and opens it collapsed again next time in this browser', async () => {
    await signIn();
    const { unmount } = renderPage();

    expect((await screen.findAllByTestId('dashboard-status'))[0]).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Collapse Registrant status' }));
    expect(screen.getAllByTestId('dashboard-status')[0]).not.toBeVisible();
    expect(screen.getAllByTestId('dashboard-cascade-step')[0]).toBeVisible();
    unmount();

    renderPage();
    expect((await screen.findAllByTestId('dashboard-status'))[0]).not.toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Expand Registrant status' }));
    expect(screen.getAllByTestId('dashboard-status')[0]).toBeVisible();
  });

  it('holds the screening cascade, the monthly counts and the registrations in tabs of one Screening card', async () => {
    await signIn();
    renderPage();

    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Screening cascade',
      'Screening counts',
      'Screening, from registrations',
    ]);
    expect(screen.getAllByTestId('dashboard-screening-step')[0]).toBeVisible();
    await userEvent.click(tabs[1]);
    expect(await screen.findAllByTestId('dashboard-screening-tile')).not.toHaveLength(0);
    expect(screen.getAllByTestId('dashboard-screening-tile')[0]).toBeVisible();
  });

  it('reads the prophylaxis tile from the step the older cascade report names Prescribed Prophylaxis', async () => {
    await signIn(undefined, {
      [CARE_CASCADE]: [
        { step: 'Active', patients: 4 },
        { step: 'Prescribed Prophylaxis', patients: 3 },
      ],
    });
    renderPage();

    expect(await screen.findAllByTestId('dashboard-tile')).toHaveLength(4);
    expect(texts('dashboard-tile')[2]).toBe('3On secondary prophylaxis75% of active RHD');
  });

  it('gives no share on the prophylaxis tile when the cascade does not report its active RHD', async () => {
    await signIn(undefined, { [CARE_CASCADE]: [{ step: 'Prescribed', patients: 3 }] });
    renderPage();

    expect(await screen.findAllByTestId('dashboard-tile')).toHaveLength(4);
    expect(texts('dashboard-tile')[2]).toBe('3On secondary prophylaxisactive RHD not reported');
  });

  it('colours an urgency with no number apart from the numbered ones', async () => {
    await signIn(undefined, {
      [DASHBOARD_WAITLIST]: [
        recommendations('Balloon valvuloplasty', URGENT, 1),
        recommendations('Balloon valvuloplasty', 'Not given', 1),
        { breakdown: 'total', procedure: 'All', urgency: null, patients: 2, recommendations: 2 },
      ],
    });
    renderPage();

    await screen.findByText(/^Procedural waitlist: 2 of /);
    expect(keyColours('Urgency')).toEqual({ [URGENT]: '#eb6200', 'Not given': '#8d8d8d' });
  });

  it('reads the registrants and the waitlist from their count reports, as of the date, never every registry row', async () => {
    await signIn();
    renderPage();

    fireEvent.change(await screen.findByLabelText('Figures as of'), { target: { value: '2026-01-15' } });

    expect(paramsOf(REGISTRANTS)).toEqual({ endDate: '2026-01-15' });
    expect(paramsOf(DASHBOARD_WAITLIST)).toEqual({ endDate: '2026-01-15' });
    expect(vi.mocked(useReportDataset).mock.calls.map(([report]) => report)).not.toContain(REGISTRY);
    expect(vi.mocked(useReportDataset).mock.calls.map(([report]) => report)).not.toContain(WAITLIST);
  });

  it('prints the balloon valvuloplasties and surgeries performed in the year to the date', async () => {
    await signIn();
    renderPage();

    expect(await screen.findByTestId('dashboard-performed')).toHaveTextContent(
      'Performed in the 12 months to the date shown: mitral balloon valvuloplasty 2, surgery 1',
    );
  });

  it('holds a clinic-limited administrator at All to the clinics on their account', async () => {
    await signIn(undefined, {}, undefined, 'gulu,lira');
    renderPage();

    await screen.findAllByTestId('dashboard-tile');
    await vi.waitFor(() => expect(paramsOf(REGISTRANTS)).toEqual({ clinics: 'gulu,lira' }));
    expect(paramsOf(DASHBOARD_WAITLIST)).toEqual({ clinics: 'gulu,lira' });
    expect(paramsOf(SCREENING)).toEqual({ clinics: 'gulu,lira' });
    expect(paramsOf(DIAGNOSES)).toEqual({ clinics: 'gulu,lira' });
  });

  it('counts nobody for a clinic-limited administrator with no clinic on their account', async () => {
    await signIn(undefined, {}, undefined, '');
    renderPage();

    expect(await screen.findAllByText('No patients to count')).not.toHaveLength(0);
    const evaluated = vi.mocked(useReportDataset).mock.calls.map(([report]) => report);
    expect(evaluated).not.toContain(REGISTRANTS);
    expect(evaluated).not.toContain(DASHBOARD_WAITLIST);
    expect(evaluated).not.toContain(SCREENING);
    expect(evaluated).not.toContain(DIAGNOSES);
    expect(texts('dashboard-tile').slice(0, 2)).toEqual(['0Registeredevery status', '0Activeenrolled and alive']);
  });

  it("evaluates no registrant, waitlist or screening count while a clinic-limited administrator's clinics are read", async () => {
    await signIn(undefined, {}, undefined, 'gulu');
    const answer = vi.mocked(openmrsFetch).getMockImplementation();
    vi.mocked(openmrsFetch).mockImplementation(((url: string, ...rest: Array<unknown>) =>
      url.includes('?v=custom:(display)') ? new Promise(() => {}) : answer(url, ...rest)) as never);
    renderPage();

    await screen.findAllByTestId('dashboard-tile');
    const evaluated = vi.mocked(useReportDataset).mock.calls.map(([report]) => report);
    expect(evaluated).not.toContain(REGISTRANTS);
    expect(evaluated).not.toContain(DASHBOARD_WAITLIST);
    expect(evaluated).not.toContain(SCREENING);
    expect(evaluated).not.toContain(DIAGNOSES);
    expect(texts('dashboard-tile')[0]).toBe('Registered');
    // Fails if the screening reports lose whileLimitRead and the cascade shows its empty state.
    expect(exportSection('screeningCascade')).not.toHaveTextContent('No patients to count');
    // eslint-disable-next-line testing-library/no-node-access
    expect(exportSection('screeningCascade').querySelector('.cds--skeleton__text')).toBeInTheDocument();
  });

  it('holds a clinic-limited administrator to their clinics at a clinic chosen, too, such as one they are signed in at', async () => {
    await signIn(
      undefined,
      {},
      { uuid: 'arua', display: 'Arua RRH', tags: [{ display: 'RHD Tertiary' }] },
      'gulu,lira',
    );
    renderPage();

    await screen.findAllByTestId('dashboard-tile');
    await vi.waitFor(() => expect(paramsOf(REGISTRANTS)).toEqual({ cardiacClinic: 'arua', clinics: 'gulu,lira' }));
    expect(paramsOf(DASHBOARD_WAITLIST)).toEqual({ cardiacClinic: 'arua', clinics: 'gulu,lira' });
    expect(paramsOf(SCREENING)).toEqual({ cardiacClinic: 'arua', clinics: 'gulu,lira' });
    expect(paramsOf(DIAGNOSES)).toEqual({ cardiacClinic: 'arua', clinics: 'gulu,lira' });
  });

  it('prints the procedures performed even when nobody is waiting', async () => {
    await signIn(undefined, {
      [DASHBOARD_WAITLIST]: [
        { breakdown: 'total', procedure: 'All', urgency: null, patients: 0, recommendations: 0 },
        {
          breakdown: 'performed',
          procedure: 'Mitral balloon valvuloplasty',
          urgency: null,
          patients: 1,
          recommendations: 1,
        },
        { breakdown: 'performed', procedure: 'Surgery', urgency: null, patients: 0, recommendations: 0 },
      ],
    });
    renderPage();

    expect(await screen.findByTestId('dashboard-performed')).toHaveTextContent('mitral balloon valvuloplasty 1');
  });

  it("shows Adherent as a share of Initiated BPG under the older cascade report's step names", async () => {
    await signIn(undefined, {
      [CARE_CASCADE]: [
        { step: 'Active', patients: 4 },
        { step: 'Initiated BPG', patients: 4 },
        { step: 'Adherent', patients: 1 },
      ],
    });
    renderPage();

    expect(await screen.findAllByTestId('dashboard-cascade-step')).toHaveLength(3);
    expect(texts('dashboard-cascade-step')).toEqual(['active4', 'initiated4100%', 'adherentEightyPercent125%']);
  });

  describe('the disease filter on Active registrants', () => {
    const registrantCalls = () =>
      vi
        .mocked(useReportDataset)
        .mock.calls.filter(([uuid]) => uuid === REGISTRANTS)
        .map(([, params]) => params);

    it('counts the sex, age and disease of the active registrants with the disease chosen, and leaves the tiles and status as they are', async () => {
      await signIn();
      renderPage();
      await screen.findByText('Active registrants: 3');
      await screen.findByRole('option', { name: 'Rheumatic Heart Disease/Rheumatic Fever' });
      vi.mocked(useReportDataset).mockClear();

      await userEvent.selectOptions(screen.getByLabelText('Disease'), 'Rheumatic Heart Disease/Rheumatic Fever');

      expect(await screen.findByText('Active registrants: 1')).toBeInTheDocument();
      expect(texts('dashboard-sex')).toEqual(['Female1100%']);
      expect(texts('dashboard-age')).toEqual(['1100%10-19']);
      expect(texts('dashboard-category')).toEqual(['RHD B1']);
      expect(texts('dashboard-tile')).toContain('3Activeenrolled and alive');
      expect(texts('dashboard-status')).toEqual(['Active375%', 'Voluntary inactivity125%']);
      expect(registrantCalls()).toContainEqual({ category: 'rhd-category' });
      expect(registrantCalls()).toContainEqual({});
      await vi.waitFor(() => expect(window.location.search).toContain('category=rhd-category'));
    });

    it('lists only the Category at Diagnosis answers, and every active registrant again on All diseases', async () => {
      await signIn();
      window.history.replaceState(null, '', '/openmrs/spa/home/act-dashboard?category=rhd-category');
      renderPage();

      expect(await screen.findByText('Active registrants: 1')).toBeInTheDocument();
      const options = within(screen.getByLabelText('Disease')).getAllByRole('option');
      expect(options.map((option) => option.textContent)).toEqual([
        'All diseases',
        'Rheumatic Heart Disease/Rheumatic Fever',
        'Congenital heart disease',
      ]);

      await userEvent.selectOptions(screen.getByLabelText('Disease'), 'All diseases');
      expect(await screen.findByText('Active registrants: 3')).toBeInTheDocument();
      expect(texts('dashboard-sex')).toEqual(['Female267%', 'Male133%']);
    });

    it('counts every disease, and offers no disease chip, for a category no answer names, such as an old link carries', async () => {
      await signIn(undefined, { [REGISTRANT_PATIENTS]: [patientRow('Akello Atoo', 'Female')] });
      window.history.replaceState(
        null,
        '',
        '/openmrs/spa/home/act-dashboard?category=retired-category&figure=registrants&breakdown=sex&label=Female',
      );
      renderPage();

      await vi.waitFor(() => expect(paramsOf(REGISTRANT_PATIENTS)).toEqual({ breakdown: 'sex', label: 'Female' }));
      expect(screen.queryByRole('button', { name: /Disease:/ })).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: /^Back to the Dashboard\b/ }));
      expect(await screen.findByText('Active registrants: 3')).toBeInTheDocument();
      expect(screen.getByLabelText('Disease')).toHaveValue('');
      expect(vi.mocked(useReportDataset).mock.calls.some(([, params]) => params?.category)).toBe(false);
    });

    it("waits for the disease choices before listing a linked sex, age or disease figure's patients", async () => {
      await signIn(undefined, { [REGISTRANT_PATIENTS]: [patientRow('Akello Atoo', 'Female')] });
      conceptAnswers(() => new Promise(() => {}));
      window.history.replaceState(
        null,
        '',
        '/openmrs/spa/home/act-dashboard?category=rhd-category&figure=registrants&breakdown=sex&label=Female',
      );
      renderPage();

      expect(await screen.findByText(/Opened from the Dashboard/)).toBeInTheDocument();
      expect(vi.mocked(useReportDataset).mock.calls.filter(([uuid]) => uuid === REGISTRANT_PATIENTS)).toEqual([]);
      expect(screen.queryByRole('button', { name: /^Download CSV\b/ })).not.toBeInTheDocument();
    });

    it("says a linked sex, age or disease figure's patients could not load when the disease choices fail", async () => {
      await signIn(undefined, { [REGISTRANT_PATIENTS]: [patientRow('Akello Atoo', 'Female')] });
      conceptAnswers(() => Promise.reject(new Error('Privileges required: Get Concepts')));
      window.history.replaceState(
        null,
        '',
        '/openmrs/spa/home/act-dashboard?category=rhd-category&figure=registrants&breakdown=sex&label=Female',
      );
      renderPage();

      expect(await screen.findByText('Could not load the patients behind this figure')).toBeInTheDocument();
      expect(vi.mocked(useReportDataset).mock.calls.filter(([uuid]) => uuid === REGISTRANT_PATIENTS)).toEqual([]);
    });

    it('says the Active registrants could not load when the disease choices fail, rather than counting every disease', async () => {
      await signIn();
      conceptAnswers(() => Promise.reject(new Error('Privileges required: Get Concepts')));
      window.history.replaceState(null, '', '/openmrs/spa/home/act-dashboard?category=rhd-category');
      renderPage();

      expect(await screen.findByText('Active registrants could not load')).toBeInTheDocument();
      expect(screen.queryAllByTestId('dashboard-sex')).toHaveLength(0);
      expect(texts('dashboard-tile')).toContain('3Activeenrolled and alive');
    });

    it('says nobody has the disease chosen, rather than drawing empty charts', async () => {
      await signIn();
      window.history.replaceState(null, '', '/openmrs/spa/home/act-dashboard?category=congenital-category');
      renderPage();

      expect(await screen.findByText('Active registrants: 0')).toBeInTheDocument();
      expect(screen.queryAllByTestId('dashboard-sex')).toHaveLength(0);
      expect(screen.getByText(/Nobody with Congenital heart disease to count/)).toBeInTheDocument();
    });

    it("opens a count's patients with the disease, and Back returns to the Dashboard still filtered", async () => {
      await signIn(undefined, { [REGISTRANT_PATIENTS]: [patientRow('Akello Atoo', 'Female')] });
      window.history.replaceState(null, '', '/openmrs/spa/home/act-dashboard?category=rhd-category');
      renderPage();
      await screen.findByText('Active registrants: 1');

      await userEvent.click(within(screen.getAllByTestId('dashboard-sex')[0]).getByRole('link'));

      expect(
        await screen.findByText(/^Opened from the Dashboard: Active registrants, Female, 1 patient/),
      ).toBeInTheDocument();
      expect(paramsOf(REGISTRANT_PATIENTS)).toEqual({
        breakdown: 'sex',
        label: 'Female',
        category: 'rhd-category',
      });
      expect(
        screen.getByRole('button', { name: /Disease: Rheumatic Heart Disease\/Rheumatic Fever/ }),
      ).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: /^Back to the Dashboard\b/ }));
      expect(await screen.findByLabelText('Disease')).toHaveValue('rhd-category');
      expect(await screen.findByText('Active registrants: 1')).toBeInTheDocument();
    });

    it('widens a removed figure chip to every active registrant, and a removed disease chip to every disease', async () => {
      await signIn(undefined, { [REGISTRANT_PATIENTS]: [patientRow('Akello Atoo', 'Female')] });
      window.history.replaceState(
        null,
        '',
        '/openmrs/spa/home/act-dashboard?category=rhd-category&figure=registrants&breakdown=sex&label=Female',
      );
      renderPage();

      await userEvent.click(await screen.findByRole('button', { name: /Disease: Rheumatic Heart Disease/ }));
      await vi.waitFor(() => expect(paramsOf(REGISTRANT_PATIENTS)).toEqual({ breakdown: 'sex', label: 'Female' }));

      window.history.replaceState(
        null,
        '',
        '/openmrs/spa/home/act-dashboard?category=rhd-category&figure=registrants&breakdown=sex&label=Female',
      );
      window.dispatchEvent(new PopStateEvent('popstate'));
      await userEvent.click(await screen.findByRole('button', { name: /Active registrants: Female/ }));
      await vi.waitFor(() => expect(paramsOf(REGISTRANT_PATIENTS)).toEqual({ breakdown: 'active' }));
      expect(screen.queryByRole('button', { name: /Disease:/ })).not.toBeInTheDocument();
    });
  });

  describe('the patients behind a figure', () => {
    const figureRows = {
      [REGISTRANT_PATIENTS]: [patientRow('Akello Atoo', 'Voluntary inactivity')],
      [WAITLIST_PATIENTS]: [patientRow('Okot Ojok', 'Mitral valve repair/replacement, 2: urgent (60 days/2 months)')],
      [OPTIMISATION_PATIENTS]: [
        patientRow('Lakot Lamwaka', 'Done', '2026-10-01'),
        patientRow('Lakot Lamwaka', 'Done', '2026-07-01'),
      ],
    };

    it("shows the cascade's step labels on its bars and steps, and still opens a step by its own name", async () => {
      await signIn(undefined, figureRows);
      renderPage();

      const steps = await screen.findAllByTestId('dashboard-cascade-step');
      expect(steps.map((step) => step.firstChild.textContent)).toEqual([
        'active',
        'prescribed',
        'initiated',
        'coveredToday',
        'adherentEightyPercent',
      ]);
      expect(chartData(SimpleBarChart, 'RHD care cascade').map(({ group }) => group)).toEqual([
        'active',
        'prescribed',
        'initiated',
        'coveredToday',
        'adherentEightyPercent',
      ]);
      const { color } = chartOptions(SimpleBarChart, 'RHD care cascade') as unknown as { color: { scale: object } };
      expect(color.scale).toHaveProperty('prescribed');
      expect(within(steps[1]).getByRole('link')).toHaveAttribute(
        'href',
        expect.stringContaining('figure=cascade&step=Prescribed'),
      );
    });

    it('shows its own name for a waitlist procedure or urgency left out, and still opens it by that name', async () => {
      await signIn(undefined, {
        ...figureRows,
        [DASHBOARD_WAITLIST]: [
          { breakdown: 'open', procedure: null, urgency: null, patients: 1, recommendations: 1 },
          recommendations('Surgery', URGENT, 1),
          { breakdown: 'total', procedure: 'All', urgency: null, patients: 2, recommendations: 2 },
        ],
      });
      renderPage();

      expect(await screen.findAllByTestId('dashboard-waitlist-total')).toHaveLength(2);
      expect(texts('dashboard-waitlist-total')).toEqual(['Not given1', 'Surgery1']);
      expect(segmentsOf('dashboard-waitlist-total')).toEqual([['Not given: 1'], [`${URGENT}: 1`]]);
      await userEvent.click(screen.getAllByRole('button', { name: 'Show as a table' })[0]);
      expect(screen.getByRole('columnheader', { name: 'Not given' })).toBeInTheDocument();
      expect(screen.getByRole('cell', { name: 'Not given' })).toBeInTheDocument();

      await userEvent.click(within(screen.getAllByTestId('dashboard-waitlist-row')[0]).getByRole('link'));
      expect(await screen.findByText(/Procedural waitlist, Not given, Not given/)).toBeInTheDocument();
      expect(paramsOf(WAITLIST_PATIENTS)).toEqual({
        breakdown: 'open',
        procedure: 'Not given',
        urgency: 'Not given',
      });
    });

    it('opens from a count with a banner, chips and the rows, and Back returns to the Dashboard as it was', async () => {
      await signIn(undefined, figureRows);
      renderPage();
      await userEvent.selectOptions(await screen.findByLabelText('Cardiac clinic'), 'lira');
      await screen.findByText('Active registrants: 1');

      const statusRow = (await screen.findAllByTestId('dashboard-status'))[0];
      await userEvent.click(within(statusRow).getByRole('link'));

      expect(
        await screen.findByText(/^Opened from the Dashboard: Registrant status, Active, 1 patient/),
      ).toBeInTheDocument();
      expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toContain('Registrant status');
      expect(paramsOf(REGISTRANT_PATIENTS)).toEqual({
        cardiacClinic: 'lira',
        breakdown: 'status',
        label: 'Active',
      });
      expect(screen.getByRole('button', { name: /Registrant status: Active/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Cardiac clinic: Lira RRH/ })).toBeInTheDocument();
      const patientCell = within(screen.getByRole('row', { name: /rhd-Akello Atoo/ })).getAllByRole('cell')[0];
      expect(patientCell).toHaveTextContent('Akello Atoorhd-Akello Atoo');
      expect(within(patientCell).getByRole('link', { name: 'Akello Atoo' })).toBeInTheDocument();
      expect(screen.queryByRole('columnheader', { name: 'ACT ID' })).not.toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: /^Back to the Dashboard\b/ }));

      expect(await screen.findByLabelText('Cardiac clinic')).toHaveValue('lira');
      expect(screen.queryByText(/Opened from the Dashboard/)).not.toBeInTheDocument();
    });

    it('widens the list as a chip is removed: an Active registrants figure to every active registrant, the clinic to every clinic', async () => {
      await signIn(undefined, figureRows);
      window.history.replaceState(
        null,
        '',
        '/openmrs/spa/home/act-dashboard?cardiacClinic=lira&figure=registrants&breakdown=sex&label=Female',
      );
      renderPage();

      await userEvent.click(await screen.findByRole('button', { name: /Active registrants: Female/ }));
      await vi.waitFor(() =>
        expect(paramsOf(REGISTRANT_PATIENTS)).toEqual({
          cardiacClinic: 'lira',
          breakdown: 'active',
        }),
      );
      expect(screen.getByText(/^Opened from the Dashboard: Active, 1 patient/)).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: /Cardiac clinic: Lira RRH/ }));
      await vi.waitFor(() => expect(paramsOf(REGISTRANT_PATIENTS)).toEqual({ breakdown: 'active' }));
    });

    it('offers no figure chip on a figure already widened at a clinic and a past date, and sends its report no asOf', async () => {
      await signIn(undefined, figureRows);
      window.history.replaceState(
        null,
        '',
        '/openmrs/spa/home/act-dashboard?cardiacClinic=lira&asOf=2026-01-15&figure=registrants&breakdown=registered',
      );
      renderPage();

      expect(await screen.findByRole('button', { name: /Cardiac clinic: Lira RRH/ })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Registered/ })).not.toBeInTheDocument();
      expect(paramsOf(REGISTRANT_PATIENTS)).toEqual({
        endDate: '2026-01-15',
        cardiacClinic: 'lira',
        breakdown: 'registered',
      });
    });

    it('hands the banner and the date chip their values unescaped, as a procedure or a formatted date can carry a slash', async () => {
      const t = vi.spyOn(useTranslation(), 't');
      await signIn(undefined, figureRows);
      window.history.replaceState(
        null,
        '',
        '/openmrs/spa/home/act-dashboard?asOf=2026-01-15&figure=waitlist&breakdown=open&procedure=Mitral%20valve%20repair%2Freplacement',
      );
      renderPage();

      await screen.findByText(/^Opened from the Dashboard: /);
      expect(t).toHaveBeenCalledWith(
        'openedFromTheDashboard',
        expect.any(String),
        expect.objectContaining({
          figure: 'Procedural waitlist, Mitral valve repair/replacement',
          interpolation: { escapeValue: false },
        }),
      );
      expect(t).toHaveBeenCalledWith(
        'asOfDate',
        expect.any(String),
        expect.objectContaining({ date: '15-Jan-2026', interpolation: { escapeValue: false } }),
      );
      t.mockRestore();
    });

    it('lists consultations, not patients, behind the consultations figure, and says so', async () => {
      await signIn(undefined, figureRows);
      renderPage();

      const [consultations] = await screen.findAllByTestId('dashboard-measure-count');
      await userEvent.click(within(consultations).getByRole('link'));

      expect(
        await screen.findByText(
          /^Opened from the Dashboard: Medical optimisation, Consultation visits in the last year, 2 consultations/,
        ),
      ).toBeInTheDocument();
      expect(paramsOf(OPTIMISATION_PATIENTS)).toEqual({ measure: 'consultations' });
      expect(screen.queryByRole('button', { name: /^Medical optimisation: / })).not.toBeInTheDocument();
      const headers = screen.getAllByRole('columnheader').map((header) => header.textContent);
      expect(headers).toContain('Consultation visits in the last year');
      expect(headers).not.toContain('Medical optimisation');
    });

    it("shows a consultation's date as the framework writes dates, and keeps DD/MM/YYYY in the CSV", async () => {
      await signIn(undefined, figureRows);
      await signInWith(['App: act.dashboard', 'Task: act.lists.export']);
      renderPage();

      const [consultations] = await screen.findAllByTestId('dashboard-measure-count');
      await userEvent.click(within(consultations).getByRole('link'));

      const [first] = await screen.findAllByTestId('dashboard-figure-row');
      expect(within(first).getByText('01-Oct-2026')).toBeInTheDocument();
      expect(within(first).queryByText('01/10/2026')).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: /^Download CSV\b/ }));
      await vi.waitFor(() => expect(downloadCsv).toHaveBeenCalled());
      expect(vi.mocked(downloadCsv).mock.calls.at(-1)[2][0].at(-1)).toBe('01/10/2026');
    });

    it('names the Procedural waitlist as where a list opened from its recommendation figures came from', async () => {
      await signIn(undefined, figureRows);
      renderPage();

      const [done] = await screen.findAllByTestId('dashboard-procedure-measure');
      await userEvent.click(within(done).getByRole('link', { name: '1' }));

      expect(
        await screen.findByText(
          /^Opened from the Dashboard: Procedural waitlist, Latest recommendations carried out, /,
        ),
      ).toBeInTheDocument();
      expect(paramsOf(OPTIMISATION_PATIENTS)).toEqual(
        expect.objectContaining({ measure: 'interventions', outcome: 'done' }),
      );
      // Its Done and Not done values are the measure's, so the column is headed by the measure.
      const headers = screen.getAllByRole('columnheader').map((header) => header.textContent);
      expect(headers).toContain('Latest recommendations carried out');
      expect(headers).not.toContain('Procedural waitlist');
    });

    it('widens a performed figure to every procedure performed, not to the open waitlist', async () => {
      await signIn(undefined, figureRows);
      window.history.replaceState(
        null,
        '',
        '/openmrs/spa/home/act-dashboard?figure=waitlist&breakdown=performed&procedure=Surgery',
      );
      renderPage();

      await userEvent.click(await screen.findByRole('button', { name: /Performed in the 12 months: Surgery/ }));

      await vi.waitFor(() => expect(paramsOf(WAITLIST_PATIENTS)).toEqual({ breakdown: 'performed' }));
      expect(
        screen.getByText(/^Opened from the Dashboard: Performed in the 12 months, 1 recommendation/),
      ).toBeInTheDocument();
    });

    it('widens a registrant status figure to every registrant', async () => {
      await signIn(undefined, figureRows);
      window.history.replaceState(
        null,
        '',
        '/openmrs/spa/home/act-dashboard?figure=registrants&breakdown=status&label=Deceased',
      );
      renderPage();

      await userEvent.click(await screen.findByRole('button', { name: /Registrant status: Deceased/ }));

      await vi.waitFor(() => expect(paramsOf(REGISTRANT_PATIENTS)).toEqual({ breakdown: 'registered' }));
    });

    it('offers no figure chip on the waiting for a procedure figure, which is already the whole waitlist', async () => {
      await signIn(undefined, figureRows);
      window.history.replaceState(null, '', '/openmrs/spa/home/act-dashboard?figure=waitlist&breakdown=total');
      renderPage();

      expect(
        await screen.findByText(/^Opened from the Dashboard: Waiting for a procedure, 1 patient/),
      ).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Waiting for a procedure/ })).not.toBeInTheDocument();
    });

    it('offers no figure chip on the cascade Active step, which the report reads as no step', async () => {
      await signIn(undefined, figureRows);
      window.history.replaceState(null, '', '/openmrs/spa/home/act-dashboard?figure=cascade&step=Active');
      renderPage();

      expect(await screen.findByText(/^Opened from the Dashboard: RHD care cascade, active/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^RHD care cascade/ })).not.toBeInTheDocument();
    });

    it.each([
      ['Prescribed', 'prescribed'],
      ['Initiated BPG', 'initiated'],
    ])('names cascade step %s on its chip by the label its bar shows', async (step, label) => {
      await signIn(undefined, figureRows);
      window.history.replaceState(
        null,
        '',
        `/openmrs/spa/home/act-dashboard?${new URLSearchParams({ figure: 'cascade', step })}`,
      );
      renderPage();

      expect(
        await screen.findByRole('button', { name: new RegExp(`^RHD care cascade: ${label}`) }),
      ).toBeInTheDocument();
    });

    it("names the cascade's Active step by its configured label once widened, as its bar does", async () => {
      await signIn(undefined, figureRows, undefined, undefined, {
        careCascade: {
          report: '9c6751ae-65fc-5f25-9aa6-8c65cb1dff68',
          reportUrl: '${openmrsSpaBase}/reports',
          steps: [
            { step: 'Active', label: 'Active RHD' },
            { step: 'Prescribed', label: 'Prescribed' },
          ],
        },
      });
      window.history.replaceState(null, '', '/openmrs/spa/home/act-dashboard?figure=cascade&step=Prescribed');
      renderPage();

      await userEvent.click(await screen.findByRole('button', { name: /^RHD care cascade: Prescribed/ }));

      expect(await screen.findByText(/^Opened from the Dashboard: RHD care cascade, Active RHD/)).toBeInTheDocument();
    });

    it('widens a later cascade step to the Active step, and offers no figure chip there', async () => {
      await signIn(undefined, figureRows);
      window.history.replaceState(null, '', '/openmrs/spa/home/act-dashboard?figure=cascade&step=Prescribed');
      renderPage();

      await userEvent.click(await screen.findByRole('button', { name: /^RHD care cascade: prescribed/ }));

      expect(await screen.findByText(/^Opened from the Dashboard: RHD care cascade, active/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^RHD care cascade/ })).not.toBeInTheDocument();
    });

    it.each([
      ['age', '0-4'],
      ['disease', 'RHD'],
    ])('widens an Active registrants %s figure to every active registrant', async (breakdown, label) => {
      await signIn(undefined, figureRows);
      window.history.replaceState(
        null,
        '',
        `/openmrs/spa/home/act-dashboard?figure=registrants&breakdown=${breakdown}&label=${label}`,
      );
      renderPage();

      await userEvent.click(await screen.findByRole('button', { name: new RegExp(`Active registrants: ${label}`) }));

      await vi.waitFor(() => expect(paramsOf(REGISTRANT_PATIENTS)).toEqual({ breakdown: 'active' }));
    });

    it('opens the Dashboard on a figure it does not know, as a stale link can carry', async () => {
      await signIn(undefined, figureRows);
      window.history.replaceState(null, '', '/openmrs/spa/home/act-dashboard?figure=nonsense');
      renderPage();

      expect(await screen.findAllByTestId('dashboard-tile')).toHaveLength(4);
      expect(screen.queryByText(/Opened from the Dashboard/)).not.toBeInTheDocument();
    });

    it("returns to the Dashboard on the browser's Back from a figure", async () => {
      await signIn(undefined, figureRows);
      renderPage();

      await userEvent.click(within((await screen.findAllByTestId('dashboard-tile'))[0]).getByRole('link'));
      expect(await screen.findByText(/^Opened from the Dashboard: Registered/)).toBeInTheDocument();

      window.history.back();

      expect(await screen.findAllByTestId('dashboard-tile')).toHaveLength(4);
      expect(screen.queryByText(/Opened from the Dashboard/)).not.toBeInTheDocument();
    });

    it("links each count to its figure's URL with the Dashboard's filters, and leaves a modified click to the browser", async () => {
      await signIn(undefined, figureRows);
      renderPage();
      await userEvent.selectOptions(await screen.findByLabelText('Cardiac clinic'), 'lira');
      await screen.findByText('Active registrants: 1');

      const link = within(screen.getAllByTestId('dashboard-tile')[0]).getByRole('link');
      expect(link).toHaveAttribute(
        'href',
        '/openmrs/spa/home/act-dashboard?cardiacClinic=lira&figure=registrants&breakdown=registered',
      );

      fireEvent.click(link, { ctrlKey: true });
      expect(screen.queryByText(/Opened from the Dashboard/)).not.toBeInTheDocument();
    });

    it('opens the recommendations of a waitlist procedure and the patients behind the waiting tile', async () => {
      await signIn(undefined, figureRows);
      renderPage();

      const total = (await screen.findAllByTestId('dashboard-waitlist-total'))[1];
      // The row's total, not one of its urgency segments.
      await userEvent.click(within(total).getByRole('link', { name: /^\d+$/ }));
      expect(
        await screen.findByText(/Procedural waitlist, Mitral valve repair\/replacement, 1 recommendation/),
      ).toBeInTheDocument();
      expect(paramsOf(WAITLIST_PATIENTS)).toEqual({
        breakdown: 'open',
        procedure: 'Mitral valve repair/replacement',
      });

      await userEvent.click(screen.getByRole('button', { name: /^Back to the Dashboard\b/ }));
      const waiting = (await screen.findAllByTestId('dashboard-tile'))[3];
      await userEvent.click(within(waiting).getByRole('link'));
      await vi.waitFor(() => expect(paramsOf(WAITLIST_PATIENTS)).toEqual({ breakdown: 'total' }));
    });

    it('makes every count a link: the tiles, status, demographics, cascade, waitlist and medical optimisation', async () => {
      await signIn();
      renderPage();

      await screen.findAllByTestId('dashboard-tile');
      for (const testId of [
        'dashboard-tile',
        'dashboard-status',
        'dashboard-sex',
        'dashboard-age',
        'dashboard-category',
        'dashboard-cascade-step',
        'dashboard-waitlist-total',
        'dashboard-measure',
      ]) {
        screen
          .getAllByTestId(testId)
          .forEach((row) => expect(within(row).getAllByRole('link').length).toBeGreaterThan(0));
      }
      expect(within(screen.getByTestId('dashboard-performed')).getAllByRole('link')).toHaveLength(2);
    });

    it("records the figure's CSV in the download log, with the figure and the Dashboard's filters", async () => {
      await signIn(undefined, figureRows);
      await signInWith(['App: act.dashboard', 'Task: act.lists.export']);
      vi.mocked(useReportDataset).mockImplementation((report) => ({
        columns: [],
        rows: figureRows[String(report)] ?? [],
        today,
        endDate: today,
        isLoading: false,
        error: undefined,
        mutate: vi.fn() as never,
      }));
      window.history.replaceState(
        null,
        '',
        '/openmrs/spa/home/act-dashboard?figure=registrants&breakdown=status&label=Active',
      );
      renderPage();

      await userEvent.click(await screen.findByRole('button', { name: /^Download CSV\b/ }));

      await vi.waitFor(() =>
        expect(vi.mocked(openmrsFetch)).toHaveBeenCalledWith(
          '/ws/rest/v1/actcore/download/record',
          expect.objectContaining({
            body: expect.objectContaining({
              list: 'dashboard:registrants',
              rows: 1,
              identifiers: true,
              filters: expect.objectContaining({ breakdown: 'status', label: 'Active', endDate: today }),
            }),
          }),
        ),
      );
    });

    describe('a long figure', () => {
      const many = Array.from({ length: 12 }, (_, i) =>
        patientRow(`Patient ${String(i + 1).padStart(2, '0')}`, 'Active'),
      );
      const shownNames = () =>
        screen.getAllByTestId('dashboard-figure-row').map((row) => within(row).getByRole('link').textContent);

      async function openLongFigure(rows = many, query = '') {
        await signIn(undefined, { [REGISTRANT_PATIENTS]: rows });
        await signInWith(['App: act.dashboard', 'Task: act.lists.export']);
        window.history.replaceState(
          null,
          '',
          `/openmrs/spa/home/act-dashboard?cardiacClinic=lira&figure=registrants&breakdown=status&label=Active${query}`,
        );
        return renderPage();
      }

      it('puts Download CSV before the table', async () => {
        await openLongFigure();

        const download = await screen.findByRole('button', { name: /^Download CSV\b/ });
        expect(
          download.compareDocumentPosition(screen.getByRole('table')) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
      });

      it('shows the patients a page at a time, and Download CSV still has them all', async () => {
        await openLongFigure();

        await screen.findByText(/^Opened from the Dashboard: Registrant status, Active, 12 patients/);
        expect(shownNames()).toHaveLength(10);
        await userEvent.click(screen.getByRole('button', { name: /next page/i }));
        expect(shownNames()).toEqual(['Patient 11', 'Patient 12']);

        await userEvent.click(screen.getByRole('button', { name: /^Download CSV\b/ }));
        await vi.waitFor(() => expect(downloadCsv).toHaveBeenCalled());
        expect(vi.mocked(downloadCsv).mock.calls.at(-1)[2]).toHaveLength(12);
        expect(vi.mocked(downloadCsv).mock.calls.at(-1)[1].slice(0, 2)).toEqual(['ACT ID', 'Patient']);
        expect(vi.mocked(downloadCsv).mock.calls.at(-1)[2][0].slice(0, 2)).toEqual(['rhd-Patient 01', 'Patient 01']);
      });

      it('offers Download CSV, disabled, and no pages, on a figure with no patients', async () => {
        await openLongFigure([]);

        expect(await screen.findByRole('button', { name: /^Download CSV\b/ })).toBeDisabled();
        expect(screen.queryByRole('button', { name: /next page/i })).not.toBeInTheDocument();
      });

      it('keeps its page when the Dashboard draws again, and starts from page 1 when a chip widens the list', async () => {
        const { rerender } = await openLongFigure();
        await userEvent.click(await screen.findByRole('button', { name: /next page/i }));
        expect(shownNames()).toEqual(['Patient 11', 'Patient 12']);

        rerender(page());
        expect(shownNames()).toEqual(['Patient 11', 'Patient 12']);

        await userEvent.click(screen.getByRole('button', { name: /Cardiac clinic: Lira RRH/ }));
        await vi.waitFor(() => expect(shownNames()).toHaveLength(10));
        expect(shownNames()[0]).toBe('Patient 01');
      });

      it.each([
        ['the figure chip', '', /Registrant status: Active/],
        ['the as-of chip', '&asOf=2026-01-15', /As of 15-Jan-2026/],
      ])('starts from page 1 when %s widens the list', async (_, query, chip) => {
        await openLongFigure(many, query);
        await userEvent.click(await screen.findByRole('button', { name: /next page/i }));
        expect(shownNames()).toEqual(['Patient 11', 'Patient 12']);

        await userEvent.click(screen.getByRole('button', { name: chip }));
        await vi.waitFor(() => expect(shownNames()).toHaveLength(10));
        expect(shownNames()[0]).toBe('Patient 01');
      });
    });
  });

  describe("the Dashboard's Export", () => {
    const downloaded = () => vi.mocked(downloadCsv).mock.calls.at(-1);
    const recorded = () =>
      vi
        .mocked(openmrsFetch)
        .mock.calls.filter(([url]) => String(url).endsWith('/actcore/download/record'))
        .map(([, init]) => (init as { body: Record<string, unknown> }).body);
    const allButRunCharts = exportSections.filter((section) => section !== 'runCharts');
    const close = vi.fn();

    /** Opens the export workspace from the Dashboard, and gives what it was opened with. */
    async function openExport(failing?: string, categories?: () => Promise<unknown>) {
      await signIn(failing);
      await signInWith(['App: act.dashboard', 'Task: act.lists.export']);
      if (categories) {
        conceptAnswers(categories);
      }
      vi.mocked(downloadCsv).mockClear();
      vi.mocked(launchWorkspace2).mockClear();
      close.mockClear();
      renderPage();
      await screen.findAllByTestId('dashboard-screening-tile');
      await userEvent.click(screen.getByRole('button', { name: /^Export\b/ }));
      expect(launchWorkspace2).toHaveBeenCalledWith('act-dashboard-export-workspace', expect.anything());
      return vi.mocked(launchWorkspace2).mock.lastCall[1] as DashboardExportWorkspaceProps;
    }

    it('opens the export workspace beside the page, saying what the Dashboard counts', async () => {
      const opened = await openExport();
      expect(opened.summary).toMatch(/^every clinic · figures as of /);
      expect(opened.showScreening).toBe(true);
    });

    it('says only what the Dashboard counts, with no empty date, until a report has given the day', async () => {
      serverToday = undefined as never;
      const opened = await openExport();
      expect(opened.summary).toBe('every clinic');
    });

    it('names the disease chosen in the Active registrants rows and in the download log', async () => {
      window.history.replaceState(null, '', '/openmrs/spa/home/act-dashboard?category=rhd-category');
      const opened = await openExport();
      await act(() => opened.run({ format: 'csv', sections: allButRunCharts, orientation: 'portrait' }, close));

      const rows = downloaded()[2];
      expect(rows).toContainEqual([
        'Active registrants',
        'Sex, Rheumatic Heart Disease/Rheumatic Fever',
        'Female',
        '1',
        today,
        'every clinic',
      ]);
      expect(rows).toContainEqual(['Key figures', '', 'Active', '3', today, 'every clinic']);
      expect(recorded().at(-1)).toEqual(
        expect.objectContaining({
          filters: expect.objectContaining({ disease: 'Rheumatic Heart Disease/Rheumatic Fever' }),
        }),
      );
    });

    it('holds the Active registrants and the export while the disease choices of a linked disease load', async () => {
      window.history.replaceState(null, '', '/openmrs/spa/home/act-dashboard?category=rhd-category');
      const opened = await openExport(undefined, () => new Promise(() => {}));

      expect(screen.getByRole('heading', { name: 'Active registrants' })).toBeInTheDocument();
      expect(screen.queryByText('Active registrants: 3')).not.toBeInTheDocument();
      expect(screen.queryAllByTestId('dashboard-sex')).toHaveLength(0);
      await act(() => opened.run({ format: 'csv', sections: allButRunCharts, orientation: 'portrait' }, close));

      expect(downloadCsv).not.toHaveBeenCalled();
      expect(showSnackbar).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'The counts are still loading; export again in a moment' }),
      );
    });

    it('leaves out the Active registrants rather than giving every disease when the disease choices fail', async () => {
      window.history.replaceState(null, '', '/openmrs/spa/home/act-dashboard?category=rhd-category');
      const opened = await openExport(undefined, () => Promise.reject(new Error('Privileges required: Get Concepts')));
      await screen.findByText('Active registrants could not load');
      await act(() => opened.run({ format: 'csv', sections: allButRunCharts, orientation: 'portrait' }, close));

      const rows = downloaded()[2];
      expect(rows.some(([section]) => section === 'Active registrants')).toBe(false);
      expect(rows).toContainEqual(['Key figures', '', 'Active', '3', today, 'every clinic']);
    });

    it("gives every section's counts in one file, recorded in the download log without identifiers", async () => {
      const opened = await openExport();
      await act(() => opened.run({ format: 'csv', sections: allButRunCharts, orientation: 'portrait' }, close));

      expect(downloadCsv).toHaveBeenCalled();
      expect(close).toHaveBeenCalled();
      expect(recorded().at(-1)).toEqual(
        expect.objectContaining({
          list: 'dashboard:counts',
          identifiers: false,
          filters: expect.objectContaining({}),
        }),
      );
      const [name, headers, rows] = downloaded();
      expect(name).toBe(`dashboard-counts-${today}.csv`);
      expect(headers).toEqual(['Section', 'Group', 'Label', 'Count', 'Period', 'Clinics']);
      expect(rows).toEqual(
        expect.arrayContaining([
          ['Key figures', '', 'Registered', '4', today, 'every clinic'],
          ['Registrant status', '', 'Voluntary inactivity', '1', today, 'every clinic'],
          ['Procedural waitlist', 'Latest recommendations carried out', 'Still waiting', '3', today, 'every clinic'],
          [
            'Procedural waitlist',
            'Performed in the last 12 months',
            'Surgery',
            expect.any(String),
            today,
            'every clinic',
          ],
          [
            'Screening counts',
            '',
            'Screened',
            '6840',
            `${dayjs().subtract(12, 'month').format('YYYY-MM')} to ${dayjs().subtract(1, 'month').format('YYYY-MM')}`,
            'every clinic',
          ],
        ]),
      );
      // The sections in the order the page shows them.
      expect([...new Set(rows.map(([section]) => section))].slice(0, 2)).toEqual(['Key figures', 'Registrant status']);
      // The diseases in the order the Dashboard lists them.
      expect(rows.filter(([, group]) => group === 'Disease').map(([, , label]) => label)).toEqual(['RHD A', 'RHD B']);
      expect(rows.at(-1)[0]).toBe('Screening, from registrations');
      const groupsOf = (name: string) => [
        ...new Set(rows.filter(([section]) => section === name).map(([, group]) => group)),
      ];
      expect(groupsOf('Procedural waitlist')).toEqual([
        'Balloon valvuloplasty',
        'Mitral valve repair/replacement',
        'Latest recommendations carried out',
        'Performed in the last 12 months',
      ]);
      expect(groupsOf('Medical optimisation')).toEqual([
        'Retained in care (seen or given prophylaxis in the last 7 months)',
        'Echocardiogram in the last 13 months',
        'On warfarin, with an INR in the last 90 days',
        'Consultation visits in the last year',
      ]);
    });

    it('gives only the sections chosen, and leaves out one that could not load rather than giving zeros', async () => {
      const opened = await openExport(REGISTRANTS);
      const sections = allButRunCharts.filter((section) => section !== 'optimisation');
      await act(() => opened.run({ format: 'csv', sections, orientation: 'portrait' }, close));

      const written = new Set(downloaded()[2].map(([section]) => section));
      expect(written.has('Registrant status')).toBe(false);
      expect(written.has('Active registrants')).toBe(false);
      expect(written.has('Medical optimisation')).toBe(false);
      expect(written.has('Procedural waitlist')).toBe(true);
    });

    it('keeps only the recommendation figures in the waitlist when the waitlist could not load', async () => {
      const opened = await openExport(DASHBOARD_WAITLIST);
      await act(() => opened.run({ format: 'csv', sections: allButRunCharts, orientation: 'portrait' }, close));

      const rows = downloaded()[2];
      expect([
        ...new Set(rows.filter(([section]) => section === 'Procedural waitlist').map(([, group]) => group)),
      ]).toEqual(['Latest recommendations carried out']);
      expect(rows.some(([section]) => section === 'Medical optimisation')).toBe(true);
    });

    it("records and makes nothing once a figure's patients are open in the Dashboard's place", async () => {
      vi.mocked(sectionPng).mockClear();
      const opened = await openExport();
      const before = recorded().length;
      await userEvent.click(within(screen.getAllByTestId('dashboard-status')[0]).getByRole('link'));
      await screen.findByText(/^Opened from the Dashboard/);

      await act(() => opened.run({ format: 'images', sections: ['status'], orientation: 'portrait' }, close));

      expect(recorded()).toHaveLength(before);
      expect(sectionPng).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
      expect(showSnackbar).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Go back to the Dashboard to export it' }),
      );
    });

    it('records and makes no picture of a section while its counts are still loading', async () => {
      vi.mocked(sectionPng).mockClear();
      const opened = await openExport();
      const before = recorded().length;
      const loaded = vi.mocked(useReportDataset).getMockImplementation();
      vi.mocked(useReportDataset).mockImplementation((report, params) => ({
        ...loaded(report, params),
        isLoading: true,
      }));
      await userEvent.selectOptions(screen.getByLabelText('Cardiac clinic'), 'lira');

      await act(() => opened.run({ format: 'images', sections: ['status'], orientation: 'portrait' }, close));

      expect(recorded()).toHaveLength(before);
      expect(sectionPng).not.toHaveBeenCalled();
      expect(showSnackbar).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'The counts are still loading; export again in a moment' }),
      );
    });

    it('prints only the sections chosen, at the paper width, after recording the export and closing the workspace', async () => {
      const print = vi.fn();
      window.print = print;
      const opened = await openExport();
      await act(() =>
        opened.run({ format: 'pdf', sections: ['status', 'rhdScreening'], orientation: 'landscape' }, close),
      );

      expect(print).toHaveBeenCalled();
      expect(close).toHaveBeenCalled();
      expect(recorded().at(-1)).toEqual(
        expect.objectContaining({
          list: 'dashboard:pdf',
          columns: ['Registrant status', 'Screening counts'],
          identifiers: false,
          // Screening counts' months are logged with it, and the registration dates of a section not exported are not.
          filters: {
            endDate: today,
            screeningFromMonth: dayjs().subtract(12, 'month').format('YYYY-MM'),
            screeningToMonth: dayjs().subtract(1, 'month').format('YYYY-MM'),
          },
        }),
      );
      expect(document.body).toHaveClass('act-dashboard-printing');
      expect(document.body.dataset.printOrientation).toBe('landscape');
      // The sections are marked by attributes, which no query by role reads.
      // eslint-disable-next-line testing-library/no-node-access
      const chosen = Array.from(document.querySelectorAll('[data-export-section][data-export-chosen]')).map((element) =>
        element.getAttribute('data-export-section'),
      );
      expect(chosen).toEqual(['status', 'rhdScreening']);
      // The closed tab holding RHD screening is marked to print too.
      expect(screen.getAllByRole('tabpanel', { hidden: true })[1]).toHaveAttribute('data-export-chosen');

      window.dispatchEvent(new Event('afterprint'));
      expect(document.body).not.toHaveClass('act-dashboard-printing');
      // eslint-disable-next-line testing-library/no-node-access
      expect(document.querySelectorAll('[data-export-chosen], [data-print-path], [data-print-page]')).toHaveLength(0);
    });

    it('leaves the print layout at the first touch after printing when the browser never says printing ended', async () => {
      window.print = vi.fn();
      const opened = await openExport();
      await act(() => opened.run({ format: 'pdf', sections: ['status'], orientation: 'portrait' }, close));
      expect(document.body).toHaveClass('act-dashboard-printing');

      fireEvent.pointerDown(document.body);
      expect(document.body).not.toHaveClass('act-dashboard-printing');
      // eslint-disable-next-line testing-library/no-node-access
      expect(document.querySelectorAll('[data-export-chosen], [data-print-path], [data-print-page]')).toHaveLength(0);
    });

    it('keeps the open workspace saying what the Dashboard counts as its clinic changes', async () => {
      const opened = await openExport();
      const { container: workspace } = render(
        <DashboardExportWorkspace
          workspaceProps={opened}
          windowProps={null}
          groupProps={null}
          launchChildWorkspace={vi.fn()}
          closeWorkspace={vi.fn()}
          workspaceName="act-dashboard-export-workspace"
          windowName="act-dashboard-export"
          isRootWorkspace
          showActionMenu={false}
        />,
      );
      const summary = () => within(workspace).getByText(/ · figures as of /).textContent;
      expect(summary()).toMatch(/^every clinic · /);

      await userEvent.selectOptions(screen.getAllByLabelText('Cardiac clinic')[0], 'lira');
      expect(summary()).toMatch(/^Lira RRH · /);
    });

    it('zips a PNG of each section chosen, in page order, each named for its section', async () => {
      vi.mocked(sectionPng).mockClear();
      const saved: Array<string> = [];
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        saved.push(this.download);
      });
      URL.createObjectURL = vi.fn(() => 'blob:dashboard');
      URL.revokeObjectURL = vi.fn();
      const opened = await openExport();
      await act(() =>
        opened.run({ format: 'images', sections: ['keyFigures', 'waitlist'], orientation: 'portrait' }, close),
      );

      expect(saved).toEqual([`dashboard-images-${today}.zip`]);
      // The tiles have no title, so the band names them; the waitlist's card has its own, so its band does not.
      expect(vi.mocked(sectionPng).mock.calls.map(([, title, subtitle]) => [title, subtitle])).toEqual([
        ['Key figures', expect.stringMatching(/^every clinic · figures as of /)],
        ['', expect.stringMatching(/^every clinic · figures as of /)],
      ]);
      expect(recorded().at(-1)).toEqual(expect.objectContaining({ list: 'dashboard:images', rows: 2 }));
      expect(document.body).not.toHaveClass('act-dashboard-exporting');
      click.mockRestore();
    });

    it('makes no file, and leaves the workspace open, when the export cannot be recorded', async () => {
      const print = vi.fn();
      window.print = print;
      const opened = await openExport();
      const served = vi.mocked(openmrsFetch).getMockImplementation();
      vi.mocked(openmrsFetch).mockImplementation(((url: string, init: unknown) =>
        url.endsWith('/actcore/download/record')
          ? Promise.reject(new Error('down'))
          : served(url, init as never)) as never);
      await act(() => opened.run({ format: 'pdf', sections: ['status'], orientation: 'portrait' }, close));

      expect(showSnackbar).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Could not record the download, so no file was made' }),
      );
      expect(print).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
    });

    it('offers no Export to a user who may not export lists', async () => {
      await signIn();
      renderPage();

      await screen.findAllByTestId('dashboard-screening-tile');
      expect(screen.queryByRole('button', { name: /^Export\b/ })).not.toBeInTheDocument();
    });
  });

  describe('Screening counts', () => {
    let lastMonth: string;

    beforeEach(() => {
      lastMonth = dayjs().subtract(1, 'month').format('YYYY-MM');
    });

    it("leaves the months to ACT Core, then offers them from the server's month, whatever the browser's", async () => {
      vi.setSystemTime(new Date(2027, 0, 1, 0, 30));
      serverMonth = '2026-12';
      await signIn();
      renderPage();
      await screen.findAllByTestId('dashboard-screening-tile');

      expect(summaryUrls().every((url) => !url.includes('Month='))).toBe(true);
      expect(screen.getByLabelText('To')).toHaveValue('2026-11');
      expect(screen.getByLabelText('From')).toHaveValue('2025-12');
      const offered = Array.from((screen.getByLabelText('To') as HTMLSelectElement).options, (option) => option.value);
      expect(offered.slice(0, 2)).toEqual(['2026-12', '2026-11']);

      await userEvent.selectOptions(screen.getByLabelText('From'), '2026-06');

      await vi.waitFor(() => expect(summaryUrls().at(-1)).toMatch(/startMonth=2026-06&endMonth=2026-11$/));
    });

    it("sums every clinic's counts for the twelve months to the last one, with shares that add up to 100", async () => {
      await signIn();
      renderPage();

      expect(await screen.findAllByTestId('dashboard-screening-tile')).toHaveLength(3);
      expect(texts('dashboard-screening-tile')).toEqual(['Screened6,840', 'Female57%', 'Positive291']);
      expect(texts('dashboard-screening-result')).toEqual(['Negative6,54996%', 'Positive2914%']);
      expect(texts('dashboard-screening-age')).toEqual([
        'Children 0-91,34820%',
        'Adolescents 10-193,89657%',
        'Adults 20+1,59623%',
      ]);
      // ACT 2.0 truncated these to 67, 22 and 9.
      expect(texts('dashboard-screening-setting')).toEqual([
        'School4,62468%',
        'Community1,53722%',
        'Health facility67910%',
      ]);
      expect(summaryUrls().at(-1)).toMatch(/\/summary\?$/);
    });

    it('says how many months the sums hold, as a month not entered adds nothing', async () => {
      await signIn();
      renderPage();

      // Summed over every clinic, the months a clinic could have entered are not known.
      expect(await screen.findByTestId('dashboard-screening-coverage')).toHaveTextContent(
        'Counts entered for 12 months across all clinics',
      );

      await userEvent.selectOptions(screen.getByLabelText('Cardiac clinic'), 'lira');
      await vi.waitFor(() =>
        expect(screen.getByTestId('dashboard-screening-coverage')).toHaveTextContent(
          'Counts entered for every month in the period',
        ),
      );
      expect(screen.getByTestId('dashboard-screening-coverage').tagName).toBe('P');
    });

    it('warns when months are missing from the period at one clinic', async () => {
      await signIn();
      const answer = vi.mocked(openmrsFetch).getMockImplementation();
      vi.mocked(openmrsFetch).mockImplementation(((url: string, init?: unknown) =>
        /\/summary\?clinic=lira$/.test(url)
          ? Promise.resolve({ data: { ...screeningSummary, months: 3 } })
          : answer(url, init as never)) as never);
      window.history.replaceState(null, '', '/openmrs/spa/home/act-dashboard?cardiacClinic=lira');
      renderPage();

      expect(
        await screen.findByText(
          'Counts entered for 3 of 12 months. A month not entered adds nothing to these figures.',
        ),
      ).toBeInTheDocument();
      expect(screen.getByTestId('dashboard-screening-coverage').tagName).not.toBe('P');
    });

    it('counts the months two clinics could have entered, as ACT Core adds them together', async () => {
      await signIn();
      window.history.replaceState(null, '', '/openmrs/spa/home/act-dashboard?cardiacClinic=lira&primaryCareClinic=hq');
      renderPage();

      expect(
        await screen.findByText(
          'Counts entered for 12 of 24 months across 2 clinics. A month not entered adds nothing to these figures.',
        ),
      ).toBeInTheDocument();
    });

    it('counts the clinics chosen and the months picked', async () => {
      await signIn();
      renderPage();
      await screen.findAllByTestId('dashboard-screening-tile');

      await userEvent.selectOptions(screen.getByLabelText('Cardiac clinic'), 'lira');
      const from = dayjs().subtract(3, 'month').format('YYYY-MM');
      await userEvent.selectOptions(screen.getByLabelText('From'), from);

      await vi.waitFor(() =>
        expect(summaryUrls().at(-1)).toMatch(
          new RegExp(`/summary\\?clinic=lira&startMonth=${from}&endMonth=${lastMonth}$`),
        ),
      );
      expect(await screen.findByText(new RegExp(`^Monthly counts, Lira RRH, `))).toBeInTheDocument();
    });

    it('says a cardiac and a primary care clinic are added together, as ACT Core sums both', async () => {
      await signIn();
      window.history.replaceState(null, '', '/openmrs/spa/home/act-dashboard?cardiacClinic=lira&primaryCareClinic=hq');
      renderPage();

      await vi.waitFor(() => expect(summaryUrls().at(-1)).toMatch(/\/summary\?clinic=lira&clinic=hq$/));
      expect(await screen.findByText(/^Monthly counts, Lira RRH, Head office added together, /)).toBeInTheDocument();
    });

    it('says which clinic has no counts for the period, rather than drawing zeros', async () => {
      await signIn();
      renderPage();

      await userEvent.selectOptions(await screen.findByLabelText('Cardiac clinic'), 'mbarara');

      expect(await screen.findByText('No screening counts entered for Mbarara RRH in the period')).toBeInTheDocument();
      expect(screen.queryByTestId('dashboard-screening-tile')).not.toBeInTheDocument();
    });

    it('counts from the oldest month offered when the year to the month chosen starts before it', async () => {
      await signIn();
      renderPage();
      await screen.findAllByTestId('dashboard-screening-tile');
      const to = dayjs().subtract(30, 'month').format('YYYY-MM');
      const oldest = dayjs().subtract(35, 'month').format('YYYY-MM');

      await userEvent.selectOptions(screen.getByLabelText('To'), to);

      await vi.waitFor(() => expect(summaryUrls().at(-1)).toMatch(new RegExp(`startMonth=${oldest}&endMonth=${to}$`)));
      expect(screen.getByLabelText('From')).toHaveValue(oldest);
    });

    it("names a clinic-limited administrator's own clinics, which ACT Core holds the sums to", async () => {
      await signIn(undefined, {}, undefined, 'gulu,lira');
      renderPage();

      expect(await screen.findByText(/^Monthly counts, Gulu RRH, Lira RRH, /)).toBeInTheDocument();
    });

    it('asks nothing for a clinic-limited administrator with no clinics, and shows nothing', async () => {
      await signIn(undefined, {}, undefined, '');
      renderPage();

      expect(await screen.findByText('No screening counts entered in the period')).toBeInTheDocument();
      expect(screen.getByText('Monthly counts, your clinics')).toBeInTheDocument();
      expect(screen.queryByTestId('dashboard-screening-tile')).not.toBeInTheDocument();
      expect(summaryUrls()).toEqual([]);
    });
  });

  describe('screening from registrations', () => {
    let yearBack: string;

    beforeEach(() => {
      yearBack = dayjs().subtract(364, 'day').format('YYYY-MM-DD');
    });

    it('counts the patients registered in the 365 days to the date, and says it counts registrations, not screening', async () => {
      await signIn();
      renderPage();

      expect(await screen.findByText('Screening, from registrations')).toBeInTheDocument();
      expect(paramsOf(SCREENING_REGISTRATIONS)).toEqual({});
      expect(
        screen.getByText(
          /Counts registered patients, not people screened: a screen-negative child is never registered/,
        ),
      ).toBeInTheDocument();
      expect(texts('dashboard-registration-tile')).toEqual(['Registered5', 'Female60%']);
      expect(texts('dashboard-screen-positive')).toEqual(['Yes2', 'No2', 'Not recorded1']);
      expect(texts('dashboard-registration-age')).toEqual(['Children 0-91', 'Adolescents 10-193', 'Adults 20+1']);
      expect(texts('dashboard-detected')).toEqual(['School2', 'Clinical presentation1', 'Not screen-positive2']);
      expect(
        screen.getByText(/^Patient Information asks where a patient was screened only when Screen \+ is Yes\./),
      ).toBeInTheDocument();
    });

    it('shows a label the report adds after the ones it knows, so the bars still sum to the registered', async () => {
      const t = vi.spyOn(useTranslation(), 't');
      await signIn(undefined, {
        [SCREENING_REGISTRATIONS]: [
          { breakdown: 'detected', label: 'Teacher referral', patients: 1 },
          ...screeningRows,
        ],
      });
      renderPage();

      await screen.findByText('Screening, from registrations');
      expect(texts('dashboard-detected')).toEqual([
        'School2',
        'Clinical presentation1',
        'Not screen-positive2',
        'Teacher referral1',
      ]);
      expect(
        (chartOptions(DonutChart, 'Case detected by') as unknown as { color: { scale: object } }).color.scale,
      ).toEqual({
        School: '#002d9c',
        // An answer with no colour of its own takes the spare colours in turn.
        'Clinical presentation': '#9f1853',
        'Not screen-positive': '#8d8d8d',
        'Teacher referral': '#491d8b',
      });
      expect(t).toHaveBeenCalledWith('registeredCentre', 'registered');
      t.mockRestore();
    });

    it("names a detection answer of Other by the app's key, not core's gender word", async () => {
      const { t: translate } = useTranslation();
      const t = vi
        .spyOn(useTranslation(), 't')
        .mockImplementation(((...args: Parameters<typeof translate>) =>
          args[0] === 'otherDetection' ? 'Other setting' : translate(...args)) as typeof translate);
      await signIn(undefined, {
        [SCREENING_REGISTRATIONS]: [{ breakdown: 'detected', label: 'Other', patients: 1 }, ...screeningRows],
      });
      renderPage();

      await screen.findByText('Screening, from registrations');
      expect(texts('dashboard-detected')).toContain('Other setting1');
      t.mockRestore();
    });

    it('counts the year to the date again when the date moves before the start chosen', async () => {
      await signIn();
      renderPage();
      await screen.findByText('Screening, from registrations');

      fireEvent.change(screen.getByLabelText('Registered from'), { target: { value: '2026-01-01' } });
      await vi.waitFor(() => expect(paramsOf(SCREENING_REGISTRATIONS)?.startDate).toBe('2026-01-01'));
      fireEvent.change(screen.getByLabelText('Figures as of'), { target: { value: '2025-12-01' } });

      await vi.waitFor(() => expect(paramsOf(SCREENING_REGISTRATIONS)).toEqual({ endDate: '2025-12-01' }));
      fireEvent.change(screen.getByLabelText('Registered from'), { target: { value: '2025-12-01' } });
      await vi.waitFor(() =>
        expect(paramsOf(SCREENING_REGISTRATIONS)).toEqual({ startDate: '2025-12-01', endDate: '2025-12-01' }),
      );
    });

    it('keeps the period to change when it counts nobody', async () => {
      await signIn();
      renderPage();
      await screen.findByText('Screening, from registrations');

      await userEvent.selectOptions(screen.getByLabelText('Cardiac clinic'), 'lira');

      await vi.waitFor(() => expect(screen.queryAllByTestId('dashboard-registration-tile')).toHaveLength(0));
      expect(screen.getByLabelText('Registered from')).toBeInTheDocument();
      expect(screen.getByLabelText('Registered to')).toBeInTheDocument();
    });

    it('evaluates the period chosen and the clinics chosen', async () => {
      await signIn();
      renderPage();
      await screen.findByText('Screening, from registrations');

      fireEvent.change(screen.getByLabelText('Registered from'), { target: { value: '2026-01-01' } });
      fireEvent.change(screen.getByLabelText('Registered to'), { target: { value: '2026-06-30' } });
      await userEvent.selectOptions(screen.getByLabelText('Cardiac clinic'), 'lira');

      await vi.waitFor(() =>
        expect(paramsOf(SCREENING_REGISTRATIONS)).toEqual({
          startDate: '2026-01-01',
          endDate: '2026-06-30',
          cardiacClinic: 'lira',
        }),
      );
    });

    it('holds a clinic-limited administrator to their clinics', async () => {
      await signIn(undefined, {}, undefined, 'gulu,lira');
      renderPage();

      await vi.waitFor(() =>
        expect(paramsOf(SCREENING_REGISTRATIONS)).toEqual({
          clinics: 'gulu,lira',
        }),
      );
    });

    it('hides both screening sections at a site without a screening programme', async () => {
      await signIn(undefined, {}, undefined, undefined, {
        dashboard: { ...getDefaultsFromConfigSchema<Config>(configSchema).dashboard, showScreening: false },
      });
      renderPage();

      await screen.findAllByTestId('dashboard-tile');
      expect(screen.queryByText('Screening cascade')).not.toBeInTheDocument();
      expect(screen.queryByText('Screening, from registrations')).not.toBeInTheDocument();
      expect(screen.queryByText('Screening counts')).not.toBeInTheDocument();
      expect(summaryUrls()).toEqual([]);
      const evaluated = vi.mocked(useReportDataset).mock.calls.map(([report]) => report);
      [SCREENING, DIAGNOSES, SCREENING_REGISTRATIONS].forEach((report) => expect(evaluated).not.toContain(report));
    });
  });
});
