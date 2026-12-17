import React, { useEffect, useMemo, useState } from 'react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { Button, ContentSwitcher, InlineNotification, Select, SelectItem, SkeletonText, Switch } from '@carbon/react';
import { ConfigurableLink, formatDate, OpenmrsDatePicker, ReportsPictogram, useConfig } from '@openmrs/esm-framework';
import { ActPageHeader } from '../act-page-header/act-page-header.component';
import { useClinicLimit } from '../clinic-limit';
import { type Config } from '../config-schema';
import { useClinics } from '../programme-report/clinics.resource';
import { restErrorMessage } from '../rest-error-message';
import { useUrlFilters } from '../table-filters/url-filters';
import {
  accumulates,
  defaultMetric,
  defaultPeriod,
  flows,
  isMetric,
  isPeriod,
  kindOf,
  metricLabel,
  periodName,
  runChartMetrics,
  type RunChartPeriod,
} from './run-chart-metrics';
import {
  changeOf,
  localDay,
  MIN_POINTS_FOR_CHART,
  MIN_POINTS_FOR_MEDIAN,
  MOST_DAILY_DAYS,
  shifts,
  withValue,
} from './run-chart-stats';
import { pointDetail } from './run-chart-tooltip';
import { useClinicName } from './run-chart-clinic-name';
import { HistoryNotice } from './run-chart-history-notice.component';
import { RunChartLine } from './run-chart-line.component';
import { type RunChartParams, useRunChart } from './run-chart.resource';
import styles from './run-charts.scss';

const filterKeys = ['metric', 'clinic', 'from', 'to', 'points'] as const;
const isoDay = (date: Date | string) => dayjs(date).format('YYYY-MM-DD');
const validDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && dayjs(value).isValid();

/** ACT Core's 400 for a run chart: a range past its limits is a validation error with a code. */
interface RunChartRefusal {
  response?: { status?: number };
  responseBody?: { error?: { globalErrors?: Array<{ code?: string }> } };
}

function MetricTile({
  id,
  params,
  current,
  hrefFor,
  onOpen,
}: {
  id: string;
  params: RunChartParams | null;
  current: boolean;
  hrefFor: (metric: string) => string;
  onOpen: (metric: string) => void;
}) {
  const { t } = useTranslation();
  const kind = kindOf(id);
  const chart = useRunChart(params && { ...params, metric: id });
  const held = withValue(chart.points);
  const latest = held[held.length - 1];
  const change = changeOf(chart.points);
  const sign = (difference: number) => (difference > 0 ? `+${difference}` : String(difference));

  let note: React.ReactNode = null;
  if (chart.error) {
    note = (
      <Button kind="ghost" size="sm" onClick={() => void chart.mutate()}>
        {t('runChartTileRetry', 'Could not load. Try again')}
      </Button>
    );
  } else if (flows(id) && held.length) {
    // A flow adds up over the range; a change from first to last would compare two periods only.
    const total = held.reduce((sum, point) => sum + (point.value as number), 0);
    note = <span className={styles.flat}>{t('runChartTotalInRange', '{{total}} in the range', { total })}</span>;
  } else if (change) {
    const since = formatDate(localDay(change.from.date), { time: false, noToday: true });
    note = change.difference ? (
      <span className={change.difference > 0 ? styles.up : styles.down}>
        {kind === 'percent'
          ? t('runChartChangePoints', '{{change}} points since {{date}}', {
              change: sign(change.difference),
              date: since,
            })
          : t('runChartChangeCount', '{{change}} since {{date}}', { change: sign(change.difference), date: since })}
      </span>
    ) : (
      <span className={styles.flat}>{t('runChartNoChange', 'no change')}</span>
    );
  }
  return (
    <a
      className={`${styles.tile} ${current ? styles.current : ''}`}
      href={hrefFor(id)}
      aria-current={current ? 'true' : undefined}
      data-testid="run-chart-tile"
      onClick={(event) => {
        if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          return;
        }
        event.preventDefault();
        onOpen(id);
      }}
    >
      <span className={styles.tileLabel}>{metricLabel(t, id)}</span>
      {chart.isLoading ? (
        <SkeletonText heading width="4rem" />
      ) : (
        <span className={styles.tileValue}>{latest ? `${latest.value}${kind === 'percent' ? '%' : ''}` : '–'}</span>
      )}
      {note}
    </a>
  );
}

/** A run chart: one metric of a clinic over a range, in days, weeks or months, with its median and shifts. */
export default function RunCharts() {
  const { t } = useTranslation();
  const { clinicLocationTags } = useConfig<Config>();
  const limit = useClinicLimit();
  const cardiac = useClinics(clinicLocationTags.cardiac);
  const primaryCare = useClinics(clinicLocationTags.primaryCare);
  const clinics = useMemo(
    () =>
      [...new Map([...cardiac, ...primaryCare].map((clinic) => [clinic.uuid, clinic])).values()].sort((a, b) =>
        a.display.localeCompare(b.display),
      ),
    [cardiac, primaryCare],
  );
  const defaults = useMemo(
    () =>
      limit.status === 'pending'
        ? ('pending' as const)
        : {
            metric: defaultMetric,
            points: defaultPeriod as string,
          },
    [limit.status],
  );
  const [filters, update, pending] = useUrlFilters(filterKeys, defaults);

  useEffect(() => {
    if (!pending && !filters.metric) {
      update({ metric: defaultMetric });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, filters.metric]);

  const limited = limit.status === 'ready';
  const metric = isMetric(filters.metric) ? filters.metric : defaultMetric;
  // A date left out is ACT Core's: the server's today, and the year before the end.
  const from = validDay(filters.from) ? filters.from : '';
  const to = validDay(filters.to) ? filters.to : '';
  const [serverToday, setServerToday] = useState<string | null>(null);
  // How ACT Core refused a From given alone before its today was known: too long for days, or after its today.
  const [refusal, setRefusal] = useState<{ from: string; reason: 'tooLong' | 'backwards' } | null>(null);
  const refused = !to && !serverToday && refusal?.from === from ? refusal.reason : null;
  const knownTo = to || serverToday;
  const knownFrom = from || (knownTo && isoDay(dayjs(knownTo).subtract(1, 'year').toDate()));
  // A longer range in days is refused, so Day is offered only while the range allows it; a From given alone is asked
  // for in days, as the address says, until ACT Core says how far it is from its today.
  const longRange =
    from && !knownTo
      ? refused === 'tooLong'
      : !knownFrom || !knownTo || dayjs(knownTo).diff(dayjs(knownFrom), 'day') > MOST_DAILY_DAYS;
  const period: RunChartPeriod =
    isPeriod(filters.points) && !(filters.points === 'day' && longRange) ? filters.points : defaultPeriod;
  // A limited administrator is held to their clinics whatever the URL says, not to all clinics.
  const clinic = limited
    ? limit.uuids.includes(filters.clinic)
      ? filters.clinic
      : (clinics[0]?.uuid ?? limit.uuids[0] ?? '')
    : filters.clinic;
  const clinicName = useClinicName(clinics, clinic);
  const backwards = refused === 'backwards' || Boolean(knownFrom && knownTo && knownFrom > knownTo);
  const waiting = pending || limit.status === 'pending' || (limited && !clinic);
  const params: RunChartParams | null =
    waiting || backwards ? null : { metric, clinic: clinic || null, startDate: from, endDate: to, points: period };

  const chart = useRunChart(params);
  useEffect(() => {
    if (!to && chart.endDate) {
      setServerToday(chart.endDate);
    }
  }, [to, chart.endDate]);
  useEffect(() => {
    const error = chart.error as RunChartRefusal | undefined;
    // Of ACT Core's 400s for a known metric and clinic, the range's limits are validation errors and a start after the
    // end is the only other.
    if (
      error?.response?.status !== 400 ||
      to ||
      serverToday ||
      !from ||
      (clinic && !clinics.some(({ uuid }) => uuid === clinic))
    ) {
      return;
    }
    const limits = error.responseBody?.error?.globalErrors?.some(({ code }) => code === 'actcore.runChart');
    if (!limits) {
      setRefusal({ from, reason: 'backwards' });
    } else if (period === 'day') {
      setRefusal({ from, reason: 'tooLong' });
    }
  }, [chart.error, to, serverToday, from, clinic, clinics, period]);
  const held = withValue(chart.points);
  const hasChart = held.length >= MIN_POINTS_FOR_CHART;
  // A running total gets no median or shifts: it would sit on one side of the median, then the other, whatever care did.
  const hasMedian = held.length >= MIN_POINTS_FOR_MEDIAN && !accumulates(metric);
  const median = hasMedian ? chart.median : null;
  const runs = useMemo(() => shifts(chart.points, median), [chart.points, median]);

  const noClinic = limited && !clinic;
  const hrefFor = (id: string) => {
    const query = new URLSearchParams(window.location.search);
    query.set('metric', id);
    return `${window.location.pathname}?${query}`;
  };
  const label = metricLabel(t, metric);
  const kind = kindOf(metric);

  const body = () => {
    if (noClinic && !pending) {
      return (
        <InlineNotification
          kind="info"
          lowContrast
          hideCloseButton
          title={t('runChartNoClinic', 'No clinic on your account to chart')}
        />
      );
    }
    if (waiting) {
      return <SkeletonText paragraph lineCount={5} />;
    }
    if (backwards) {
      return null;
    }
    if (chart.error) {
      return (
        <div className={styles.history}>
          <InlineNotification
            kind="error"
            lowContrast
            hideCloseButton
            statusIconDescription={t('errorIcon', 'error icon')}
            title={t('runChartCouldNotLoad', 'Could not load the run chart')}
            subtitle={restErrorMessage(chart.error)}
          />
          <Button size="md" onClick={() => void chart.mutate()}>
            {t('tryAgain', 'Try again')}
          </Button>
        </div>
      );
    }
    if (chart.isLoading) {
      return <SkeletonText paragraph lineCount={5} />;
    }
    if (!hasChart) {
      return <HistoryNotice points={chart.points} period={period} metric={metric} clinic={clinicName} />;
    }
    return (
      <>
        <RunChartLine
          name={`${label}, ${clinicName}`}
          axisTitle={label}
          points={chart.points}
          median={median}
          shifts={runs}
          period={period}
          kind={kind}
        />
        <div className={styles.notes}>
          <span>
            {t(
              'runChartCalculated',
              'Each point is the figure on its date, worked out from the records as they are now.',
            )}
          </span>
          {clinic && (
            <span data-testid="run-chart-clinic-scope">
              {t(
                'runChartClinicScope',
                "A clinic's figures count every patient with it as their cardiac clinic or their primary care clinic.",
              )}
            </span>
          )}
          {median === 0 && (
            <span data-testid="run-chart-median-zero">
              {t(
                'runChartMedianZero',
                'At least half the points are zero, so no shift is judged: a run of points above zero says only that something happened.',
              )}
            </span>
          )}
          {accumulates(metric) && (
            <span data-testid="run-chart-running-total">
              {t(
                'runChartRunningTotal',
                'A running total: no median or shifts are drawn, as a count that only grows sits on one side of its middle value, then the other.',
              )}
            </span>
          )}
        </div>
      </>
    );
  };

  return (
    <>
      <ActPageHeader title={t('runCharts', 'Run charts')} illustration={<ReportsPictogram />} />
      <div className={styles.page}>
        <div className={styles.crumb}>
          <ConfigurableLink to="${openmrsSpaBase}/home/act-dashboard">{t('dashboard', 'Dashboard')}</ConfigurableLink>
          {' / '}
          {t('runCharts', 'Run charts')}
        </div>
        <section className={styles.card} aria-labelledby="run-chart-title">
          <h2 id="run-chart-title" className={styles.title}>
            {noClinic ? label : t('runChartTitle', '{{metric}}, {{clinic}}', { metric: label, clinic: clinicName })}
          </h2>
          <p className={styles.sub}>
            {flows(metric)
              ? t('runChartPointNoteFlow', 'One point per {{period}}: what was done in it.', {
                  period: periodName(t, period),
                })
              : period === 'day'
                ? t('runChartPointNoteDay', 'One point per day.')
                : t('runChartPointNote', 'One point per {{period}}, as of its last day.', {
                    period: periodName(t, period),
                  })}
          </p>
          <div className={styles.filters}>
            <div className={styles.metricField}>
              <Select
                id="run-chart-metric"
                labelText={t('metric', 'Metric')}
                value={metric}
                onChange={(event) => update({ metric: event.target.value })}
              >
                {runChartMetrics.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id} text={metricLabel(t, entry.id)} />
                ))}
              </Select>
            </div>
            <div className={styles.field}>
              <Select
                id="run-chart-clinic"
                labelText={t('clinic', 'Clinic')}
                value={clinic}
                onChange={(event) => update({ clinic: event.target.value })}
              >
                {!limited && <SelectItem value="" text={t('allClinics', 'All clinics')} />}
                {clinics.map((entry) => (
                  <SelectItem key={entry.uuid} value={entry.uuid} text={entry.display} />
                ))}
              </Select>
            </div>
            <OpenmrsDatePicker
              id="run-chart-from"
              labelText={t('fromDate', 'From')}
              value={from || chart.startDate ? localDay(from || chart.startDate) : null}
              onChange={(date) => date && update({ from: isoDay(date) })}
            />
            <OpenmrsDatePicker
              id="run-chart-to"
              labelText={t('toDate', 'To')}
              value={to || chart.endDate ? localDay(to || chart.endDate) : null}
              invalid={backwards}
              invalidText={t('endBeforeStart', 'The end is before the start')}
              onChange={(date) => date && update({ to: isoDay(date) })}
            />
            <div className={styles.points}>
              <span id="run-chart-points" className="cds--label">
                {t('points', 'Points')}
              </span>
              <ContentSwitcher
                size="md"
                aria-labelledby="run-chart-points"
                selectedIndex={['day', 'week', 'month'].indexOf(period)}
                onChange={({ name }) => update({ points: String(name) })}
              >
                <Switch name="day" text={t('day', 'Day')} disabled={longRange} />
                <Switch name="week" text={t('week', 'Week')} />
                <Switch name="month" text={t('month', 'Month')} />
              </ContentSwitcher>
            </div>
          </div>
          {body()}
        </section>
        {!noClinic && (
          <section aria-labelledby="run-chart-all">
            <h2 id="run-chart-all" className={styles.title}>
              {t('runChartAllMetrics', 'All eight metrics, {{clinic}}', { clinic: clinicName })}
            </h2>
            <div className={styles.tiles}>
              {runChartMetrics.map((entry) => (
                <MetricTile
                  key={entry.id}
                  id={entry.id}
                  params={params}
                  current={entry.id === metric}
                  hrefFor={hrefFor}
                  onOpen={(id) => update({ metric: id })}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
