import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Button,
  DataTableSkeleton,
  InlineNotification,
  Pagination,
  Search,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@carbon/react';
import {
  formatDate,
  getCoreTranslation,
  InPatientPictogram,
  isDesktop,
  useConfig,
  useLayoutType,
} from '@openmrs/esm-framework';
import { MayEnterForm } from '../access/may-enter-form';
import { useRecordDose } from '../due-for-prophylaxis/record-dose.component';
import { useOpenFormBesideList } from '../open-form-beside-list';
import { ActPageHeader } from '../act-page-header/act-page-header.component';
import { type Config } from '../config-schema';
import { useReportDataset } from '../reports/report-dataset.resource';
import { parseReportDate } from '../reports/report-date';
import { useSessionClinicKind } from '../session-clinic';
import { DownloadCsvButton } from '../table-filters/download-csv-button.component';
import { FilterSelect } from '../table-filters/filter-select.component';
import { distinctValues } from '../table-filters/distinct-values';
import { type ColumnSort, type SortValue, sortHeaderProps, sortItems } from '../table-filters/column-sort';
import { usePagedRows } from '../table-filters/paged-rows';
import { labelUrgencies, rankWaitingRows, type WaitingRow } from './urgency';
import {
  filterColumns,
  filterWaitingList,
  type WaitingListFilters,
  useWaitingListFilters,
} from './waiting-list-filters';
import { FilterEmptyState, TableEmptyState } from '../table-filters/empty-state.component';
import { PatientCell } from '../patient-cell/patient-cell.component';
import styles from './waiting-list.scss';

const waitingListFormEntryWorkspace = 'act-waiting-list-form-entry-workspace';

const reportText = (column: string) => (waiting: WaitingRow) => String(waiting.row[column] ?? '') || null;

// A column's sort value, urgency by its band, the most urgent first.
const sortValues: Record<string, (waiting: WaitingRow) => SortValue> = {
  patient: reportText('full_name'),
  sex: reportText('sex'),
  age: ({ row }) => (row.age_years == null || row.age_years === '' ? null : Number(row.age_years)),
  dateOfBirth: ({ row }) => String(row.date_of_birth ?? '').slice(0, 10) || null,
  type: reportText('procedure_type'),
  procedure: reportText('procedure_name'),
  urgency: (waiting) => waiting.band,
  daysPending: (waiting) => waiting.daysPending,
  district: reportText('district'),
  contraindications: reportText('contraindications'),
  suitableForRepair: reportText('suitable_for_repair'),
};

export function WaitingListTable() {
  const { t } = useTranslation();
  const { waitingList, urgencyBands, procedures } = useConfig<Config>();
  const desktop = isDesktop(useLayoutType());
  const { rows: reportRows, isLoading, error, mutate } = useReportDataset(waitingList.report);
  const openForm = useOpenFormBesideList(waitingListFormEntryWorkspace, mutate);
  // A recommendation is done once Procedures and Outcomes records its procedure, so that is what the row records (AR-191).
  const recordProcedure = useRecordDose(waitingListFormEntryWorkspace);
  // Named by band before anything reads them, so the column, its filter and the CSV agree.
  const rows = useMemo(() => labelUrgencies(reportRows, urgencyBands, 'label'), [reportRows, urgencyBands]);
  // A band's name is translated where shown; the filter, kept in the URL, matches the configured name.
  const urgencyText = (urgency: string) => (urgencyBands.some((band) => band.label === urgency) ? t(urgency) : urgency);
  // Options follow the bands, most urgent first, as the rows do; a band's name may be a key that sorts otherwise.
  const bandOf = (urgency: string) => urgencyBands.findIndex((band) => band.label === urgency) + 1 || 99;
  const [filters, setFilters, filtersPending] = useWaitingListFilters();
  const clinicKind = useSessionClinicKind();
  const ranked = useMemo(
    () => rankWaitingRows(filterWaitingList(rows, filters), urgencyBands),
    [rows, filters, urgencyBands],
  );
  const filterSelect = (key: keyof WaitingListFilters, label: string) => (
    <FilterSelect
      id={`waiting-list-${key}`}
      label={label}
      value={filters[key]}
      options={
        key === 'urgency'
          ? distinctValues(rows, filterColumns[key]).sort((a, b) => bandOf(a) - bandOf(b))
          : distinctValues(rows, filterColumns[key])
      }
      onChange={(value) => setFilters({ [key]: value })}
      optionLabel={key === 'urgency' ? urgencyText : undefined}
    />
  );
  const text = (column: string) => (waiting: WaitingRow) => String(waiting.row[column] ?? '');
  // The table shows the ACT ID in the Patient cell; the download and the search use this column.
  const columns: Array<{
    key: string;
    header: string;
    text: (waiting: WaitingRow) => string;
    render?: (waiting: WaitingRow) => React.ReactNode;
    daysPending?: boolean;
  }> = [
    {
      key: 'patient',
      header: t('patient', 'Patient'),
      text: text('full_name'),
      render: (waiting) => <PatientCell row={waiting.row} />,
    },
    { key: 'actId', header: t('actId', 'ACT ID'), text: text('rhd_id') },
    { key: 'sex', header: getCoreTranslation('sex'), text: text('sex') },
    { key: 'age', header: getCoreTranslation('age'), text: text('age_years') },
    {
      key: 'dateOfBirth',
      header: t('dateOfBirth', 'Date of birth'),
      text: (waiting) => {
        const born = parseReportDate(waiting.row.date_of_birth);
        return born ? formatDate(born, { time: false, noToday: true }) : '';
      },
    },
    { key: 'type', header: t('procedureType', 'Type'), text: text('procedure_type') },
    { key: 'procedure', header: t('procedure', 'Procedure'), text: text('procedure_name') },
    { key: 'urgency', header: t('urgency', 'Urgency'), text: (waiting) => urgencyText(text('urgency')(waiting)) },
    {
      key: 'daysPending',
      header: t('daysPending', 'Days pending'),
      text: (waiting) => String(waiting.daysPending ?? ''),
      daysPending: true,
    },
    { key: 'district', header: getCoreTranslation('district'), text: text('district') },
    {
      key: 'contraindications',
      header: t('contraindications', 'Contraindications'),
      text: text('contraindications'),
    },
    {
      key: 'suitableForRepair',
      header: t('suitableForRepair', 'Suitable for repair'),
      text: text('suitable_for_repair'),
    },
  ];
  const tableColumns = columns.filter((column) => column.key !== 'actId');
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const searched = needle
    ? ranked.filter((waiting) => columns.some((column) => column.text(waiting).toLowerCase().includes(needle)))
    : ranked;
  const [sort, setSort] = useState<ColumnSort | null>(null);
  const sorted = sortItems(searched, sort, (waiting, key) => sortValues[key](waiting));
  // The page resets when another filter, order or search is shown, not when the rows reload.
  const pageKey = useMemo(() => ({ filters, sort, query }), [filters, sort, query]);
  const { results, paginationProps } = usePagedRows(sorted, pageKey);

  // Where the session location's kind cannot be read, opening on every clinic would show patients not its own.
  if (error || clinicKind === 'error') {
    return (
      <InlineNotification
        kind="error"
        statusIconDescription={t('errorIcon', 'error icon')}
        lowContrast
        hideCloseButton
        title={t('couldNotLoadWaitingList', 'Could not load the procedural waiting list')}
      />
    );
  }
  // Until the session's clinic is known, the list would show every clinic's recommendations.
  if (isLoading || filtersPending) {
    return (
      <DataTableSkeleton
        role="progressbar"
        columnCount={tableColumns.length + 1}
        rowCount={paginationProps.pageSize}
        zebra
        showHeader={false}
        showToolbar={false}
      />
    );
  }
  if (!rows.length) {
    return (
      <TableEmptyState message={t('noWaitingRecommendations', 'There are no procedural recommendations to display')} />
    );
  }
  return (
    <>
      <div className={styles.filters}>
        {filterSelect('cardiac', t('cardiacClinic', 'Cardiac clinic'))}
        {filterSelect('primaryCare', t('primaryCareClinic', 'Primary care clinic'))}
        {filterSelect('type', t('procedureTypeFilter', 'Procedure type'))}
        {filterSelect('procedure', t('specificProcedure', 'Specific procedure'))}
        {filterSelect('urgency', t('urgency', 'Urgency'))}
      </div>
      <Search
        closeButtonLabelText={t('clearSearchInput', 'Clear search input')}
        size="md"
        className={styles.search}
        labelText={t('searchThisList', 'Search this list')}
        placeholder={t('searchThisList', 'Search this list')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className={styles.actions}>
        <DownloadCsvButton
          name="waiting-list"
          list={`worklist:${t('waitingList', 'Procedural waiting list')}`}
          identifiers
          filters={needle ? { ...filters, search: query.trim() } : filters}
          headers={columns.map((column) => column.header)}
          rows={() => sorted.map((waiting) => columns.map((column) => column.text(waiting)))}
          disabled={!sorted.length}
        />
      </div>
      {sorted.length ? (
        <div className={styles.tableContainer}>
          <Table size={desktop ? 'sm' : 'lg'} useZebraStyles>
            <TableHead>
              <TableRow>
                {tableColumns.map((column) => (
                  <TableHeader key={column.key} {...sortHeaderProps(sort, column.key, setSort)}>
                    {column.header}
                  </TableHeader>
                ))}
                <TableHeader aria-label={getCoreTranslation('actions')} />
              </TableRow>
            </TableHead>
            <TableBody>
              {results.map((waiting) => (
                <TableRow key={String(waiting.row.recommendation_uuid)} data-overdue={waiting.overdue}>
                  {tableColumns.map((column) => (
                    <TableCell key={column.header} data-days-pending={column.daysPending}>
                      {column.render?.(waiting) ?? column.text(waiting)}
                    </TableCell>
                  ))}
                  <TableCell>
                    <div className={styles.rowActions}>
                      <MayEnterForm formUuid={procedures.form}>
                        <Button
                          kind="ghost"
                          size="sm"
                          disabled={recordProcedure.opening}
                          onClick={() => recordProcedure.record(waiting.row, procedures.form)}
                        >
                          {t('recordProcedure', 'Record procedure')}
                        </Button>
                      </MayEnterForm>
                      <MayEnterForm formUuid={String(waiting.row.form_uuid)}>
                        <Button kind="ghost" size="sm" onClick={() => openForm(waiting.row)}>
                          {t('openConsultation', 'Open consultation')}
                        </Button>
                      </MayEnterForm>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <FilterEmptyState message={t('noWaitingListMatches', 'No recommendations to display')} />
      )}
      {sorted.length > 0 && <Pagination {...paginationProps} />}
    </>
  );
}

export default function WaitingList() {
  const { t } = useTranslation();
  return (
    <>
      <ActPageHeader title={t('waitingList', 'Procedural waiting list')} illustration={<InPatientPictogram />} />
      <div className={styles.waitingList}>
        <p className={styles.description}>
          {t(
            'waitingListDescription',
            'Open procedural recommendations from the latest consultation · red rows are past the deadline for their urgency',
          )}
        </p>
        <WaitingListTable />
      </div>
    </>
  );
}
