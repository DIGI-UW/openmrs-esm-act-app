import React, { useEffect, useMemo } from 'react';
import dayjs from 'dayjs';
import { useTranslation } from 'react-i18next';
import {
  Button,
  InlineNotification,
  Pagination,
  SkeletonText,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@carbon/react';
import { ArrowLeftIcon, CloseIcon, formatDate, getCoreTranslation, useConfig } from '@openmrs/esm-framework';
import { type Config } from '../config-schema';
import { useReportDataset } from '../reports/report-dataset.resource';
import { DownloadCsvButton } from '../table-filters/download-csv-button.component';
import { usePagedRows } from '../table-filters/paged-rows';
import {
  asOfLabel,
  asOfParams,
  type Figure,
  figureNames,
  figureParams,
  isWidened,
  measureLabel,
  patientsReport,
  rowUnit,
  takesCategory,
  useCountParams,
  widened,
} from './dashboard-figure';
import { PatientCell } from '../patient-cell/patient-cell.component';
import styles from './dashboard.scss';

type Scope = Record<string, string>;

/**
 * The patients, consultations or recommendations behind one of the Dashboard's figures, from the patients report that
 * shares its count report's SQL, so the rows equal the figure. Each chip removes one filter and widens the list.
 */
export function DashboardFigure({
  figure,
  scope,
  asOf,
  clinicNames,
  category,
  categoryName,
  categoryPending,
  categoryFailed,
  onCategory,
  onFigure,
  onScope,
  onAsOf,
  onServerToday,
  onBack,
}: {
  figure: Figure;
  scope: Scope;
  /** A picked day (YYYY-MM-DD), or '' for the server's today. */
  asOf: string;
  clinicNames: { cardiac?: string; primaryCare?: string };
  category?: string;
  categoryName?: string;
  categoryPending?: boolean;
  categoryFailed?: boolean;
  onCategory: (category: string) => void;
  onFigure: (figure: Figure) => void;
  onScope: (scope: Scope) => void;
  onAsOf: (asOf: string) => void;
  onServerToday: (serverToday: string) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const { dashboard, careCascade } = useConfig<Config>();
  const filtered = Boolean(category) && takesCategory(figure);
  const params = useMemo(
    () => ({ ...asOfParams(asOf), ...scope, ...figureParams(figure), ...(filtered && { category }) }),
    [asOf, scope, figure, filtered, category],
  );
  const { counted, countParams, pending: limitPending } = useCountParams(params);
  const failed = Boolean(categoryFailed) && takesCategory(figure);
  // Until the answers load, a category the URL asks for cannot be told from one no answer names.
  const pending = limitPending || failed || (Boolean(categoryPending) && takesCategory(figure));
  const report = useReportDataset(counted && !pending ? patientsReport(dashboard, figure.figure) : null, countParams);
  useEffect(() => {
    if (report.today) {
      onServerToday(report.today);
    }
  }, [report.today, onServerToday]);
  const { rows } = report;
  const { results, paginationProps } = usePagedRows(rows, params);
  const names = figureNames(t, figure, careCascade.steps);
  const unit = rowUnit(figure);
  const count = rows.length;
  const units = {
    patient: t('patientsCount', '{{count}} patients', { count }),
    consultation: t('consultationsCount', '{{count}} consultations', { count }),
    recommendation: t('recommendationsCount', '{{count}} recommendations', { count }),
  };
  const dated = rows.some((row) => row.figure_date);
  const headers = [
    t('actId', 'ACT ID'),
    t('patient', 'Patient'),
    getCoreTranslation('age'),
    getCoreTranslation('sex'),
    t('cardiacClinic', 'Cardiac clinic'),
    t('primaryCareClinic', 'Primary care clinic'),
    // An optimisation figure's value is its measure's Done or Not done, whichever section draws it.
    figure.figure === 'optimisation' ? measureLabel(t, figure.measure) : names.section,
    ...(dated ? [t('date', 'Date')] : []),
  ];
  // The CSV keeps DD/MM/YYYY for the files and tools that read it; the screen uses the framework's date.
  const cells = (row: Record<string, unknown>, day = (date: Date) => dayjs(date).format('DD/MM/YYYY')) => [
    String(row.rhd_id ?? ''),
    String(row.full_name ?? ''),
    row.age_years === null || row.age_years === undefined ? '' : String(row.age_years),
    String(row.sex ?? ''),
    String(row.cardiac_clinic ?? ''),
    String(row.primary_care_clinic ?? ''),
    String(row.figure_value ?? ''),
    ...(dated ? [row.figure_date ? day(dayjs(String(row.figure_date)).toDate()) : ''] : []),
  ];

  const chip = (key: string, text: string, remove: () => void) => (
    <Button
      key={key}
      kind="tertiary"
      size="sm"
      renderIcon={(props) => <CloseIcon size={16} {...props} />}
      iconDescription={t('remove', 'Remove')}
      onClick={remove}
    >
      {text}
    </Button>
  );

  return (
    <div className={styles.figure}>
      <div className={styles.figureBanner}>
        <p>
          {t('openedFromTheDashboard', 'Opened from the Dashboard: {{figure}}, {{amount}}.', {
            figure: [names.section, names.label].filter(Boolean).join(', '),
            amount: units[unit],
            interpolation: { escapeValue: false },
          })}
        </p>
        <Button kind="ghost" size="sm" renderIcon={(props) => <ArrowLeftIcon size={16} {...props} />} onClick={onBack}>
          {t('backToTheDashboard', 'Back to the Dashboard')}
        </Button>
      </div>
      <div className={styles.figureToolbar}>
        <div className={styles.chips}>
          {!isWidened(figure) &&
            chip('figure', [names.section, names.label].filter(Boolean).join(': '), () => onFigure(widened(figure)))}
          {filtered && chip('disease', `${t('disease', 'Disease')}: ${categoryName}`, () => onCategory(''))}
          {scope.cardiacClinic &&
            chip('cardiac', `${t('cardiacClinic', 'Cardiac clinic')}: ${clinicNames.cardiac ?? ''}`, () => {
              const { cardiacClinic: _, ...rest } = scope;
              onScope(rest);
            })}
          {scope.primaryCareClinic &&
            chip(
              'primaryCare',
              `${t('primaryCareClinic', 'Primary care clinic')}: ${clinicNames.primaryCare ?? ''}`,
              () => {
                const { primaryCareClinic: _, ...rest } = scope;
                onScope(rest);
              },
            )}
          {asOf &&
            chip(
              'asOf',
              t('asOfDate', 'As of {{date}}', {
                date: asOfLabel(asOf),
                interpolation: { escapeValue: false },
              }),
              () => onAsOf(''),
            )}
        </div>
        {!report.error && !report.isLoading && !pending && (
          <div className={styles.figureActions}>
            <DownloadCsvButton
              name={`dashboard-${figure.figure}`}
              list={`dashboard:${figure.figure}`}
              identifiers
              filters={countParams}
              headers={headers}
              rows={() => rows.map((row) => cells(row))}
              disabled={!rows.length}
            />
          </div>
        )}
      </div>
      {report.error || failed ? (
        <InlineNotification
          kind="error"
          statusIconDescription={t('errorIcon', 'error icon')}
          lowContrast
          hideCloseButton
          title={t('couldNotLoadFigure', 'Could not load the patients behind this figure')}
        />
      ) : report.isLoading || pending ? (
        <SkeletonText paragraph lineCount={6} />
      ) : (
        <>
          <div className={styles.tableContainer}>
            <Table size="sm" aria-label={names.section}>
              <TableHead>
                <TableRow>
                  {headers.slice(1).map((header) => (
                    <TableHeader key={header}>{header}</TableHeader>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {results.map((row, index) => (
                  <TableRow key={`${row.patient_uuid}-${index}`} data-testid="dashboard-figure-row">
                    {/* Skip the ACT ID column here; PatientCell shows it beneath the name and the CSV still holds it. */}
                    {cells(row, (date) => formatDate(date, { time: false, noToday: true }))
                      .slice(1)
                      .map((cell, column) => (
                        <TableCell key={headers[column + 1]}>
                          {column === 0 ? <PatientCell row={row} /> : cell}
                        </TableCell>
                      ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {rows.length > 0 && <Pagination {...paginationProps} />}
        </>
      )}
    </div>
  );
}
