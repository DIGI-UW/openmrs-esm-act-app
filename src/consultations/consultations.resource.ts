import dayjs from 'dayjs';
import { openmrsFetchAll, parseDate, restBaseUrl, useConfig, useOpenmrsFetchAll } from '@openmrs/esm-framework';
import { type Config } from '../config-schema';

/** An answer with its question, and the answers grouped under it. */
export interface GroupedObs {
  uuid?: string;
  concept: { uuid: string; display?: string };
  value: unknown;
  groupMembers?: Array<GroupedObs> | null;
  auditInfo?: { dateCreated: string };
}

export interface ChartEncounter {
  uuid: string;
  encounterDatetime: string;
  encounterProviders?: Array<{ provider?: { display?: string } | null }> | null;
  obs: Array<GroupedObs>;
}

// Keep the second group level: an allergy's Reaction is a group inside the allergy's group.
export const representation =
  'custom:(uuid,encounterDatetime,encounterProviders:(provider:(display)),obs:(uuid,concept:(uuid,display),value,auditInfo:(dateCreated),groupMembers:(uuid,concept:(uuid,display),value,auditInfo:(dateCreated),groupMembers:(uuid,concept:(uuid,display),value))))';

/** A coded answer's name, or a plain answer as text. */
export const answerText = (value: unknown) =>
  typeof value === 'object' && value !== null
    ? String((value as { display?: string }).display ?? '')
    : String(value ?? '');

export const answerUuid = (value: unknown) =>
  typeof value === 'object' && value !== null ? String((value as { uuid?: string }).uuid ?? '') : '';

/** The answers to a question, among the encounter's top-level answers or a group's members. */
export const answersIn = (obs: Array<GroupedObs> | null | undefined, concept: string) =>
  (obs ?? []).filter((one) => one.concept.uuid === concept);

// Under the patient's /encounter, which common-lib revalidates after a form is saved.
const encountersUrl = (patientUuid: string, encounterType: string) =>
  `${restBaseUrl}/encounter?patient=${patientUuid}&encounterType=${encounterType}&v=${representation}`;

/** Every encounter of one type for a patient, with each answer group's members, outside a component. */
export const fetchChartEncounters = (patientUuid: string, encounterType: string) =>
  openmrsFetchAll<ChartEncounter>(encountersUrl(patientUuid, encounterType)).then(({ data }) => data.results);

/**
 * The date an encounter's date question answers, such as a consultation's Date of Consultation Visit, else the moment
 * it was saved. An encounter without the question, such as a Medication Update, keeps its save time.
 */
export const clinicianDate = (encounter: ChartEncounter, dateConcept?: string) => {
  const dated = dateConcept ? answersIn(encounter.obs, dateConcept)[0]?.value : undefined;
  return typeof dated === 'string' ? dated : encounter.encounterDatetime;
};

/** The day of `clinicianDate`, as the server wrote it. */
export const clinicianDay = (encounter: ChartEncounter, dateConcept?: string) =>
  clinicianDate(encounter, dateConcept).slice(0, 10);

/**
 * Orders encounters newest first by the day their date question answers, else the day they were saved, then by when
 * they were saved, then by uuid. A form is dated the moment it is saved, so an older visit typed in after a newer one
 * would otherwise come first (AR-272).
 */
export const newestFirst =
  (dateConcept?: string) =>
  (a: ChartEncounter, b: ChartEncounter): number =>
    clinicianDay(b, dateConcept).localeCompare(clinicianDay(a, dateConcept)) ||
    parseDate(b.encounterDatetime).getTime() - parseDate(a.encounterDatetime).getTime() ||
    b.uuid.localeCompare(a.uuid);

/**
 * A patient's encounters of one type, newest first, with each answer group's members: by the date question given,
 * where the form has one, else by when they were saved.
 */
export function useChartEncounters(patientUuid: string | null, encounterType: string, dateConcept?: string) {
  const url = patientUuid ? encountersUrl(patientUuid, encounterType) : null;
  const { data, error, isLoading } = useOpenmrsFetchAll<ChartEncounter>(url);
  const encounters = [...(data ?? [])].sort(newestFirst(dateConcept));
  return { encounters, error, isLoading };
}

export interface Consultation {
  uuid: string;
  date: Date;
  seenBy: string;
  nyha: string;
  plan: string;
  nextReview: Date | null;
}

const periodUnits: Record<string, dayjs.ManipulateType> = {
  '1072AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA': 'day',
  '1073AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA': 'week',
  '1074AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA': 'month',
  '1734AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA': 'year',
};

/**
 * One consultation as the Consultation visits page lists it: its date, who saw the patient, the NYHA class, the
 * prophylaxis plan (each regimen, and whether it was stopped) and the next review its Next Consultation Time sets.
 */
export function toConsultation(encounter: ChartEncounter, concepts: Config['consultations']['concepts']): Consultation {
  const [dateAnswer] = answersIn(encounter.obs, concepts.date);
  const date = parseDate(String(dateAnswer?.value ?? encounter.encounterDatetime));
  const plan = answersIn(encounter.obs, concepts.prophylaxis)
    .map((group) => {
      const [regimen] = answersIn(group.groupMembers, concepts.prophylaxis);
      if (!regimen) {
        return null;
      }
      const stopped = answersIn(group.groupMembers, concepts.dateStopped).length > 0;
      return stopped ? `${answerText(regimen.value)} (stopped)` : answerText(regimen.value);
    })
    .filter(Boolean)
    .join('; ');
  const [amount] = answersIn(encounter.obs, concepts.nextAmount);
  const [period] = answersIn(encounter.obs, concepts.nextPeriod);
  const unit = period ? periodUnits[answerUuid(period.value)] : undefined;
  // From the Date of Consultation Visit shown beside it, as ACT Core and the reports count it (AR-271).
  const nextReview =
    amount && unit
      ? dayjs(date)
          .add(Math.round(Number(amount.value)), unit)
          .toDate()
      : null;
  return {
    uuid: encounter.uuid,
    date,
    seenBy: (encounter.encounterProviders ?? [])
      .map((one) => one.provider?.display?.replace(/^.* - /, '') ?? '')
      .filter(Boolean)
      .join(', '),
    nyha: answerText(answersIn(encounter.obs, concepts.nyha)[0]?.value ?? ''),
    plan,
    nextReview,
  };
}

/** The patient's consultations, newest first by Date of Consultation Visit. */
export function useConsultations(patientUuid: string | null) {
  const { consultations } = useConfig<Config>();
  const { encounters, error, isLoading } = useChartEncounters(
    patientUuid,
    consultations.encounterType,
    consultations.concepts.date,
  );
  return {
    consultations: encounters.map((encounter) => toConsultation(encounter, consultations.concepts)),
    encounters,
    error,
    isLoading,
  };
}
