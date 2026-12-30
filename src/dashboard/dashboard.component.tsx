import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dayjs from 'dayjs';
import { Trans, useTranslation } from 'react-i18next';
import {
  Button,
  InlineNotification,
  Layer,
  Select,
  SelectItem,
  SkeletonText,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TabList,
  TabPanel,
  TabPanels,
  Tabs,
  Tag,
  Tile,
} from '@carbon/react';
import {
  formatDate,
  getCoreTranslation,
  OpenmrsDatePicker,
  ReportsPictogram,
  useConfig,
  useLayoutType,
  useSession,
} from '@openmrs/esm-framework';
import { ActHomeCard } from '../act-home/act-home-card.component';
import { cascadeSteps } from '../act-home/care-cascade-steps';
import { ActPageHeader } from '../act-page-header/act-page-header.component';
import { type Config } from '../config-schema';
import { useClinicLimit } from '../clinic-limit';
import { useClinics } from '../programme-report/clinics.resource';
import { ClinicFilters } from '../programme-report/programme-report.component';
import { useProgrammeScope } from '../programme-report/programme-scope';
import { type ReportRow, useReportDataset } from '../reports/report-dataset.resource';
import { urlWithFilters, useUrlFilters } from '../table-filters/url-filters';
import { type DiseaseCategory, useDiseaseCategories } from './disease-categories.resource';
import {
  CascadeBars,
  CountLink,
  CountsDonut,
  doneColours,
  labelColour,
  LegendToggle,
  SegmentedBars,
  teal,
  urgencyScale,
  useCountName,
  useShownGroups,
} from './dashboard-charts.component';
import {
  type CountRow,
  CountsCsv,
  type CsvPart,
  countRows,
  csvParts,
  type PartFilters,
  useCountsCsv,
} from './dashboard-csv';
import { type ExportSection, sectionAttribute } from './dashboard-export';
import { DashboardExportButton, useSectionNames } from './dashboard-export.component';
import {
  type Figure,
  FigureLinks,
  figureKeys,
  measureLabel,
  type Section as FigureSection,
  sections,
  useCountParams,
  waitlistMeasures,
} from './dashboard-figure';
import { RunChartCard } from '../run-charts/run-chart-card.component';
import { DashboardFigure } from './dashboard-figure.component';
import { type Count, registrantCounts, share, shares, waitlistCounts, waitlistName } from './dashboard-counts';
import {
  monthName,
  recentMonths,
  screeningMonthsOffered,
  settings,
  useScreeningLabels,
  useScreeningSummary,
} from '../screening-counts/screening-counts.resource';
import styles from './dashboard.scss';

type Scope = Record<string, string>;

function Bars({
  counts,
  testId,
  figureOf,
  withShares,
  coloured,
}: {
  counts: Array<Count>;
  testId: string;
  figureOf?: (label: string) => Figure;
  /** Prints each count's share of the group too, the shares rounded to add up to 100. */
  withShares?: boolean;
  /** Fills each bar in its label's own colour, as the charts draw it, rather than all in teal. */
  coloured?: boolean;
}) {
  const { t } = useTranslation();
  const nameOf = useCountName();
  const { isShown, toggle } = useShownGroups(counts.map((count) => count.label));
  if (!counts.length) {
    return <p className={styles.empty}>{t('noPatientsToCount', 'No patients to count')}</p>;
  }
  // The bars left drawn fill the width, as Carbon's do when its legend leaves some out.
  const largest = Math.max(0, ...counts.filter((count) => isShown(count.label)).map((count) => count.value));
  const percents = shares(counts.map((count) => count.value));
  return (
    <div className={styles.bars}>
      {counts.map((count, index) => {
        const colour = (coloured && labelColour(count.label)) || teal;
        return (
          <div key={count.label} className={withShares ? styles.shareBar : styles.bar} data-testid={testId}>
            <LegendToggle
              label={nameOf(count)}
              colour={colour}
              shown={isShown(count.label)}
              onToggle={() => toggle(count.label)}
            />
            <span className={styles.track}>
              <span
                className={styles.fill}
                data-testid="dashboard-bar-fill"
                style={{
                  width: `${isShown(count.label) ? share(count.value, largest) : 0}%`,
                  backgroundColor: colour,
                }}
              />
            </span>
            <span className={styles.count}>
              <CountLink
                value={withShares ? count.value.toLocaleString() : count.value}
                figure={figureOf?.(count.label)}
              />
            </span>
            {withShares && <span className={styles.share}>{percents[index]}%</span>}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Counts in an order of their own, such as age bands, as columns: each with its count, a link to its patients, and its
 * share of the whole above it, so the chart needs no list beside it.
 */
function Columns({
  name,
  counts,
  testId,
  figureOf,
}: {
  name: string;
  counts: Array<Count>;
  testId: string;
  figureOf?: (label: string) => Figure;
}) {
  const { t } = useTranslation();
  const nameOf = useCountName();
  const { isShown, toggle } = useShownGroups(counts.map((count) => count.label));
  if (!counts.length) {
    return <p className={styles.empty}>{t('noPatientsToCount', 'No patients to count')}</p>;
  }
  const largest = Math.max(0, ...counts.filter((count) => isShown(count.label)).map((count) => count.value));
  const percents = shares(counts.map((count) => count.value));
  return (
    <ol className={styles.columnChart} aria-label={name}>
      {counts.map((count, index) => (
        <li key={count.label} className={styles.column} data-testid={testId}>
          <span className={styles.count}>
            <CountLink value={count.value} figure={figureOf?.(count.label)} />
          </span>
          <span className={styles.share}>{percents[index]}%</span>
          <span className={styles.columnTrack} aria-hidden="true">
            <span
              className={styles.columnFill}
              data-testid="dashboard-column-fill"
              style={{ height: `${isShown(count.label) ? share(count.value, largest) : 0}%` }}
            />
          </span>
          <LegendToggle
            label={nameOf(count)}
            colour={teal}
            shown={isShown(count.label)}
            onToggle={() => toggle(count.label)}
            className={styles.columnLabel}
          />
        </li>
      ))}
    </ol>
  );
}

const collapsedKey = 'act.dashboard.collapsed';

/**
 * Which sections a viewer has collapsed, kept in this browser so the Dashboard opens as they left it. A browser that
 * keeps nothing opens every section.
 */
function useCollapsedSections() {
  const [collapsed, setCollapsed] = useState<Array<string>>(() => {
    try {
      const kept = JSON.parse(window.localStorage.getItem(collapsedKey) ?? '[]');
      return Array.isArray(kept) ? kept : [];
    } catch {
      return [];
    }
  });
  const toggle = useCallback((id: string) => {
    setCollapsed((current) => {
      const next = current.includes(id) ? current.filter((one) => one !== id) : [...current, id];
      try {
        window.localStorage.setItem(collapsedKey, JSON.stringify(next));
      } catch {
        // Not kept, as in a private window; the section still collapses until the page is left.
      }
      return next;
    });
  }, []);
  return (id: string) => ({ collapsed: collapsed.includes(id), onToggle: () => toggle(id) });
}

interface SectionState {
  isLoading: boolean;
  error?: Error;
  retry: () => void;
  isEmpty: boolean;
}

function SectionError({ name, retry }: { name: string; retry: () => void }) {
  const { t } = useTranslation();
  return (
    <div className={styles.state}>
      <InlineNotification
        kind="error"
        statusIconDescription={t('errorIcon', 'error icon')}
        lowContrast
        hideCloseButton
        title={t('couldNotLoadSection', '{{section}} could not load', { section: name })}
        subtitle={t('restOfDashboardUpToDate', 'The rest of the Dashboard is up to date.')}
      />
      <Button size="md" onClick={() => retry()}>
        {t('tryAgain', 'Try again')}
      </Button>
    </div>
  );
}

function Section({
  title,
  name = title,
  description,
  state,
  clinic,
  onShowAll,
  wide,
  tag,
  controls,
  emptyText,
  embedded,
  collapse,
  exportId,
  children,
}: {
  title: string;
  tag?: React.ReactNode;
  /** What its error calls it, where the title carries a count. */
  name?: string;
  description?: string;
  state: SectionState;
  clinic: string | null;
  onShowAll: () => void;
  wide?: boolean;
  /** Shown whatever the state, so a period that counts nobody can still be changed. */
  controls?: React.ReactNode;
  /** What an empty section says, where it counts something other than patients. */
  emptyText?: string;
  /** Drawn inside a tab of another card, which names it, so without its own card and title. */
  embedded?: boolean;
  /** Whether the section is collapsed to its title, and how it is toggled. */
  collapse?: { collapsed: boolean; onToggle: () => void };
  /** The section an export can choose it as. */
  exportId?: ExportSection;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const body = (
    <>
      {description && <p className={styles.description}>{description}</p>}
      {controls}
      {state.error ? (
        <SectionError name={name} retry={state.retry} />
      ) : state.isLoading ? (
        <SkeletonText paragraph lineCount={5} />
      ) : state.isEmpty ? (
        <div className={styles.state}>
          <p className={styles.empty}>
            {emptyText ??
              (clinic
                ? t('nobodyAtClinicToCount', 'Nobody at {{clinic}} to count', { clinic })
                : t('noPatientsToCount', 'No patients to count'))}
          </p>
          {clinic && (
            <Button kind="tertiary" size="md" onClick={onShowAll}>
              {t('showAllClinics', 'Show all clinics')}
            </Button>
          )}
        </div>
      ) : (
        children
      )}
    </>
  );
  return embedded ? (
    <div className={styles.embedded} data-print-title={title} {...{ [sectionAttribute]: exportId }}>
      {body}
    </div>
  ) : (
    <div className={wide ? styles.wide : undefined} {...{ [sectionAttribute]: exportId }}>
      <ActHomeCard title={title} tag={tag} {...collapse}>
        {body}
      </ActHomeCard>
    </div>
  );
}

function FigureTile({
  label,
  value,
  note,
  isLoading,
  error,
  figure,
}: {
  label: string;
  value: number | null;
  note: string;
  isLoading: boolean;
  error?: Error;
  figure?: Figure;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.figureTile} data-testid="dashboard-tile">
      <span className={styles.figureValue}>
        {isLoading ? (
          <SkeletonText heading width="3rem" />
        ) : error || value === null ? (
          '–'
        ) : (
          <CountLink value={value} figure={figure} />
        )}
      </span>
      <span className={styles.figureText}>
        <span className={styles.figureLabel}>{label}</span>
        {!isLoading && (
          <span className={styles.tileNote}>
            {error ? t('couldNotLoad', 'could not load') : value === null ? t('notReported', 'not reported') : note}
          </span>
        )}
      </span>
    </div>
  );
}

// Screening's three sections share one card, so it is reached by the card's own marker.
function JumpTo({ container, showScreening }: { container: React.RefObject<HTMLElement>; showScreening: boolean }) {
  const { t } = useTranslation();
  const names = useSectionNames();
  const targets: Array<[string, string]> = [
    ['keyFigures', t('overview', 'Overview')],
    ['active', names.active],
    ['waitlist', names.waitlist],
    ['optimisation', names.optimisation],
    ...(showScreening ? [['screening', t('screening', 'Screening')] as [string, string]] : []),
    ['runCharts', names.runCharts],
  ];
  return (
    <Select
      id="dashboard-jump-to"
      labelText={t('jumpTo', 'Jump to')}
      value=""
      onChange={(event) =>
        container.current
          ?.querySelector(`[${sectionAttribute}="${event.target.value}"], [data-jump="${event.target.value}"]`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    >
      <SelectItem value="" text={t('chooseSection', 'Choose a section')} disabled hidden />
      {targets.map(([id, name]) => (
        <SelectItem key={id} value={id} text={name} />
      ))}
    </Select>
  );
}

// Named by the session too, as a limited site administrator's list can leave its clinic out.
function useClinicNames(scope: Scope) {
  const { clinicLocationTags } = useConfig<Config>();
  const { sessionLocation } = useSession();
  const cardiac = useClinics(clinicLocationTags.cardiac);
  const primaryCare = useClinics(clinicLocationTags.primaryCare);
  return useMemo(() => {
    const name = (clinics: Array<{ uuid: string; display: string }>, uuid?: string) =>
      uuid
        ? (clinics.find((clinic) => clinic.uuid === uuid)?.display ??
          (uuid === sessionLocation?.uuid ? sessionLocation.display : uuid))
        : undefined;
    return { cardiac: name(cardiac, scope.cardiacClinic), primaryCare: name(primaryCare, scope.primaryCareClinic) };
  }, [cardiac, primaryCare, scope.cardiacClinic, scope.primaryCareClinic, sessionLocation]);
}

const stateOf = (report: { isLoading: boolean; error?: Error; mutate: () => unknown }, isEmpty: boolean) => ({
  isLoading: report.isLoading,
  error: report.error,
  retry: () => void report.mutate(),
  isEmpty,
});

const allZero = (counts: Array<Count>) => counts.every((count) => !count.value);

/** An urgency's leading number, as a phone's narrow table heads it, unless another urgency starts with the same one. */
const urgencyHeader = (urgency: string, urgencies: Array<string>) => {
  const number = parseInt(urgency, 10);
  return Number.isNaN(number) || urgencies.filter((other) => parseInt(other, 10) === number).length > 1
    ? urgency
    : String(number);
};

const adherentSteps = ['Adherent (80%+)', 'Adherent'];
// The care cascade counts these from ACT Core's adherence as of its last run, whatever the end date.
const stepsCountedToday = ['Covered today', ...adherentSteps];
const earliestAsOf = '1900-01-01';
// The design's order; a measure it does not name, such as consultations, comes last.
const measureOrder = ['retainedInCare', 'echocardiogram', 'interventionAssigned', 'interventions', 'warfarin'];
// The one optimisation measure the Procedural waitlist draws; its title carries the patients waiting instead of a bar.
const drawnWaitlistMeasure = 'interventions';

type Measure = { measure: string; label: string; done: number; notDone: number | null };

/**
 * Each measure's done and not done of the active registrants or, for the waitlist's one measure, the recommendations
 * done and still waiting.
 */
function MeasureBars({
  measures,
  name,
  testId,
  unit = 'patients',
}: {
  measures: Array<Measure>;
  name: string;
  testId: string;
  unit?: 'patients' | 'recommendations';
}) {
  const { t } = useTranslation();
  const waiting = unit === 'recommendations';
  // Each optimisation row is a question (retained? an echo in 13 months?), so its segments answer Yes or No; the
  // waitlist's row counts recommendations done or still waiting.
  return (
    <SegmentedBars
      name={name}
      segments={[
        { label: waiting ? t('done', 'Done') : t('yes', 'Yes'), colour: doneColours[0] },
        { label: waiting ? t('stillWaiting', 'Still waiting') : t('no', 'No'), colour: doneColours[1] },
      ]}
      rows={measures
        .filter((measure): measure is Measure & { notDone: number } => measure.notDone !== null)
        .map((measure) => {
          const values = { done: measure.done, notDone: measure.notDone, total: measure.done + measure.notDone };
          const links = {
            done: (
              <CountLink
                value={measure.done}
                figure={{ figure: 'optimisation', measure: measure.measure, outcome: 'done' }}
              />
            ),
            notDone: (
              <CountLink
                value={measure.notDone}
                figure={{ figure: 'optimisation', measure: measure.measure, outcome: 'notDone' }}
              />
            ),
          };
          return {
            key: measure.measure,
            label: measure.label,
            values: [measure.done, measure.notDone],
            end: (
              <>
                <span className={styles.share}>{share(measure.done, measure.done + measure.notDone)}%</span>
                <span className={styles.doneNotDone}>
                  {waiting ? (
                    <Trans
                      t={t}
                      i18nKey="doneStillWaitingOfRecommendations"
                      defaults="<done>{{done}}</done> done, <notDone>{{notDone}}</notDone> still waiting, of {{total}} recommendations"
                      values={values}
                      components={links}
                    />
                  ) : (
                    <Trans
                      t={t}
                      i18nKey="yesNoOf"
                      defaults="<done>{{done}}</done> yes, <notDone>{{notDone}}</notDone> no, of {{total}}"
                      values={values}
                      components={links}
                    />
                  )}
                </span>
              </>
            ),
          };
        })}
      whole
      testId={testId}
    />
  );
}

function Figures({
  scope,
  asOf: asked,
  onDay,
  onShowAll,
  category,
  categoryName,
  categories,
  categoryPending,
  categoryError,
  onCategory,
}: {
  scope: Scope;
  /** The day the figures count to, or empty for the server's today. */
  asOf: string;
  /** Called with the server's today and the day the figures count to, as the registrants report gives them. */
  onDay: (day: { today: string | null; asOf: string | null }) => void;
  onShowAll: () => void;
  category: string;
  categoryName?: string;
  categories: Array<DiseaseCategory>;
  categoryPending: boolean;
  categoryError?: { error: Error; retry: () => void };
  onCategory: (category: string) => void;
}) {
  const { t } = useTranslation();
  const { careCascade, dashboard } = useConfig<Config>();
  const params = useMemo(() => ({ ...(asked && { endDate: asked }), ...scope }), [asked, scope]);
  const clinics = useClinicNames(scope);
  const clinic = [clinics.cardiac, clinics.primaryCare].filter(Boolean).join(', ') || null;

  const { counted, countParams, pending } = useCountParams(params);
  const collapsible = useCollapsedSections();
  const whileLimitRead = (report: ReturnType<typeof useReportDataset>) => ({
    ...report,
    isLoading: report.isLoading || pending,
  });
  const registrantsReport = whileLimitRead(useReportDataset(counted ? dashboard.registrantsReport : null, countParams));
  const registrants = useMemo(() => registrantCounts(registrantsReport.rows), [registrantsReport.rows]);
  const asOf = asked || registrantsReport.endDate || '';
  useEffect(
    () => onDay({ today: registrantsReport.today, asOf: asOf || null }),
    [onDay, registrantsReport.today, asOf],
  );
  // Only sex, age and disease take the category; the tiles and status keep every disease.
  const categoryParams = useMemo(() => ({ ...countParams, category }), [countParams, category]);
  const categoryReport = whileLimitRead(
    useReportDataset(counted && category ? dashboard.registrantsReport : null, categoryParams),
  );
  const demographicReport = category ? categoryReport : registrantsReport;
  const demographics = useMemo(() => registrantCounts(demographicReport.rows), [demographicReport.rows]);
  const activeCounted = category ? demographics.sex.reduce((sum, { value }) => sum + value, 0) : registrants.active;

  const cascadeReport = whileLimitRead(useReportDataset(counted ? careCascade.report : null, countParams));
  // Before the server's today, which counts Covered today and adherence only for today.
  const isPast = Boolean(asked && cascadeReport.today && asked < cascadeReport.today);
  const { cascade, leftOutToday } = useMemo(() => {
    const steps = cascadeSteps(cascadeReport.rows, careCascade.steps);
    const dated = isPast ? steps.filter(({ step }) => !stepsCountedToday.includes(step)) : steps;
    return { cascade: dated, leftOutToday: dated.length < steps.length };
  }, [cascadeReport.rows, careCascade.steps, isPast]);
  // Adherent is a share of Initiated BPG, as the design corrects ACT 2.0, rather than of Covered today.
  const labelOf = (...steps: Array<string>) => cascade.find(({ step }) => steps.includes(step))?.label;
  const adherent = labelOf(...adherentSteps);
  const initiated = labelOf('Initiated', 'Initiated BPG');
  const adherentShare = adherent && initiated ? { [adherent]: initiated } : undefined;

  const waitlistReport = whileLimitRead(useReportDataset(counted ? dashboard.waitlistReport : null, countParams));
  const waitlist = useMemo(() => waitlistCounts(waitlistReport.rows), [waitlistReport.rows]);
  const urgencyColours = urgencyScale(waitlist.urgencies);
  const phone = useLayoutType() === 'phone';
  const [waitlistAsTable, setWaitlistAsTable] = useState(phone);

  const optimisationReport = whileLimitRead(
    useReportDataset(counted ? dashboard.medicalOptimisationReport : null, countParams),
  );
  const screeningReport = whileLimitRead(
    useReportDataset(counted && dashboard.showScreening ? dashboard.screeningCascadeReport : null, countParams),
  );
  const diagnosesReport = whileLimitRead(
    useReportDataset(counted && dashboard.showScreening ? dashboard.screeningDiagnosesReport : null, countParams),
  );

  const measures = optimisationReport.rows
    .map((row: ReportRow) => {
      const done = Number(row.done ?? 0);
      const notDone = row.not_done === null || row.not_done === undefined ? null : Number(row.not_done);
      return { measure: String(row.measure), label: measureLabel(t, String(row.measure)), done, notDone };
    })
    .sort((a, b) => (measureOrder.indexOf(a.measure) + 1 || 99) - (measureOrder.indexOf(b.measure) + 1 || 99));
  const waitlistFigures = measures.filter((measure) => measure.measure === drawnWaitlistMeasure);
  const onlyWaitlistFigures = Boolean(waitlistReport.error) && !optimisationReport.error && waitlistFigures.length > 0;
  const optimisationMeasures = measures.filter((measure) => !waitlistMeasures.includes(measure.measure));

  // The report's first step is active RHD, which is not part of screening. The rest are named for what the report counts:
  // its Diagnosed step is a diagnosis Category recorded on Patient Information, not an Echocardiogram encounter (AR-201).
  const screeningStepNames: Record<string, string> = {
    'Confirmatory Diagnosis': t('screenedPositive', 'Screened positive'),
    Diagnosed: t('diagnosisRecorded', 'Diagnosis recorded'),
    'Heart Disease': t('heartDisease', 'Heart disease'),
  };
  const screening = screeningReport.rows
    .filter((row) => row.step !== 'Active')
    .map((row) => ({
      label: screeningStepNames[String(row.step)] ?? String(row.step),
      value: Number(row.patients ?? 0),
    }));
  const diagnosisNames: Record<string, string> = {
    'Rheumatic Heart Disease/Rheumatic Fever': t('rhd', 'RHD'),
    'Congenital heart disease': t('congenital', 'Congenital'),
    'Other heart disease': t('otherDisease', 'Other'),
  };
  const byBreakdown = (breakdown: string, column: string) =>
    diagnosesReport.rows
      .filter((row) => row.breakdown === breakdown)
      .map((row) => ({ label: String(row[column] ?? t('none', 'None')), value: Number(row.patients ?? 0) }));
  const diagnoses = byBreakdown('category', 'category').map((count) => ({
    ...count,
    name: diagnosisNames[count.label],
  }));
  const rhdDetails = byBreakdown('rhdDetails', 'details');
  const screenDetectedRhd = rhdDetails.reduce((sum, count) => sum + count.value, 0);

  // By the report's step names, not careCascade.steps, which sets what the cascade section draws.
  const stepCount = (...steps: Array<string>) => {
    const row = cascadeReport.rows.find((row) => steps.includes(String(row.step)));
    return row ? Number(row.patients ?? 0) : null;
  };
  const activeRhd = stepCount('Active');
  const prescribed = stepCount('Prescribed', 'Prescribed Prophylaxis');
  const section = { clinic, onShowAll };
  const prescribedStep = cascadeReport.rows.find((row) =>
    ['Prescribed', 'Prescribed Prophylaxis'].includes(String(row.step)),
  );
  const stepOfLabel = (label: string) => cascade.find((step) => step.label === label)?.step;
  const registrantsBy =
    (breakdown: string) =>
    (label: string): Figure => ({ figure: 'registrants', breakdown, label });

  // A section that could not load gives no rows, so the file never shows its zeros as counts.
  const keyFigures = t('keyFigures', 'Key figures');
  const loaded = (report: { error?: Error }, rows: () => Array<CountRow>) => (report.error ? [] : rows());
  const waitlistSection = t('proceduralWaitlist', 'Procedural waitlist');
  const activeName = t('activeRegistrants', 'Active registrants');
  const withCategory = (group: string) => (categoryName ? `${group}, ${categoryName}` : group);
  const ofTheActive = t(
    'medicalOptimisationDescription',
    'Of the {{count}} active registrants, except the warfarin row, which counts only those on warfarin',
    { count: registrants.active },
  );
  // The export names each bar's two segments as the card does: Yes and No, or Done and Still waiting.
  const measureRows = (sectionName: string, list: Array<Measure>, [done, notDone]: [string, string]) =>
    list.flatMap((measure) =>
      countRows(
        sectionName,
        measure.label,
        measure.notDone === null
          ? [{ label: '', value: measure.done }]
          : [
              { label: done, value: measure.done },
              { label: notDone, value: measure.notDone },
            ],
        asOf,
      ),
    );
  const csvRows: Array<CountRow> = [
    ...loaded(registrantsReport, () =>
      countRows(
        keyFigures,
        '',
        [
          { label: t('registered', 'Registered'), value: registrants.registered },
          { label: t('active', 'Active'), value: registrants.active },
        ],
        asOf,
      ),
    ),
    ...loaded(cascadeReport, () =>
      prescribed === null
        ? []
        : countRows(
            keyFigures,
            '',
            [{ label: t('onSecondaryProphylaxis', 'On secondary prophylaxis'), value: prescribed }],
            asOf,
          ),
    ),
    ...loaded(waitlistReport, () =>
      countRows(
        keyFigures,
        '',
        [
          { label: t('waitingForAProcedure', 'Waiting for a procedure'), value: waitlist.patients },
          { label: t('openRecommendationsFigure', 'Open recommendations'), value: waitlist.total },
        ],
        asOf,
      ),
    ),
    ...loaded(registrantsReport, () =>
      countRows(t('registrantStatus', 'Registrant status'), '', registrants.status, asOf),
    ),
    ...loaded(cascadeReport, () =>
      countRows(
        t('rhdCareCascade', 'RHD care cascade'),
        '',
        cascade.map(({ label, value }) => ({ label: t(label), value })),
        asOf,
      ),
    ),
    ...loaded({ ...demographicReport, ...categoryError }, () => [
      ...countRows(activeName, withCategory(getCoreTranslation('sex')), demographics.sex, asOf),
      ...countRows(activeName, withCategory(getCoreTranslation('age')), demographics.age, asOf),
      ...countRows(activeName, withCategory(t('disease', 'Disease')), demographics.category, asOf),
    ]),
    ...loaded(waitlistReport, () => [
      ...waitlist.rows.flatMap((row) =>
        countRows(
          waitlistSection,
          waitlistName(t, row.procedure),
          row.counts.map((value, index) => ({ label: waitlistName(t, waitlist.urgencies[index]), value })),
          asOf,
        ),
      ),
    ]),
    ...loaded(optimisationReport, () =>
      measureRows(waitlistSection, waitlistFigures, [t('done', 'Done'), t('stillWaiting', 'Still waiting')]),
    ),
    ...loaded(waitlistReport, () => [
      ...countRows(
        waitlistSection,
        t('performedLast12Months', 'Performed in the last 12 months'),
        [
          { label: t('mitralBalloonValvuloplasty', 'Mitral balloon valvuloplasty'), value: waitlist.performed.bmv },
          { label: t('surgery', 'Surgery'), value: waitlist.performed.surgery },
        ],
        asOf,
      ),
    ]),
    ...loaded(optimisationReport, () =>
      measureRows(t('medicalOptimisation', 'Medical optimisation'), optimisationMeasures, [
        t('yes', 'Yes'),
        t('no', 'No'),
      ]),
    ),
    ...(dashboard.showScreening && !screeningReport.error && !diagnosesReport.error
      ? [
          ...countRows(t('screeningCascade', 'Screening cascade'), t('cascade', 'Cascade'), screening, asOf),
          ...countRows(
            t('screeningCascade', 'Screening cascade'),
            t('whatTheDiagnosisFound', 'What the diagnosis found'),
            diagnoses,
            asOf,
          ),
          ...countRows(t('screeningCascade', 'Screening cascade'), t('rhdDetails', 'RHD details'), rhdDetails, asOf),
        ]
      : []),
  ];
  useCountsCsv(
    'figures',
    csvRows,
    categoryPending ||
      [registrantsReport, demographicReport, cascadeReport, waitlistReport, optimisationReport].some(
        (report) => report.isLoading,
      ) ||
      screeningReport.isLoading ||
      diagnosesReport.isLoading,
  );

  return (
    <>
      <div className={styles.figures} {...{ [sectionAttribute]: 'keyFigures' }}>
        <FigureTile
          label={t('registered', 'Registered')}
          value={registrants.registered}
          note={t('everyStatus', 'every status')}
          isLoading={registrantsReport.isLoading}
          error={registrantsReport.error}
          figure={{ figure: 'registrants', breakdown: 'registered' }}
        />
        <FigureTile
          label={t('active', 'Active')}
          value={registrants.active}
          note={t('enrolledAndAlive', 'enrolled and alive')}
          isLoading={registrantsReport.isLoading}
          error={registrantsReport.error}
          figure={{ figure: 'registrants', breakdown: 'active' }}
        />
        <FigureTile
          label={t('onSecondaryProphylaxis', 'On secondary prophylaxis')}
          value={prescribed}
          note={
            activeRhd === null
              ? t('activeRhdNotReported', 'active RHD not reported')
              : t('shareOfActiveRhd', '{{share}}% of active RHD', { share: share(prescribed ?? 0, activeRhd) })
          }
          isLoading={cascadeReport.isLoading}
          error={cascadeReport.error}
          figure={prescribedStep && { figure: 'cascade', step: String(prescribedStep.step) }}
        />
        <FigureTile
          label={t('waitingForAProcedure', 'Waiting for a procedure')}
          value={waitlist.patients}
          note={t('openRecommendations', '{{count}} open recommendations', { count: waitlist.total })}
          isLoading={waitlistReport.isLoading}
          error={waitlistReport.error}
          figure={{ figure: 'waitlist', breakdown: 'total' }}
        />
      </div>
      <div className={styles.grid}>
        <Section
          title={t('registrantStatus', 'Registrant status')}
          description={t('registrantsByStatus', 'All {{count}} registrants, by where their registration stands', {
            count: registrants.registered,
          })}
          state={stateOf(registrantsReport, !registrants.registered)}
          collapse={collapsible('status')}
          exportId="status"
          {...section}
        >
          <CountsDonut
            name={t('registrantStatus', 'Registrant status')}
            counts={registrants.status}
            centre={t('registrants', 'registrants')}
            testId="dashboard-status"
            withShare
            figureOf={registrantsBy('status')}
          />
        </Section>
        <Section
          title={t('rhdCareCascade', 'RHD care cascade')}
          description={
            leftOutToday
              ? t(
                  'careCascadePastDescription',
                  'Active RHD patients; each step is a share of the one before. Coverage and adherence are left out, as ACT Core keeps them only for today.',
                )
              : t(
                  'careCascadeDescription',
                  'Active RHD patients; each step is a share of the one before, Adherent of Initiated',
                )
          }
          state={stateOf(cascadeReport, allZero(cascade))}
          collapse={collapsible('cascade')}
          exportId="cascade"
          {...section}
        >
          <CascadeBars
            name={t('rhdCareCascade', 'RHD care cascade')}
            steps={cascade}
            shareOf={adherentShare}
            testId="dashboard-cascade-step"
            figureOf={(label) => ({ figure: 'cascade', step: stepOfLabel(label) })}
          />
        </Section>
        <Section
          title={
            categoryPending
              ? activeName
              : t('activeRegistrantsCount', 'Active registrants: {{count}}', { count: activeCounted })
          }
          name={activeName}
          description={
            categoryName
              ? t(
                  'activeRegistrantsWithDiseaseDescription',
                  'Sex, age and disease of the patients active today with {{disease}}',
                  {
                    disease: categoryName,
                    interpolation: { escapeValue: false },
                  },
                )
              : t('activeRegistrantsDescription', 'Sex, age and disease of the patients active today')
          }
          state={{
            ...stateOf(demographicReport, !activeCounted),
            isLoading: demographicReport.isLoading || categoryPending,
            ...categoryError,
          }}
          emptyText={
            categoryName
              ? t('nobodyWithDiseaseToCount', 'Nobody with {{disease}} to count', {
                  disease: categoryName,
                  interpolation: { escapeValue: false },
                })
              : undefined
          }
          controls={
            <Select
              id="dashboard-disease"
              className={styles.diseaseFilter}
              labelText={t('disease', 'Disease')}
              value={category}
              onChange={(event) => onCategory(event.target.value)}
            >
              <SelectItem value="" text={t('allDiseases', 'All diseases')} />
              {categories.map(({ uuid, display }) => (
                <SelectItem key={uuid} value={uuid} text={display} />
              ))}
            </Select>
          }
          wide
          collapse={collapsible('active')}
          exportId="active"
          {...section}
        >
          <div className={styles.columns}>
            <div>
              <h4 className={styles.subheading}>{getCoreTranslation('sex')}</h4>
              <CountsDonut
                name={getCoreTranslation('sex')}
                counts={demographics.sex}
                centre={t('activeCentre', 'active')}
                testId="dashboard-sex"
                withShare
                figureOf={registrantsBy('sex')}
              />
            </div>
            <div>
              <h4 className={styles.subheading}>{getCoreTranslation('age')}</h4>
              <Columns
                name={getCoreTranslation('age')}
                counts={demographics.age}
                testId="dashboard-age"
                figureOf={registrantsBy('age')}
              />
            </div>
            <div>
              <h4 className={styles.subheading}>{t('disease', 'Disease')}</h4>
              <Bars
                counts={demographics.category}
                testId="dashboard-category"
                figureOf={registrantsBy('disease')}
                coloured
              />
            </div>
          </div>
        </Section>
        <Section
          title={
            registrantsReport.error
              ? t('proceduralWaitlistPatients', 'Procedural waitlist: {{count}} patients', { count: waitlist.patients })
              : t(
                  'proceduralWaitlistOfActive',
                  'Procedural waitlist: {{count}} of {{active}} active patients are waiting for a procedure',
                  { count: waitlist.patients, active: registrants.active },
                )
          }
          name={t('proceduralWaitlist', 'Procedural waitlist')}
          description={t(
            'waitlistDescription',
            "Open recommendations in each active patient's latest consultation, by urgency",
          )}
          state={
            onlyWaitlistFigures
              ? stateOf(optimisationReport, false)
              : stateOf(
                  waitlistReport,
                  !waitlist.total &&
                    !waitlist.performed.bmv &&
                    !waitlist.performed.surgery &&
                    !optimisationReport.error &&
                    waitlistFigures.every((measure) => !measure.done && !measure.notDone),
                )
          }
          wide
          collapse={collapsible('waitlist')}
          exportId="waitlist"
          {...section}
        >
          {onlyWaitlistFigures ? (
            <SectionError name={waitlistSection} retry={() => void waitlistReport.mutate()} />
          ) : waitlistAsTable ? (
            <div className={styles.tableContainer}>
              <Table size="sm" aria-label={t('proceduralWaitlist', 'Procedural waitlist')}>
                <TableHead>
                  <TableRow>
                    <TableHeader>{t('procedure', 'Procedure')}</TableHeader>
                    {waitlist.urgencies.map((urgency) => (
                      <TableHeader key={urgency}>
                        {phone ? urgencyHeader(urgency, waitlist.urgencies) : waitlistName(t, urgency)}
                      </TableHeader>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {waitlist.rows.map((row) => (
                    <TableRow key={row.procedure} data-testid="dashboard-waitlist-row">
                      <TableCell>{waitlistName(t, row.procedure)}</TableCell>
                      {row.counts.map((count, index) => (
                        <TableCell key={waitlist.urgencies[index]}>
                          <CountLink
                            value={count}
                            figure={
                              count
                                ? {
                                    figure: 'waitlist',
                                    breakdown: 'open',
                                    procedure: row.procedure,
                                    urgency: waitlist.urgencies[index],
                                  }
                                : undefined
                            }
                          />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {phone &&
                waitlist.urgencies.some((urgency) => urgencyHeader(urgency, waitlist.urgencies) !== urgency) && (
                  <p className={styles.performed}>
                    {waitlist.urgencies.map((urgency) => waitlistName(t, urgency)).join(', ')}
                  </p>
                )}
            </div>
          ) : (
            <SegmentedBars
              name={t('urgency', 'Urgency')}
              segments={waitlist.urgencies.map((urgency) => ({
                label: waitlistName(t, urgency),
                colour: urgencyColours[urgency],
              }))}
              rows={waitlist.rows.map((row) => ({
                key: row.procedure,
                label: waitlistName(t, row.procedure),
                values: row.counts,
                end: (
                  <span className={styles.count}>
                    <CountLink
                      value={row.counts.reduce((sum, count) => sum + count, 0)}
                      figure={{ figure: 'waitlist', breakdown: 'open', procedure: row.procedure }}
                    />
                  </span>
                ),
              }))}
              testId="dashboard-waitlist-total"
            />
          )}
          {!onlyWaitlistFigures && (
            // Beside the waiting recommendations it switches, not under the Done bar and the performed counts (AR-204).
            <div className={styles.chartToggle}>
              <Button kind="ghost" size="sm" onClick={() => setWaitlistAsTable(!waitlistAsTable)}>
                {waitlistAsTable ? t('showAsAChart', 'Show as a chart') : t('showAsATable', 'Show as a table')}
              </Button>
            </div>
          )}
          {optimisationReport.error ? (
            <p className={styles.performed}>
              {t('waitlistFigureCouldNotLoad', '{{figure}} could not load', {
                figure: measureLabel(t, drawnWaitlistMeasure),
              })}
            </p>
          ) : (
            waitlistFigures.length > 0 && (
              <>
                <MeasureBars
                  measures={waitlistFigures}
                  name={t('recommendationOutcome', 'Recommendation outcome')}
                  testId="dashboard-procedure-measure"
                  unit="recommendations"
                />
              </>
            )
          )}
          {!onlyWaitlistFigures && (
            <div className={styles.sectionFooter}>
              <p className={styles.performed} data-testid="dashboard-performed">
                <Trans
                  t={t}
                  i18nKey="performedInYear"
                  defaults="Performed in the 12 months to the date shown: mitral balloon valvuloplasty <bmv>{{bmv}}</bmv>, surgery <surgery>{{surgery}}</surgery>"
                  values={waitlist.performed}
                  components={{
                    bmv: (
                      <CountLink
                        value={waitlist.performed.bmv}
                        figure={{
                          figure: 'waitlist',
                          breakdown: 'performed',
                          procedure: 'Mitral balloon valvuloplasty',
                        }}
                      />
                    ),
                    surgery: (
                      <CountLink
                        value={waitlist.performed.surgery}
                        figure={{ figure: 'waitlist', breakdown: 'performed', procedure: 'Surgery' }}
                      />
                    ),
                  }}
                />
              </p>
            </div>
          )}
        </Section>
        <Section
          title={t('medicalOptimisation', 'Medical optimisation')}
          description={ofTheActive}
          state={stateOf(
            optimisationReport,
            optimisationMeasures.every((measure) => !measure.done && !measure.notDone),
          )}
          wide
          collapse={collapsible('optimisation')}
          exportId="optimisation"
          {...section}
        >
          <MeasureBars measures={optimisationMeasures} name={t('outcome', 'Outcome')} testId="dashboard-measure" />
          {optimisationMeasures
            .filter((measure) => measure.notDone === null)
            .map((measure) => (
              <p key={measure.measure} className={styles.sectionFooter} data-testid="dashboard-measure-count">
                <span className={styles.performed}>{measure.label}</span>
                <span className={styles.count}>
                  <CountLink value={measure.done} figure={{ figure: 'optimisation', measure: measure.measure }} />
                </span>
              </p>
            ))}
        </Section>
        {dashboard.showScreening && (
          <div className={`${styles.wide} ${styles.keepTogether}`} data-jump="screening" data-export-card="">
            <ActHomeCard
              {...collapsible('screening')}
              title={t('screening', 'Screening')}
              tag={
                <Tag type="cool-gray" size="sm">
                  {t('screeningProgrammeSites', 'Screening programme sites')}
                </Tag>
              }
            >
              <Tabs>
                <TabList aria-label={t('screening', 'Screening')}>
                  <Tab>{t('screeningCascade', 'Screening cascade')}</Tab>
                  <Tab>{t('screeningCounts', 'Screening counts')}</Tab>
                  <Tab>{t('screeningFromRegistrations', 'Screening, from registrations')}</Tab>
                </TabList>
                <TabPanels>
                  <TabPanel>
                    <Section
                      title={t('screeningCascade', 'Screening cascade')}
                      description={t(
                        'screeningCascadeDescription',
                        'Registrants found by screening (Screen + Yes), and the diagnosis each was given',
                      )}
                      state={{
                        isLoading: screeningReport.isLoading || diagnosesReport.isLoading,
                        error: screeningReport.error ?? diagnosesReport.error,
                        retry: () => {
                          if (screeningReport.error) {
                            void screeningReport.mutate();
                          }
                          if (diagnosesReport.error) {
                            void diagnosesReport.mutate();
                          }
                        },
                        isEmpty: allZero(screening) && allZero(diagnoses),
                      }}
                      embedded
                      exportId="screeningCascade"
                      {...section}
                    >
                      <div className={styles.columns}>
                        <div>
                          <h4 className={styles.subheading}>{t('cascade', 'Cascade')}</h4>
                          <CascadeBars
                            name={t('screeningCascade', 'Screening cascade')}
                            steps={screening}
                            testId="dashboard-screening-step"
                          />
                        </div>
                        <div>
                          <h4 className={styles.subheading}>
                            {t('whatTheDiagnosisFound', 'What the diagnosis found')}
                          </h4>
                          <CountsDonut
                            name={t('whatTheDiagnosisFound', 'What the diagnosis found')}
                            counts={diagnoses}
                            centre={t('diagnosed', 'diagnosed')}
                            testId="dashboard-screening-category"
                          />
                        </div>
                        <div>
                          <h4 className={styles.subheading}>
                            {t('screenDetectedRhd', 'RHD details of the {{count}}', { count: screenDetectedRhd })}
                          </h4>
                          <Bars counts={rhdDetails} testId="dashboard-screening-details" coloured />
                        </div>
                      </div>
                    </Section>
                  </TabPanel>
                  <TabPanel>
                    <RhdScreening scope={scope} {...section} />
                  </TabPanel>
                  <TabPanel>
                    <ScreeningFromRegistrations
                      scope={scope}
                      asOf={asked}
                      today={registrantsReport.today}
                      {...section}
                    />
                  </TabPanel>
                </TabPanels>
              </Tabs>
            </ActHomeCard>
          </div>
        )}
        <div className={styles.wide}>
          <div {...{ [sectionAttribute]: 'runCharts' }}>
            <RunChartCard scope={scope} asOf={asked} />
          </div>
        </div>
      </div>
    </>
  );
}

const screenOrder = ['Yes', 'No', 'Not recorded'];
const registrationAgeOrder = ['Children 0-9', 'Adolescents 10-19', 'Adults 20+', 'Age unknown'];
// The screening settings, then the answers that are not screening, as the form lists them; then a screen-positive
// patient with no answer, and a patient never asked, as the form asks only when Screen + is Yes (AR-203).
const detectionOrder = [
  'School',
  'Community',
  'Health facility',
  'Clinical presentation',
  'Pregnancy / labor',
  'Coincidental finding',
  'Post-mortem',
  'Other',
  'Not recorded',
  'Not screen-positive',
];

/** The rows of a breakdown in the order given, a label the order does not name last. */
const inOrder = (rows: Array<ReportRow>, breakdown: string, order: Array<string>): Array<Count> =>
  rows
    .filter((row) => row.breakdown === breakdown)
    .map((row) => ({ label: String(row.label), value: Number(row.patients ?? 0) }))
    .sort((a, b) => (order.indexOf(a.label) + 1 || 99) - (order.indexOf(b.label) + 1 || 99));

/** The screening figures the registry can give from its registrations, for a registration period. */
function ScreeningFromRegistrations({
  scope,
  asOf,
  today,
  clinic,
  onShowAll,
}: {
  scope: Scope;
  /** The Dashboard's day, or empty for the server's today. */
  asOf: string;
  /** The server's today, once a report has given it. */
  today: string | null;
  clinic: string | null;
  onShowAll: () => void;
}) {
  const { t } = useTranslation();
  const { dashboard } = useConfig<Config>();
  const [chosen, setChosen] = useState<{ start?: string; end?: string }>({});
  const askedEnd = chosen.end ?? asOf;
  const askedStart = chosen.start && chosen.start <= (askedEnd || today || chosen.start) ? chosen.start : '';
  // A date left out takes the report's default: the server's today, and the 365 days up to the end.
  const params = useMemo(
    () => ({ ...(askedStart && { startDate: askedStart }), ...(askedEnd && { endDate: askedEnd }), ...scope }),
    [askedStart, askedEnd, scope],
  );
  const { counted, countParams, pending } = useCountParams(params);
  const report = useReportDataset(counted ? dashboard.screeningReport : null, countParams);
  const { rows } = report;
  const start = report.startDate ?? askedStart;
  const end = report.endDate ?? askedEnd;
  const registered = Number(rows.find((row) => row.breakdown === 'total')?.patients ?? 0);
  const female = Number(rows.find((row) => row.breakdown === 'female')?.patients ?? 0);
  // Core's other is the gender word, so the detection answer keeps an ACT key of its own.
  const detected = inOrder(rows, 'detected', detectionOrder).map((count) =>
    count.label === 'Other' ? { ...count, name: t('otherDetection', 'Other') } : count,
  );
  const pickDate = (key: 'start' | 'end') => (date: Date) => {
    const day = date && dayjs(date).format('YYYY-MM-DD');
    if (day && day >= earliestAsOf) {
      setChosen((current) => ({ ...current, [key]: day }));
    }
  };
  const section = t('screeningFromRegistrations', 'Screening, from registrations');
  const period = t('periodRange', '{{start}} to {{end}}', { start, end });
  useCountsCsv(
    'registrations',
    report.error
      ? []
      : [
          ...countRows(
            section,
            '',
            [
              { label: t('registered', 'Registered'), value: registered },
              { label: getCoreTranslation('female'), value: female },
            ],
            period,
          ),
          ...countRows(section, t('screenPlus', 'Screen +'), inOrder(rows, 'screen', screenOrder), period),
          ...countRows(
            section,
            t('ageAtRegistration', 'Age at registration'),
            inOrder(rows, 'age', registrationAgeOrder),
            period,
          ),
          ...countRows(section, t('caseDetectedBy', 'Case detected by'), detected, period),
        ],
    report.isLoading || pending,
    { registeredFrom: start, registeredTo: end },
  );

  return (
    <Section
      title={t('screeningFromRegistrations', 'Screening, from registrations')}
      description={t(
        'screeningFromRegistrationsDescription',
        'Patients registered in the period: what the registry itself can say about screening',
      )}
      state={{ ...stateOf(report, !registered), isLoading: report.isLoading || pending }}
      clinic={clinic}
      onShowAll={onShowAll}
      embedded
      exportId="registrations"
      controls={
        <div className={styles.registrationControls}>
          <InlineNotification
            kind="info"
            statusIconDescription={t('infoIcon', 'info icon')}
            lowContrast
            hideCloseButton
            title={t(
              'registrationsNotScreening',
              'Counts registered patients, not people screened: a screen-negative child is never registered.',
            )}
          />
          <div className={styles.filters}>
            <OpenmrsDatePicker
              id="dashboard-registered-from"
              labelText={t('registeredFrom', 'Registered from')}
              value={start ? dayjs(start).toDate() : null}
              minDate={dayjs(earliestAsOf).toDate()}
              maxDate={end ? dayjs(end).toDate() : undefined}
              onChange={pickDate('start')}
            />
            <OpenmrsDatePicker
              id="dashboard-registered-to"
              labelText={t('registeredTo', 'Registered to')}
              value={end ? dayjs(end).toDate() : null}
              minDate={dayjs(start || earliestAsOf).toDate()}
              maxDate={today ? dayjs(today).toDate() : undefined}
              onChange={pickDate('end')}
            />
          </div>
        </div>
      }
    >
      <div className={styles.columns}>
        <div className={styles.registrationTiles}>
          <div className={styles.registrationPair}>
            <Tile className={styles.tile} data-testid="dashboard-registration-tile">
              <span className={styles.tileLabel}>{t('registered', 'Registered')}</span>
              <span className={styles.tileValue}>{registered}</span>
            </Tile>
            <Tile className={styles.tile} data-testid="dashboard-registration-tile">
              <span className={styles.tileLabel}>{getCoreTranslation('female')}</span>
              <span className={styles.tileValue}>{share(female, registered)}%</span>
            </Tile>
          </div>
          <div>
            <h4 className={styles.subheading}>{t('screenPlus', 'Screen +')}</h4>
            <Bars counts={inOrder(rows, 'screen', screenOrder)} testId="dashboard-screen-positive" />
          </div>
        </div>
        <div>
          <h4 className={styles.subheading}>{t('ageAtRegistration', 'Age at registration')}</h4>
          <Bars counts={inOrder(rows, 'age', registrationAgeOrder)} testId="dashboard-registration-age" />
        </div>
        <div>
          <h4 className={styles.subheading}>{t('caseDetectedBy', 'Case detected by')}</h4>
          <CountsDonut
            name={t('caseDetectedBy', 'Case detected by')}
            counts={detected}
            centre={t('registeredCentre', 'registered')}
            testId="dashboard-detected"
          />
          <p className={styles.note}>
            {t(
              'notScreenPositiveNote',
              'Patient Information asks where a patient was screened only when Screen + is Yes. Not screen-positive counts the patients never asked; Not recorded, the screen-positive with no answer.',
            )}
          </p>
        </div>
      </div>
    </Section>
  );
}

/**
 * ACT 2.0's RHD screening section, named for the Screening counts page whose monthly counts it sums for a period. It
 * says how many of the period's months were entered, as a month not entered adds nothing and the sums look complete.
 */
function RhdScreening({ scope, clinic, onShowAll }: { scope: Scope; clinic: string | null; onShowAll: () => void }) {
  const { t } = useTranslation();
  const { settingLabel, metricLabel } = useScreeningLabels();
  const [chosen, setChosen] = useState<{ start?: string; end?: string }>({});
  // The months offered count back from the server's, which each answer gives.
  const [currentMonth, setCurrentMonth] = useState<string>();
  const months = useMemo(
    () => (currentMonth ? recentMonths(currentMonth, screeningMonthsOffered) : []),
    [currentMonth],
  );
  // The twelve months to the last one ended, as a clinic enters a month once it has ended; ACT Core's default, so
  // asked for with no months until one is chosen.
  const end = chosen.end ?? months[1];
  // Never before the months the From list offers, so the list shows the month counted from.
  const yearToEnd = end && dayjs(`${end}-01`).subtract(11, 'month').format('YYYY-MM');
  const oldest = months[months.length - 1];
  const start = chosen.start && chosen.start <= end ? chosen.start : yearToEnd < oldest ? oldest : yearToEnd;
  const picked = Boolean(chosen.start || chosen.end);
  // ACT Core holds a site administrator to their clinics; with none, ask nothing.
  const limit = useClinicLimit();
  const counted = limit.status === 'none' || (limit.status === 'ready' && limit.uuids.length > 0);
  const pending = limit.status === 'pending';
  const params = useMemo(
    () => (counted ? { clinics: Object.values(scope), ...(picked && { startMonth: start, endMonth: end }) } : null),
    [counted, scope, picked, start, end],
  );
  const { summary, error, isLoading, mutate } = useScreeningSummary(params);
  useEffect(() => {
    if (summary?.currentMonth) {
      setCurrentMonth(summary.currentMonth);
    }
  }, [summary?.currentMonth]);
  const screened = summary?.screened ?? 0;
  // The clinics summed: those chosen, else a clinic-limited administrator's own; none known when every clinic is summed.
  const clinicsSummed = new Set(Object.values(scope)).size || (limit.status === 'ready' ? limit.uuids.length : 0);
  // The months ACT Core summed, which it says.
  const monthsInPeriod = summary
    ? dayjs(`${summary.endMonth}-01`).diff(dayjs(`${summary.startMonth}-01`), 'month') + 1
    : 0;
  const expected = clinicsSummed * monthsInPeriod;
  // ACT Core counts the clinic months saved in the period.
  const entered = summary?.months ?? 0;
  const incomplete = clinicsSummed > 0 && entered < expected;
  const coverage = !clinicsSummed
    ? t('screeningMonthsEnteredEveryClinic', 'Counts entered for {{count}} months across all clinics', {
        count: entered,
      })
    : !incomplete
      ? t('screeningMonthsAllEntered', 'Counts entered for every month in the period')
      : clinicsSummed > 1
        ? t(
            'screeningMonthsEnteredAcross',
            'Counts entered for {{entered}} of {{expected}} months across {{clinics}} clinics. A month not entered adds nothing to these figures.',
            { entered, expected, clinics: clinicsSummed },
          )
        : t(
            'screeningMonthsEnteredOf',
            'Counts entered for {{entered}} of {{expected}} months. A month not entered adds nothing to these figures.',
            { entered, expected },
          );
  const monthSelect = (id: string, label: string, value: string, key: 'start' | 'end', options: Array<string>) => (
    <Select
      id={id}
      labelText={label}
      value={value}
      onChange={(event) => setChosen((current) => ({ ...current, [key]: event.target.value }))}
    >
      {options.map((option) => (
        <SelectItem key={option} value={option} text={monthName(option)} />
      ))}
    </Select>
  );

  // ACT Core adds the two clinics' months together.
  const together = t('clinicsAddedTogether', '{{clinics}} added together', { clinics: clinic });
  const counting =
    (Object.keys(scope).length > 1 ? together : clinic) ??
    (limit.status === 'ready'
      ? limit.names.join(', ') || t('yourClinics', 'your clinics')
      : t('everyClinic', 'every clinic'));
  const section = t('screeningCounts', 'Screening counts');
  const period = t('periodRange', '{{start}} to {{end}}', { start: summary?.startMonth, end: summary?.endMonth });
  useCountsCsv(
    'rhdScreening',
    error || !summary
      ? []
      : [
          ...countRows(
            section,
            '',
            [
              { label: t('monthsEntered', 'Months entered'), value: entered },
              { label: metricLabel.screened, value: screened },
              { label: metricLabel.females, value: summary.females ?? 0 },
              { label: metricLabel.positive, value: summary.positive ?? 0 },
            ],
            period,
          ),
          ...countRows(
            section,
            t('result', 'Result'),
            [
              { label: t('negative', 'Negative'), value: summary.negative ?? 0 },
              { label: metricLabel.positive, value: summary.positive ?? 0 },
            ],
            period,
          ),
          ...countRows(
            section,
            getCoreTranslation('age'),
            [
              { label: metricLabel.children, value: summary.children ?? 0 },
              { label: metricLabel.adolescents, value: summary.adolescents ?? 0 },
              { label: metricLabel.adults, value: summary.adults ?? 0 },
            ],
            period,
          ),
          ...countRows(
            section,
            t('setting', 'Setting'),
            settings.map((setting) => ({ label: settingLabel[setting], value: summary.settings?.[setting] ?? 0 })),
            period,
          ),
        ],
    isLoading || pending,
    { screeningFromMonth: summary?.startMonth ?? '', screeningToMonth: summary?.endMonth ?? '' },
  );

  return (
    <Section
      title={t('screeningCounts', 'Screening counts')}
      description={
        end
          ? t('rhdScreeningDescription', 'Monthly counts, {{clinic}}, {{start}} to {{end}}', {
              clinic: counting,
              start: monthName(start),
              end: monthName(end),
            })
          : t('rhdScreeningDescriptionNoPeriod', 'Monthly counts, {{clinic}}', { clinic: counting })
      }
      state={{
        isLoading: isLoading || pending,
        error,
        retry: () => void mutate(),
        isEmpty: !summary?.months,
      }}
      clinic={clinic}
      onShowAll={onShowAll}
      embedded
      exportId="rhdScreening"
      emptyText={
        clinic
          ? t('noScreeningCountsAt', 'No screening counts entered for {{clinic}} in the period', { clinic })
          : t('noScreeningCounts', 'No screening counts entered in the period')
      }
      wide
      controls={
        end && (
          <div className={styles.filters}>
            {monthSelect(
              'dashboard-screening-from',
              t('fromMonth', 'From'),
              start,
              'start',
              months.filter((month) => month <= end),
            )}
            {monthSelect('dashboard-screening-to', t('toMonth', 'To'), end, 'end', months)}
          </div>
        )
      }
    >
      {incomplete ? (
        <InlineNotification
          kind="warning"
          statusIconDescription={t('warningIcon', 'warning icon')}
          lowContrast
          hideCloseButton
          className={styles.screeningCoverage}
          title={coverage}
          data-testid="dashboard-screening-coverage"
        />
      ) : (
        <p className={styles.screeningCoverage} data-testid="dashboard-screening-coverage">
          {coverage}
        </p>
      )}
      <div className={styles.screeningTiles}>
        <Tile className={styles.tile} data-testid="dashboard-screening-tile">
          <span className={styles.tileLabel}>{metricLabel.screened}</span>
          <span className={styles.tileValue}>{screened.toLocaleString()}</span>
        </Tile>
        <Tile className={styles.tile} data-testid="dashboard-screening-tile">
          <span className={styles.tileLabel}>{metricLabel.females}</span>
          <span className={styles.tileValue}>{share(summary?.females ?? 0, screened)}%</span>
        </Tile>
        <Tile className={styles.tile} data-testid="dashboard-screening-tile">
          <span className={styles.tileLabel}>{metricLabel.positive}</span>
          <span className={styles.tileValue}>{(summary?.positive ?? 0).toLocaleString()}</span>
        </Tile>
      </div>
      <div className={styles.columns}>
        <div>
          <h4 className={styles.subheading}>{t('result', 'Result')}</h4>
          <Bars
            withShares
            counts={[
              { label: t('negative', 'Negative'), value: summary?.negative ?? 0 },
              { label: metricLabel.positive, value: summary?.positive ?? 0 },
            ]}
            testId="dashboard-screening-result"
          />
        </div>
        <div>
          <h4 className={styles.subheading}>{getCoreTranslation('age')}</h4>
          <Bars
            withShares
            counts={[
              { label: metricLabel.children, value: summary?.children ?? 0 },
              { label: metricLabel.adolescents, value: summary?.adolescents ?? 0 },
              { label: metricLabel.adults, value: summary?.adults ?? 0 },
            ]}
            testId="dashboard-screening-age"
          />
        </div>
        <div>
          <h4 className={styles.subheading}>{t('setting', 'Setting')}</h4>
          <Bars
            withShares
            counts={settings.map((setting) => ({
              label: settingLabel[setting],
              value: summary?.settings?.[setting] ?? 0,
            }))}
            testId="dashboard-screening-setting"
          />
        </div>
      </div>
      <p className={styles.note}>{t('sharesAddUpTo100', 'Shares are rounded so each group adds up to 100%.')}</p>
    </Section>
  );
}

const urlKeys = ['cardiacClinic', 'primaryCareClinic', 'asOf', 'category', ...figureKeys] as const;
type UrlKey = (typeof urlKeys)[number];
const noFigure = Object.fromEntries(figureKeys.map((key) => [key, ''])) as Record<(typeof figureKeys)[number], string>;

export default function Dashboard() {
  const { t } = useTranslation();
  const sessionScope = useProgrammeScope(false);
  // Clinics, date and open figure live in the URL, so a list can be shared and Back keeps them.
  const [url, setUrl, pending] = useUrlFilters(
    urlKeys,
    sessionScope.status === 'ready' ? sessionScope.params : sessionScope.status === 'error' ? {} : 'pending',
  );
  // Empty for today, which the reports take as the server's; the figures then say which day that was.
  const asOf = url.asOf;
  const [server, setServer] = useState<{ today: string | null; asOf: string | null }>({ today: null, asOf: null });
  // The server's days hold while a report for another day loads, or if it fails.
  const onDay = useCallback(
    (day: { today: string | null; asOf: string | null }) =>
      setServer((known) => ({ today: day.today ?? known.today, asOf: day.asOf ?? known.asOf })),
    [],
  );
  const setAsOf = (day: string) => setUrl({ asOf: day === server.today ? '' : day });
  const shownAsOf = asOf || server.asOf;
  const scope = useMemo(
    () =>
      pending
        ? undefined
        : (Object.fromEntries(
            Object.entries({ cardiacClinic: url.cardiacClinic, primaryCareClinic: url.primaryCareClinic }).filter(
              ([, uuid]) => uuid,
            ),
          ) as Scope),
    [pending, url.cardiacClinic, url.primaryCareClinic],
  );
  const setScope = useCallback(
    (next: Scope) =>
      setUrl({ cardiacClinic: next.cardiacClinic ?? '', primaryCareClinic: next.primaryCareClinic ?? '' }),
    [setUrl],
  );
  // One object until the URL changes, so the figure page's paging sees the same parameters on every redraw.
  const figure = useMemo(
    () =>
      sections.includes(url.figure as FigureSection)
        ? (Object.fromEntries(figureKeys.map((key) => [key, url[key]])) as Figure)
        : null,
    [url],
  );
  const defaultedKeys = sessionScope.status === 'ready' ? (Object.keys(sessionScope.params) as Array<UrlKey>) : [];
  const hrefOf = (change: Partial<Record<UrlKey, string>>) =>
    urlWithFilters(urlKeys, { ...url, ...change }, defaultedKeys);
  // Pushed, so the browser's Back undoes opening or leaving a figure; a removed chip only replaces.
  const go = (change: Partial<Record<UrlKey, string>>) => {
    window.history.pushState(window.history.state, '', hrefOf(change));
    setUrl(change);
  };
  const figureLinks = {
    href: (next: Figure) => hrefOf({ ...noFigure, ...next }),
    open: (next: Figure) => go({ ...noFigure, ...next }),
  };
  const clinicNames = useClinicNames(scope ?? {});
  const {
    categories,
    error: categoriesError,
    isLoading: categoriesLoading,
    retry: retryCategories,
  } = useDiseaseCategories();
  const categoryName = categories.find(({ uuid }) => uuid === url.category)?.display;
  // A category no answer names, such as one an old link carries, counts every disease.
  const category = categoryName ? url.category : '';
  const categoryPending = Boolean(url.category) && categoriesLoading;
  // A category asked for whose answers failed to load is an error, not every disease.
  const categoryError =
    url.category && categoriesError ? { error: categoriesError, retry: retryCategories } : undefined;
  const setCategory = (next: string) => setUrl({ category: next });
  const [csv, setCsv] = useState<
    Partial<Record<CsvPart, { rows: Array<CountRow>; isLoading: boolean; filters: PartFilters }>>
  >({});
  const putCsv = useCallback(
    (part: CsvPart, rows: Array<CountRow>, isLoading: boolean, filters: PartFilters) =>
      setCsv((current) => ({ ...current, [part]: { rows, isLoading, filters } })),
    [],
  );
  const csvRows = csvParts.flatMap((part) => csv[part]?.rows ?? []);
  const pageRef = useRef<HTMLDivElement>(null);
  const session = useSession();
  const { dashboard } = useConfig<Config>();
  const showScreening = dashboard.showScreening;
  // As Screening counts names what it counts: a site administrator's own clinics when no clinic is chosen.
  const limit = useClinicLimit();
  const clinicsCounted =
    [clinicNames.cardiac, clinicNames.primaryCare].filter(Boolean).join(', ') ||
    (limit.status === 'ready'
      ? limit.names.join(', ') || t('yourClinics', 'your clinics')
      : t('everyClinic', 'every clinic'));

  return (
    <div className={styles.page} ref={pageRef}>
      <div className={styles.noPrint}>
        <ActPageHeader title={t('dashboard', 'Dashboard')} illustration={<ReportsPictogram />} />
      </div>
      <header className={styles.printHeader}>
        <h1>{t('dashboard', 'Dashboard')}</h1>
        <p>
          {clinicsCounted}
          {shownAsOf &&
            ` · ${t('figuresAsOfDate', 'figures as of {{date}}', {
              date: formatDate(dayjs(shownAsOf).toDate(), { time: false, noToday: true }),
            })}`}
        </p>
        <p>
          {t('printedByOn', 'Printed by {{user}} on {{date}}', {
            user: session?.user?.person?.display ?? session?.user?.display ?? '',
            date: formatDate(new Date(), { noToday: true }),
          })}
          {' · '}
          {t('countsOnlyNoPatients', 'Counts only, no patient data')}
        </p>
      </header>
      <div className={styles.content}>
        {sessionScope.status === 'error' ? (
          <InlineNotification
            kind="error"
            statusIconDescription={t('errorIcon', 'error icon')}
            lowContrast
            hideCloseButton
            title={t('couldNotLoadDashboard', 'Could not load the dashboard')}
          />
        ) : !scope ? (
          <SkeletonText paragraph lineCount={6} />
        ) : figure ? (
          <DashboardFigure
            figure={figure}
            scope={scope}
            asOf={asOf}
            clinicNames={clinicNames}
            category={category}
            categoryName={categoryName}
            categoryPending={categoryPending}
            categoryFailed={Boolean(categoryError)}
            onCategory={setCategory}
            onFigure={(next) => setUrl({ ...noFigure, ...next })}
            onScope={setScope}
            onAsOf={setAsOf}
            onBack={() => go(noFigure)}
          />
        ) : (
          <>
            <div className={`${styles.filters} ${styles.toolbar} ${styles.noPrint}`}>
              <ClinicFilters scope={scope} onChange={setScope} idPrefix="dashboard" />
              <OpenmrsDatePicker
                id="dashboard-as-of"
                labelText={t('figuresAsOf', 'Figures as of')}
                value={shownAsOf ? dayjs(shownAsOf).toDate() : null}
                minDate={dayjs(earliestAsOf).toDate()}
                maxDate={server.today ? dayjs(server.today).toDate() : undefined}
                onChange={(date) => {
                  const day = date && dayjs(date).format('YYYY-MM-DD');
                  // The picker reports a year at each digit typed, as 0002, 0020 and 0202 on the way to 2026.
                  if (day && day >= earliestAsOf) {
                    setAsOf(day);
                  }
                }}
              />
              <div className={styles.download}>
                <JumpTo container={pageRef} showScreening={showScreening} />
                <DashboardExportButton
                  container={pageRef}
                  csvRows={csvRows}
                  csvLoading={csvParts.some((part) => csv[part]?.isLoading)}
                  filters={{ endDate: shownAsOf ?? '', ...scope }}
                  sectionFilters={{
                    rhdScreening: csv.rhdScreening?.filters,
                    registrations: csv.registrations?.filters,
                    active: categoryName ? { disease: categoryName } : undefined,
                  }}
                  clinics={clinicsCounted}
                  asOf={shownAsOf ?? ''}
                  showScreening={showScreening}
                />
              </div>
            </div>
            <FigureLinks.Provider value={figureLinks}>
              <CountsCsv.Provider value={putCsv}>
                <Figures
                  scope={scope}
                  asOf={asOf}
                  onDay={onDay}
                  onShowAll={() => setScope({})}
                  category={category}
                  categoryName={categoryName}
                  categories={categories}
                  categoryPending={categoryPending}
                  categoryError={categoryError}
                  onCategory={setCategory}
                />
              </CountsCsv.Provider>
            </FigureLinks.Provider>
          </>
        )}
      </div>
    </div>
  );
}
