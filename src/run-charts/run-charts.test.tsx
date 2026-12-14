import React from 'react';
import dayjs from 'dayjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LineChart } from '@carbon/charts-react';
import { signInWith } from '../access/sign-in.test-helper';
import { type ClinicLimit, useClinicLimit } from '../clinic-limit';
import { useClinics } from '../programme-report/clinics.resource';
import { type RunChartPoint } from './run-chart-stats';
import { type RunChartParams, useRunChart } from './run-chart.resource';
import { RunChartLine } from './run-chart-line.component';
import RunCharts from './run-charts.component';

vi.mock('./run-chart.resource', () => ({ useRunChart: vi.fn() }));
vi.mock('../clinic-limit', () => ({ useClinicLimit: vi.fn() }));
vi.mock('../programme-report/clinics.resource', () => ({ useClinics: vi.fn() }));
vi.mock('../act-page-header/act-page-header.component', () => ({
  ActPageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
// Carbon charts draw into an SVG the test DOM cannot lay out, so the chart only records its props.
vi.mock('@carbon/charts-react', async () => ({
  ...(await vi.importActual<object>('@carbon/charts-react')),
  LineChart: vi.fn(() => null),
}));

const GULU = { uuid: 'gulu-uuid', display: 'Gulu Regional Referral Hospital' };
const LIRA = { uuid: 'lira-uuid', display: 'Lira Regional Referral Hospital' };

const point = (index: number, value: number | null, total: number | null = null): RunChartPoint => ({
  date: dayjs('2026-01-05')
    .add(index * 7, 'day')
    .format('YYYY-MM-DD'),
  value,
  count: value === null ? 0 : total === null ? value : Math.round((value * total) / 100),
  total,
});
const series = (...values: Array<number | null>) => values.map((value, index) => point(index, value, 100));

function answer(points: Array<RunChartPoint>, median: number | null = null) {
  return { points, median, isLoading: false, error: undefined, mutate: vi.fn() };
}
const asks = () => vi.mocked(useRunChart).mock.calls.map(([params]) => params as RunChartParams | null);
const lastChartProps = () =>
  vi.mocked(LineChart).mock.calls.at(-1)?.[0] as never as {
    data: Array<{ group: string; date: Date; value: number }>;
    options: Record<string, any>;
  };
const limitTo = (limit: ClinicLimit) => vi.mocked(useClinicLimit).mockReturnValue(limit);
// The server a day ahead of the browser, so its today is never the browser's.
const serverDay = dayjs().add(1, 'day');

describe('RunCharts', () => {
  beforeEach(async () => {
    vi.mocked(useRunChart).mockReset();
    vi.mocked(LineChart).mockClear();
    vi.mocked(useRunChart).mockImplementation((params) => answer(params ? series(60, 70, 80) : []) as never);
    vi.mocked(useClinics).mockReturnValue([GULU, LIRA]);
    limitTo({ status: 'none' });
    await signInWith(['App: act.dashboard']);
    window.getOpenmrsSpaBase = () => '/openmrs/spa/';
    window.history.replaceState({}, '', '/home/act-run-charts');
  });

  it("shows the range ACT Core charted when none is picked, and keeps the browser's dates out of the URL", async () => {
    vi.mocked(useRunChart).mockImplementation(
      (params) => ({ ...answer(params ? series(60, 70, 80) : []), endDate: serverDay.format('YYYY-MM-DD') }) as never,
    );
    render(<RunCharts />);

    expect(screen.getByLabelText('From')).toHaveValue(serverDay.subtract(12, 'month').format('DD/MM/YYYY'));
    expect(screen.getByLabelText('To')).toHaveValue(serverDay.format('DD/MM/YYYY'));
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(window.location.search).not.toMatch(/from=|to=/);
  });

  it("keeps the server's today in the pickers while another clinic's chart loads", async () => {
    vi.mocked(useRunChart).mockImplementation((params) =>
      params?.clinic
        ? ({ ...answer([]), isLoading: true } as never)
        : ({ ...answer(series(60, 70, 80)), endDate: serverDay.format('YYYY-MM-DD') } as never),
    );
    render(<RunCharts />);
    expect(screen.getByLabelText('To')).toHaveValue(serverDay.format('DD/MM/YYYY'));

    await userEvent.selectOptions(screen.getByLabelText('Clinic'), 'lira-uuid');

    expect(screen.getByLabelText('To')).toHaveValue(serverDay.format('DD/MM/YYYY'));
    expect(screen.getByLabelText('From')).toHaveValue(serverDay.subtract(12, 'month').format('DD/MM/YYYY'));
  });

  it("says a start picked alone after the server's today is after the end, and asks for nothing", async () => {
    vi.mocked(useRunChart).mockImplementation(
      (params) => ({ ...answer(params ? series(60, 70, 80) : []), endDate: serverDay.format('YYYY-MM-DD') }) as never,
    );
    render(<RunCharts />);
    const asked = asks().length;

    act(() => {
      window.history.replaceState({}, '', `/home/act-run-charts?from=${serverDay.add(5, 'day').format('YYYY-MM-DD')}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(screen.getByText('The end is before the start')).toBeInTheDocument();
    expect(
      asks()
        .slice(asked)
        .every((params) => params === null),
    ).toBe(true);
  });

  it("takes no picked end for the server's today once the range is reset", async () => {
    window.history.replaceState({}, '', '/home/act-run-charts?from=2025-03-31&to=2026-03-31');
    vi.mocked(useRunChart).mockImplementation((params) =>
      params?.endDate
        ? ({ ...answer(series(60, 70, 80)), startDate: params.startDate, endDate: params.endDate } as never)
        : ({ ...answer([]), isLoading: true } as never),
    );
    render(<RunCharts />);
    expect(screen.getByLabelText('To')).toHaveValue('31/03/2026');

    act(() => {
      window.history.replaceState({}, '', '/home/act-run-charts');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(screen.getByLabelText('To')).toHaveValue(dayjs().format('DD/MM/YYYY'));
  });

  it('asks ACT Core for a range picked from its start alone, whatever the browser calls today', () => {
    window.history.replaceState({}, '', `/home/act-run-charts?from=${dayjs().add(1, 'day').format('YYYY-MM-DD')}`);
    render(<RunCharts />);

    expect(asks().at(-1)).toMatchObject({ startDate: dayjs().add(1, 'day').format('YYYY-MM-DD') });
    expect(asks().at(-1)).not.toHaveProperty('endDate');
  });

  it('opens on a chosen metric, in weeks, over the last 12 months, for every clinic', () => {
    render(<RunCharts />);

    const [first] = asks();
    expect(first).toEqual({ metric: 'active_registrants_seen_last_7_months', clinic: null, points: 'week' });
    expect(screen.getByRole('heading', { name: /Retained in care.*All clinics/ })).toBeInTheDocument();
    expect((screen.getByLabelText('Metric') as HTMLSelectElement).value).toBe('active_registrants_seen_last_7_months');
  });

  it('draws the points as a line and, with fewer than ten, no median', () => {
    render(<RunCharts />);

    const { data, options } = lastChartProps();
    expect(data.map((item) => [item.group, item.value])).toEqual([
      ['Value', 60],
      ['Value', 70],
      ['Value', 80],
    ]);
    expect(options.axes.bottom.highlights).toBeUndefined();
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('draws no median or shift for a running total, however many points, and says why', () => {
    window.history.replaceState({}, '', '/home/act-run-charts?metric=total_registrants');
    const counts = [5, 6, 6, 7, 8, 9, 11, 12, 15, 18, 21, 24].map((value, index) => point(index, value));
    vi.mocked(useRunChart).mockImplementation((params) => answer(params ? counts : [], 10) as never);
    render(<RunCharts />);

    const { data, options } = lastChartProps();
    expect(data.map((item) => item.group)).toEqual(Array(12).fill('Value'));
    expect(options.axes.bottom.highlights).toBeUndefined();
    expect(screen.queryByText(/^Median/)).not.toBeInTheDocument();
    expect(screen.getByTestId('run-chart-running-total')).toHaveTextContent('A running total: no median or shifts');
  });

  it('draws the median and a band for each shift once there are ten points, as local days', () => {
    vi.mocked(useRunChart).mockImplementation(
      (params) => answer(params ? series(40, 80, 80, 80, 80, 80, 80, 40, 40, 40) : [], 80 - 1) as never,
    );
    render(<RunCharts />);

    const { data, options } = lastChartProps();
    expect(data.filter((item) => item.group === 'Median 79').map((item) => item.value)).toEqual(Array(10).fill(79));
    expect(options.tooltip.customHTML([{ group: 'Median 79', date: new Date(2026, 0, 12), value: 79 }])).toContain(
      'Median 79',
    );
    expect(options.axes.bottom.highlights.data).toEqual([
      {
        startHighlight: new Date(2026, 0, 12),
        endHighlight: new Date(2026, 1, 16),
        label: 'Shift: 6 in a row above the median',
      },
    ]);
    expect(options.axes.bottom.highlights.highlightStartMapsTo).toBe('startHighlight');
    expect(options.axes.bottom.highlights.highlightEndMapsTo).toBe('endHighlight');
    expect(options.axes.bottom.highlights.color).toEqual({
      scale: { 'Shift: 6 in a row above the median': '#a7f0ba' },
    });
  });

  it('keeps the tooltip current when the period and points change but the options serialise alike', () => {
    const week = [point(0, 60, 100), point(1, 70, 100)];
    const month = [
      { ...point(0, 55, 100), date: '2026-02-01' },
      { ...point(0, 65, 100), date: '2026-03-01' },
    ];
    const props = { name: 'Retained', median: null, shifts: [], kind: 'percent' as const };
    const { rerender } = render(<RunChartLine {...props} points={week} period="week" />);
    rerender(<RunChartLine {...props} points={month} period="month" />);

    const html = lastChartProps().options.tooltip.customHTML([
      { group: 'Value', date: new Date(2026, 2, 1), value: 65 },
    ]);

    expect(html).toContain('65% · 65 of 100');
    expect(html).not.toContain('Week to');
  });

  it('never calls a chosen clinic All clinics while the clinic list loads', () => {
    vi.mocked(useClinics).mockReturnValue([]);
    window.history.replaceState({}, '', '/home/act-run-charts?clinic=gulu-uuid');
    render(<RunCharts />);

    expect(screen.getByRole('heading', { name: /Retained in care.*, gulu-uuid$/ })).toBeInTheDocument();
  });

  it('charts a limited administrator their clinic, not a notice of none, while its list is empty', () => {
    limitTo({ status: 'ready', uuids: [GULU.uuid], names: [GULU.display] });
    vi.mocked(useClinics).mockReturnValue([]);
    render(<RunCharts />);

    expect(screen.queryByText('No clinic on your account to chart')).not.toBeInTheDocument();
    expect(asks().some((params) => params?.clinic === GULU.uuid)).toBe(true);
  });

  it('holds a percent to 0 to 100 and leaves a count to its own scale', async () => {
    const user = userEvent.setup();
    render(<RunCharts />);
    expect(lastChartProps().options.axes.left.domain).toEqual([0, 100]);

    await user.selectOptions(screen.getByLabelText('Metric'), 'active_registrants');

    expect(lastChartProps().options.axes.left.domain).toBeUndefined();
  });

  it('names the week a point ends and the figures behind a percent on that day in its tooltip', () => {
    render(<RunCharts />);

    const html = lastChartProps().options.tooltip.customHTML([
      { group: 'Value', date: new Date(2026, 0, 12), value: 70 },
    ]);

    expect(html).toContain('Week to');
    expect(html).toContain('70% · 70 of 100');
  });

  it('says each point is worked out from the records as they are now', () => {
    render(<RunCharts />);

    expect(
      screen.getByText('Each point is the figure on its date, worked out from the records as they are now.'),
    ).toBeInTheDocument();
    expect(screen.getByText('One point per week, as of its last day.')).toBeInTheDocument();
  });

  it('says one point has a value, and which, before a chart can be drawn, asking for nothing more', () => {
    vi.mocked(useRunChart).mockImplementation((params) => answer(params ? [point(0, 57, 100)] : []) as never);
    render(<RunCharts />);

    expect(screen.getByText('One point has a value in this range')).toBeInTheDocument();
    expect(
      screen.getByText(/The chart appears after the second week; a median and shifts after 10 weeks/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Latest, .*: 57% · 57 of 100/)).toBeInTheDocument();
    expect(LineChart).not.toHaveBeenCalled();
    expect(asks().every((params) => params === null || params.points === 'week')).toBe(true);
  });

  it('says there is nothing to chart when no point has a value', () => {
    vi.mocked(useRunChart).mockImplementation(() => answer([]) as never);
    render(<RunCharts />);

    expect(screen.getByText('Nothing to chart for All clinics in this range')).toBeInTheDocument();
  });

  it('offers no Day points over a range longer than 92 days, and charts weeks when the address asks for days', () => {
    window.history.replaceState({}, '', '/home/act-run-charts?points=day&from=2026-01-01&to=2026-06-30');
    render(<RunCharts />);

    expect(screen.getByRole('tab', { name: 'Day' })).toBeDisabled();
    expect(asks()[0]?.points).toBe('week');
    expect(screen.getByText('One point per week, as of its last day.')).toBeInTheDocument();
  });

  it('offers Day, and asks for days, over a range of exactly 92 days', () => {
    window.history.replaceState({}, '', '/home/act-run-charts?points=day&from=2026-07-30&to=2026-10-30');
    render(<RunCharts />);

    expect(screen.getByRole('tab', { name: 'Day' })).toBeEnabled();
    expect(asks()[0]?.points).toBe('day');
    expect(screen.getByText('One point per day.')).toBeInTheDocument();
  });

  it('withdraws Day, and asks for weeks, one day past the limit at 93 days', () => {
    window.history.replaceState({}, '', '/home/act-run-charts?points=day&from=2026-07-29&to=2026-10-30');
    render(<RunCharts />);

    expect(screen.getByRole('tab', { name: 'Day' })).toBeDisabled();
    expect(asks()[0]?.points).toBe('week');
  });

  it('shows each of the eight metrics as a tile with its latest value and its change', () => {
    render(<RunCharts />);

    const tiles = screen.getAllByTestId('run-chart-tile');
    expect(tiles).toHaveLength(8);
    expect(asks().map((params) => params?.metric)).toEqual(
      expect.arrayContaining(['total_registrants', 'interventions_completed']),
    );
    const retained = tiles.find((tile) => tile.textContent?.includes('Retained in care'))!;
    expect(within(retained).getByText('80%')).toBeInTheDocument();
    expect(within(retained).getByText(/\+20 points since/)).toBeInTheDocument();
    expect(retained).toHaveAttribute('aria-current', 'true');
    const total = tiles.find((tile) => tile.textContent?.includes('Total registrants'))!;
    expect(within(total).getByText(/\+20 since/)).toBeInTheDocument();
    expect(total).not.toHaveAttribute('aria-current');
    // A flow adds up over the range rather than changing from first to last
    const procedures = tiles.find((tile) => tile.textContent?.includes('Procedures done'))!;
    expect(within(procedures).getByText('210 in the range')).toBeInTheDocument();
    expect(within(procedures).queryByText(/since/)).not.toBeInTheDocument();
  });

  it("says a clinic's figures count patients with it as either clinic, only when a clinic is chosen", () => {
    render(<RunCharts />);
    expect(screen.queryByTestId('run-chart-clinic-scope')).not.toBeInTheDocument();

    window.history.replaceState({}, '', `/home/act-run-charts?clinic=${GULU.uuid}`);
    render(<RunCharts />);
    expect(screen.getByTestId('run-chart-clinic-scope')).toHaveTextContent(
      'cardiac clinic or their primary care clinic',
    );
  });

  it('draws a zero median but no shift bands, and says why', () => {
    window.history.replaceState({}, '', '/home/act-run-charts?metric=interventions_completed');
    const sparse = [0, 1, 0, 0, 2, 0, 1, 0, 0, 3, 0, 1].map((value, index) => point(index, value));
    vi.mocked(useRunChart).mockImplementation((params) => answer(params ? sparse : [], 0) as never);
    render(<RunCharts />);

    const { data, options } = lastChartProps();
    expect(data.some((item) => item.group === 'Median 0')).toBe(true);
    expect(options.axes.bottom.highlights).toBeUndefined();
    expect(screen.getByTestId('run-chart-median-zero')).toHaveTextContent('no shift is judged');
  });

  it('says what a flow metric counts per point, and keeps its median and shifts', () => {
    window.history.replaceState({}, '', '/home/act-run-charts?metric=interventions_completed');
    const done = [2, 0, 1, 3, 1, 2, 4, 4, 5, 6, 5, 4, 7].map((value, index) => point(index, value));
    vi.mocked(useRunChart).mockImplementation((params) => answer(params ? done : [], 3.5) as never);
    render(<RunCharts />);

    expect(screen.getByText('One point per week: what was done in it.')).toBeInTheDocument();
    expect(screen.queryByTestId('run-chart-running-total')).not.toBeInTheDocument();
    const { data, options } = lastChartProps();
    expect(data.some((item) => item.group === 'Median 3.5')).toBe(true);
    expect(options.axes.bottom.highlights.data.map((shift: { label: string }) => shift.label)).toEqual([
      'Shift: 6 in a row below the median',
      'Shift: 7 in a row above the median',
    ]);
  });

  it('says no change for a tile that has not moved, and shows a dash for one with no value', () => {
    vi.mocked(useRunChart).mockImplementation(
      (params) =>
        answer(
          !params
            ? []
            : params.metric === 'total_registrants'
              ? series(5, 5)
              : params.metric === 'active_registrants'
                ? series(null)
                : series(60, 70, 80),
        ) as never,
    );
    render(<RunCharts />);

    const tiles = screen.getAllByTestId('run-chart-tile');
    expect(
      within(tiles.find((tile) => tile.textContent?.includes('Total registrants'))!).getByText('no change'),
    ).toBeInTheDocument();
    expect(
      within(tiles.find((tile) => tile.textContent?.includes('Active registrants'))!).getByText('–'),
    ).toBeInTheDocument();
  });

  it('opens the chart of the tile clicked, in the same page', async () => {
    const user = userEvent.setup();
    render(<RunCharts />);

    await user.click(
      screen.getAllByTestId('run-chart-tile').find((tile) => tile.textContent?.includes('Total registrants'))!,
    );

    expect(asks().at(-1)?.metric).not.toBeUndefined();
    expect((screen.getByLabelText('Metric') as HTMLSelectElement).value).toBe('total_registrants');
    expect(screen.getByRole('heading', { name: /^Total registrants, All clinics/ })).toBeInTheDocument();
  });

  it('groups by day or month when asked', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/home/act-run-charts?from=2026-04-01&to=2026-06-30');
    render(<RunCharts />);

    await user.click(screen.getByRole('tab', { name: 'Day' }));
    expect(asks().at(-1)?.points).toBe('day');
    expect(screen.getByText('One point per day.')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Month' }));
    expect(asks().at(-1)?.points).toBe('month');
  });

  it('reads the filters from the page address, and asks for the clinic chosen', () => {
    window.history.replaceState(
      {},
      '',
      '/home/act-run-charts?metric=active_registrants&clinic=lira-uuid&points=month&from=2026-01-01&to=2026-06-30',
    );
    render(<RunCharts />);

    expect(asks()[0]).toEqual({
      metric: 'active_registrants',
      clinic: 'lira-uuid',
      startDate: '2026-01-01',
      endDate: '2026-06-30',
      points: 'month',
    });
    expect(screen.getByRole('heading', { name: /^Total registrants|^Active registrants, Lira/ })).toBeInTheDocument();
  });

  it('asks for nothing and says so when the range runs backwards', () => {
    window.history.replaceState({}, '', '/home/act-run-charts?from=2026-06-30&to=2026-01-01');
    render(<RunCharts />);

    expect(asks().every((params) => params === null)).toBe(true);
    expect(screen.getByText('The end is before the start')).toBeInTheDocument();
  });

  it('falls back to the default for a metric or period the address misnames', () => {
    window.history.replaceState({}, '', '/home/act-run-charts?metric=nonsense&points=year');
    render(<RunCharts />);

    expect(asks()[0]).toMatchObject({ metric: 'active_registrants_seen_last_7_months', points: 'week' });
  });

  it('offers a limited administrator only their clinics, never every clinic, whatever the address says', () => {
    limitTo({ status: 'ready', uuids: [GULU.uuid], names: [GULU.display] });
    vi.mocked(useClinics).mockReturnValue([GULU]);
    window.history.replaceState({}, '', '/home/act-run-charts?clinic=lira-uuid');
    render(<RunCharts />);

    const options = within(screen.getByLabelText('Clinic'))
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(options).toEqual([GULU.display]);
    expect(asks()[0]?.clinic).toBe(GULU.uuid);
    expect(asks().every((params) => params === null || params.clinic === GULU.uuid)).toBe(true);
  });

  it('asks a limited administrator for nothing while their clinics load, and says when they have none', () => {
    limitTo({ status: 'pending' });
    render(<RunCharts />);
    expect(asks().every((params) => params === null)).toBe(true);
  });

  it('says a limited administrator with no clinic has none to chart', () => {
    limitTo({ status: 'ready', uuids: [], names: [] });
    vi.mocked(useClinics).mockReturnValue([]);
    render(<RunCharts />);

    expect(screen.getByText('No clinic on your account to chart')).toBeInTheDocument();
    expect(asks().every((params) => params === null)).toBe(true);
  });

  it('titles the left axis with the metric chosen', async () => {
    const user = userEvent.setup();
    render(<RunCharts />);
    expect(lastChartProps().options.axes.left.title).toMatch(/^Retained in care.*%/);

    await user.selectOptions(screen.getByLabelText('Metric'), 'active_registrants');

    expect(lastChartProps().options.axes.left.title).toBe('Active registrants');
  });

  it('names no clinic, and shows no tiles, for a limited administrator with none', () => {
    limitTo({ status: 'ready', uuids: [], names: [] });
    vi.mocked(useClinics).mockReturnValue([]);
    render(<RunCharts />);

    expect(screen.queryByText(/All clinics/)).not.toBeInTheDocument();
    expect(screen.queryByText(/All eight metrics/)).not.toBeInTheDocument();
    expect(screen.queryAllByTestId('run-chart-tile')).toHaveLength(0);
  });

  it('writes the default metric into the address when it has filters but no metric', async () => {
    window.history.replaceState({}, '', '/home/act-run-charts?from=2026-01-01&to=2026-06-30&points=week');
    render(<RunCharts />);

    await waitFor(() =>
      expect(new URLSearchParams(window.location.search).get('metric')).toBe('active_registrants_seen_last_7_months'),
    );
  });

  it("says so, with ACT Core's reason and a way to try again, when the run chart cannot load", async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    const refused = Object.assign(new Error('Server responded with 400 (Bad Request)'), {
      responseBody: {
        error: {
          message: 'The range has 1001 points; at most 1000 can be charted, so shorten it or ask for longer periods',
        },
      },
    });
    vi.mocked(useRunChart).mockImplementation(
      (params) => ({ ...(answer([]) as object), error: params ? refused : undefined, mutate }) as never,
    );
    render(<RunCharts />);

    expect(screen.getByText('Could not load the run chart')).toBeInTheDocument();
    expect(
      screen.getByText(
        'The range has 1001 points; at most 1000 can be charted, so shorten it or ask for longer periods',
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(mutate).toHaveBeenCalled();
  });

  it('shows a tile that cannot load beside the others, with its own way to try again', () => {
    vi.mocked(useRunChart).mockImplementation((params) =>
      params?.metric === 'total_registrants'
        ? ({ ...(answer([]) as object), error: new Error('refused') } as never)
        : (answer(params ? series(60, 70, 80) : []) as never),
    );
    render(<RunCharts />);

    expect(screen.getAllByRole('button', { name: /Could not load. Try again/ })).toHaveLength(1);
    expect(screen.getAllByTestId('run-chart-tile')).toHaveLength(8);
  });

  it('gives the chart a text alternative: its name, and its points and median as a table', () => {
    vi.mocked(useRunChart).mockImplementation(
      (params) => answer(params ? series(40, 80, 80, 80, 80, 80, 80, 40, 40, 40) : [], 80) as never,
    );
    render(<RunCharts />);

    expect(lastChartProps().options.accessibility.svgAriaLabel).toMatch(/Retained in care.*All clinics/);
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(11);
    expect(screen.getByText('Median 80')).toBeInTheDocument();
  });
});
