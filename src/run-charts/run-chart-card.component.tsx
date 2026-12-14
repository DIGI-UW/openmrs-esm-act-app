import React, { useMemo } from 'react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import { Button, InlineNotification, SkeletonText } from '@carbon/react';
import { formatDate, parseDate, useConfig } from '@openmrs/esm-framework';
import { ActHomeCard } from '../act-home/act-home-card.component';
import { useClinicLimit } from '../clinic-limit';
import { type Config } from '../config-schema';
import { useClinics } from '../programme-report/clinics.resource';
import { HistoryNotice } from './run-chart-history-notice.component';
import { useClinicName } from './run-chart-clinic-name';
import { RunChartLine } from './run-chart-line.component';
import { accumulates, defaultMetric, defaultPeriod, kindOf, metricLabel } from './run-chart-metrics';
import { MIN_POINTS_FOR_CHART, MIN_POINTS_FOR_MEDIAN, shifts, withValue } from './run-chart-stats';
import { pointDetail } from './run-chart-tooltip';
import { type RunChartParams, useRunChart } from './run-chart.resource';
import styles from './run-charts.scss';

/**
 * The Dashboard's run charts card: the default metric at the primary care clinic chosen, else the cardiac clinic, else
 * every clinic, over the 12 months to the Dashboard's Figures as of date. A limited administrator gets their own
 * clinic, as every clinic's row cannot be limited.
 */
export function RunChartCard({
  scope,
  asOf,
}: {
  scope: Record<string, string>;
  /** A picked day (YYYY-MM-DD), or '' for the server's today. */
  asOf: string;
}) {
  const { t } = useTranslation();
  const { clinicLocationTags } = useConfig<Config>();
  const limit = useClinicLimit();
  const cardiac = useClinics(clinicLocationTags.cardiac);
  const primaryCare = useClinics(clinicLocationTags.primaryCare);
  const clinics = useMemo(() => [...cardiac, ...primaryCare], [cardiac, primaryCare]);

  const limited = limit.status === 'ready';
  const chosen = scope.primaryCareClinic || scope.cardiacClinic || '';
  const clinic = limited ? (limit.uuids.includes(chosen) ? chosen : (limit.uuids[0] ?? '')) : chosen;
  const clinicName = useClinicName(clinics, clinic);
  const waiting = limit.status === 'pending' || (limited && !clinic);
  const params: RunChartParams | null = waiting
    ? null
    : {
        metric: defaultMetric,
        clinic: clinic || null,
        // Sends no range for today, so ACT Core ends the chart on the server's today.
        ...(asOf && { startDate: dayjs(asOf).subtract(12, 'month').format('YYYY-MM-DD'), endDate: asOf }),
        points: defaultPeriod,
      };
  const isPast = Boolean(asOf);
  const chart = useRunChart(params);
  const held = withValue(chart.points);
  const median = held.length >= MIN_POINTS_FOR_MEDIAN && !accumulates(defaultMetric) ? chart.median : null;
  const runs = useMemo(() => shifts(chart.points, median), [chart.points, median]);
  const kind = kindOf(defaultMetric);
  const label = metricLabel(t, defaultMetric);
  const latest = held[held.length - 1];

  const query = new URLSearchParams({ metric: defaultMetric });
  if (clinic) {
    query.set('clinic', clinic);
  }
  if (isPast) {
    query.set('from', dayjs(asOf).subtract(12, 'month').format('YYYY-MM-DD'));
    query.set('to', asOf);
  }

  let body: React.ReactNode;
  if (limited && !clinic) {
    body = <p className={styles.cardNote}>{t('runChartNoClinic', 'No clinic on your account to chart')}</p>;
  } else if (waiting || chart.isLoading) {
    body = <SkeletonText paragraph lineCount={5} />;
  } else if (chart.error) {
    body = (
      <div className={styles.history}>
        <InlineNotification
          kind="error"
          lowContrast
          hideCloseButton
          statusIconDescription={t('errorIcon', 'error icon')}
          title={t('runChartCouldNotLoad', 'Could not load the run chart')}
          subtitle={t('restOfDashboardUpToDate', 'The rest of the Dashboard is up to date.')}
        />
        <Button size="md" onClick={() => void chart.mutate()}>
          {t('tryAgain', 'Try again')}
        </Button>
      </div>
    );
  } else if (held.length < MIN_POINTS_FOR_CHART) {
    body = <HistoryNotice points={chart.points} period={defaultPeriod} metric={defaultMetric} clinic={clinicName} />;
  } else {
    body = (
      <>
        <p className={styles.cardMetric} data-testid="run-chart-latest">
          {pointDetail(t, kind, latest)}
        </p>
        {median !== null && (
          <p className={styles.cardNote}>{t('runChartMedianValue', 'Median {{value}}', { value: median })}</p>
        )}
        <RunChartLine
          name={`${label}, ${clinicName}`}
          points={chart.points}
          median={median}
          shifts={runs}
          period={defaultPeriod}
          kind={kind}
          height="14rem"
          compact
        />
      </>
    );
  }

  return (
    <ActHomeCard
      title={t('runCharts', 'Run charts')}
      link={{ label: t('openRunCharts', 'Open run charts'), to: `\${openmrsSpaBase}/home/act-run-charts?${query}` }}
    >
      <p className={styles.cardDescription}>
        {t('runChartsCardDescription', "A clinic's figures over time, worked out from the records as they are now")}
      </p>
      <h3 className={styles.cardHeading}>
        {t('runChartTitle', '{{metric}}, {{clinic}}', { metric: label, clinic: clinicName })}
      </h3>
      {scope.primaryCareClinic && scope.cardiacClinic && !limited && (
        <p className={styles.cardNote} data-testid="run-chart-card-scope">
          {t(
            'runChartCardPrimaryCareOnly',
            "The primary care clinic alone, with every patient it serves; the Dashboard's figures count only patients at both clinics chosen.",
          )}
        </p>
      )}
      {isPast && (
        <p className={styles.cardNote} data-testid="run-chart-card-range">
          {t('runChartsCardToDate', 'The 12 months to {{date}}, the date the figures are as of', {
            date: formatDate(parseDate(asOf), { time: false, noToday: true }),
          })}
        </p>
      )}
      {body}
    </ActHomeCard>
  );
}
