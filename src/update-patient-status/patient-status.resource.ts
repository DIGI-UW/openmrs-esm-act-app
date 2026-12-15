import useSWR from 'swr';
import { fhirBaseUrl, openmrsFetch, openmrsFetchAll, restBaseUrl } from '@openmrs/esm-framework';

export interface Enrolment {
  uuid: string;
  dateEnrolled: string;
  dateCompleted: string | null;
  voided?: boolean;
  program: { uuid: string };
  states: Array<{
    uuid?: string;
    startDate: string;
    endDate: string | null;
    voided?: boolean;
    state: { uuid: string; concept: { uuid: string; display: string } };
  }>;
}

interface Program {
  allWorkflows: Array<{
    retired?: boolean;
    states: Array<{
      uuid: string;
      terminal: boolean;
      retired?: boolean;
      concept: { uuid: string; display: string };
    }>;
  }>;
}

interface Person {
  dead: boolean;
  deathDate: string | null;
  birthdate: string | null;
  gender: string | null;
}

export interface StatusOption {
  uuid: string;
  name: string;
  concept: string;
  death: boolean;
  /** Active again: a new enrolment for a patient who returned, rather than a state of the ended one. */
  reenrol?: boolean;
}

/** An answer recorded with the status, under the question's concept: a coded answer's uuid, or text. */
export interface StatusAnswer {
  concept: string;
  value: string;
}

const enrolmentRepresentation =
  'custom:(uuid,dateEnrolled,dateCompleted,voided,program:(uuid),states:(uuid,startDate,endDate,voided,state:(uuid,concept:(uuid,display))))';
const programRepresentation = 'custom:(allWorkflows:(retired,states:(uuid,terminal,retired,concept:(uuid,display))))';

/** The patient's latest enrolment in the registry programme that is not voided. */
export function registryEnrolmentOf(enrolments: Array<Enrolment>, programUuid: string) {
  return (
    enrolments
      .filter((one) => !one.voided && one.program.uuid === programUuid)
      .sort((a, b) => b.dateEnrolled.localeCompare(a.dateEnrolled))[0] ?? null
  );
}

/**
 * The status a completed enrolment ended in: its latest state by start, the later in the array on a tie as core
 * truncates starts to midnight. Null for an active enrolment; a null name and uuid when no state was recorded.
 */
export function statusOf(enrolment: Enrolment) {
  if (!enrolment.dateCompleted) {
    return null;
  }
  const latest = enrolment.states
    .map((one, index) => ({ ...one, index }))
    .filter((one) => !one.voided)
    .sort((a, b) => b.startDate.localeCompare(a.startDate) || b.index - a.index)[0];
  return {
    uuid: latest?.state.uuid ?? null,
    patientState: latest?.uuid ?? null,
    name: latest?.state.concept.display ?? null,
    since: latest?.startDate ?? enrolment.dateCompleted,
  };
}

/** The workflow's terminal states that are not retired, in the order the workflow has them. */
export function terminalStatesOf(program: Program, deathConcept: string): Array<StatusOption> {
  return program.allWorkflows
    .filter((workflow) => !workflow.retired)
    .flatMap((workflow) => workflow.states)
    .filter((one) => one.terminal && !one.retired)
    .map((one) => ({
      uuid: one.uuid,
      name: one.concept.display,
      concept: one.concept.uuid,
      death: one.concept.uuid === deathConcept,
    }));
}

/**
 * The statuses this user may record: ending an enrolment needs Edit Patient Programs, and a death Edit People too, so
 * only those who record patient status record a death. A dead patient's enrolment can only end as Deceased. A living
 * patient whose enrolment ended may have it corrected to another status, or be enrolled again as Active.
 */
export function statusOptionsOf({
  states,
  enrolmentActive,
  enrolmentEnded = false,
  personDead,
  mayEditPrograms,
  mayEditPeople,
}: {
  states: Array<StatusOption>;
  enrolmentActive: boolean;
  enrolmentEnded?: boolean;
  personDead: boolean;
  mayEditPrograms: boolean;
  mayEditPeople: boolean;
}) {
  const mayMarkDead = mayEditPeople && mayEditPrograms;
  return states.filter((one) => {
    if (!enrolmentActive && enrolmentEnded && !personDead) {
      return one.death ? mayMarkDead : mayEditPrograms;
    }
    if (!enrolmentActive) {
      return one.death && !personDead && mayMarkDead;
    }
    if (one.reenrol) {
      return false;
    }
    if (personDead) {
      return one.death && mayEditPrograms;
    }
    return one.death ? mayMarkDead : mayEditPrograms;
  });
}

/** The server's present moment: a FHIR search bundle's stamp, which the server writes in its own zone. */
const fetchServerNow = (url: string) =>
  openmrsFetch<{ meta: { lastUpdated: string } }>(url).then((response) => response.data.meta.lastUpdated);

/**
 * The patient's registry enrolment, the states its workflow offers, whether the person is dead, and the server's
 * present moment with a way to read it again, which fails when the server cannot be read. The server's moment is in its
 * own zone, the clinic's, which the dates it stores are in, so its first ten characters are the clinic's today whatever
 * the browser's zone or clock.
 */
export function usePatientStatus(patientUuid: string | null, programUuid: string) {
  const enrolments = useSWR<Array<Enrolment>, Error>(
    patientUuid ? `${restBaseUrl}/programenrollment?patient=${patientUuid}&v=${enrolmentRepresentation}` : null,
    (url: string) => openmrsFetch<{ results: Array<Enrolment> }>(url).then((response) => response.data.results),
  );
  const program = useSWR<Program, Error>(
    `${restBaseUrl}/program/${programUuid}?v=${programRepresentation}`,
    (url: string) => openmrsFetch<Program>(url).then((response) => response.data),
  );
  const person = useSWR<Person, Error>(
    patientUuid ? `${restBaseUrl}/person/${patientUuid}?v=custom:(dead,deathDate,birthdate,gender)` : null,
    (url: string) => openmrsFetch<Person>(url).then((response) => response.data),
  );
  const nowUrl = patientUuid ? `${fhirBaseUrl}/Patient?_id=${patientUuid}&_summary=count` : null;
  const now = useSWR<string, Error>(nowUrl, fetchServerNow);
  return {
    enrolment: enrolments.data ? registryEnrolmentOf(enrolments.data, programUuid) : null,
    program: program.data,
    person: person.data,
    now: now.data,
    readNow: () => now.mutate(fetchServerNow(nowUrl!), { revalidate: false }),
    isLoading: enrolments.isLoading || program.isLoading || person.isLoading || now.isLoading,
    error: enrolments.error ?? program.error ?? person.error ?? now.error,
  };
}

/**
 * A date as the server takes it, given the server's present moment: the server's today as that moment, which keeps the
 * time of day the change was made at and is never the future to the server, and any other day bare, which the server
 * reads as its own midnight.
 */
const serverDate = (date: string, now: string) => (date === now.slice(0, 10) ? new Date(now).toISOString() : date);

/**
 * A date sent no earlier than the instant on its day: the server reads a bare day as its midnight, which is before an
 * enrolment or an end made later that day. Days compare as the server writes them, as an instant's offset may differ
 * from the browser's.
 */
const notBefore = (date: string, instant: string, now: string) => {
  const sent = serverDate(date, now);
  if (date !== instant.slice(0, 10)) {
    return sent;
  }
  return sent === date || new Date(sent).getTime() < new Date(instant).getTime() ? instant : sent;
};

/** Marks the person dead on the date with a coded cause, which core requires of a dead person. */
export async function markDead(personUuid: string, deathDate: string, causeConcept: string, now: string) {
  await openmrsFetch(`${restBaseUrl}/person/${personUuid}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { dead: true, deathDate: serverDate(deathDate, now), causeOfDeath: causeConcept },
  });
}

interface AnswerEncounter {
  uuid: string;
  encounterDatetime: string;
  obs: Array<{ uuid: string; voided?: boolean; concept: { uuid: string } }>;
}

/** The patient's latest encounter of the type, which keeps the status answers, or null when there is none. */
export async function latestEncounterOf(patientUuid: string, encounterType: string) {
  const { data } = await openmrsFetchAll<AnswerEncounter>(
    `${restBaseUrl}/encounter?patient=${patientUuid}&encounterType=${encounterType}&v=custom:(uuid,encounterDatetime,obs:(uuid,voided,concept:(uuid)))`,
  );
  return [...data.results].sort((a, b) => b.encounterDatetime.localeCompare(a.encounterDatetime))[0] ?? null;
}

/**
 * Saves the answers recorded with a status, each dated with the status change, on the patient's latest encounter of
 * the type, as ACT 2.0 kept them on Patient Information; a patient with no encounter of the type gets one under the
 * form, so the chart opens it as that form. An earlier answer to the same question on that encounter is voided, so
 * the record holds one answer per question, as the form kept it.
 */
export async function saveStatusAnswers({
  patient,
  encounterType,
  form,
  location,
  date,
  now,
  answers,
}: {
  patient: string;
  encounterType: string;
  form: string;
  location: string | null;
  date: string;
  now: string;
  answers: Array<StatusAnswer>;
}) {
  const obsDatetime = serverDate(date, now);
  const obs = answers.map((one) => ({ concept: one.concept, person: patient, value: one.value, obsDatetime }));
  const headers = { 'Content-Type': 'application/json' };
  const latest = await latestEncounterOf(patient, encounterType);
  if (latest) {
    const asked = new Set(answers.map((one) => one.concept));
    const replaced = (latest.obs ?? [])
      .filter((one) => !one.voided && asked.has(one.concept.uuid))
      .map((one) => ({ uuid: one.uuid, voided: true }));
    await openmrsFetch(`${restBaseUrl}/encounter/${latest.uuid}`, {
      method: 'POST',
      headers,
      body: { obs: [...replaced, ...obs] },
    });
    return;
  }
  await openmrsFetch(`${restBaseUrl}/encounter`, {
    method: 'POST',
    headers,
    body: { patient, encounterType, form, encounterDatetime: obsDatetime, obs, ...(location ? { location } : {}) },
  });
}

/** Ends the enrolment on the date in the given terminal state, which the registry, worklists and Dashboard read. */
export async function endEnrolment(
  enrolmentUuid: string,
  stateUuid: string,
  date: string,
  dateEnrolled: string,
  now: string,
) {
  const end = notBefore(date, dateEnrolled, now);
  await openmrsFetch(`${restBaseUrl}/programenrollment/${enrolmentUuid}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: { dateCompleted: end, states: [{ state: stateUuid, startDate: end }] },
  });
}

/**
 * Corrects an ended enrolment to another terminal state on the date: the state it ended in is voided, the end moved,
 * and the new state recorded, in that order, as core refuses a state that starts after the end it still has.
 */
export async function correctEnrolment({
  enrolmentUuid,
  endedStateUuid,
  stateUuid,
  date,
  dateEnrolled,
  now,
}: {
  enrolmentUuid: string;
  endedStateUuid: string | null;
  stateUuid: string;
  date: string;
  dateEnrolled: string;
  now: string;
}) {
  const headers = { 'Content-Type': 'application/json' };
  const end = notBefore(date, dateEnrolled, now);
  if (endedStateUuid) {
    await openmrsFetch(`${restBaseUrl}/programenrollment/${enrolmentUuid}/state/${endedStateUuid}`, {
      method: 'DELETE',
    });
  }
  await openmrsFetch(`${restBaseUrl}/programenrollment/${enrolmentUuid}`, {
    method: 'POST',
    headers,
    body: { dateCompleted: end },
  });
  await openmrsFetch(`${restBaseUrl}/programenrollment/${enrolmentUuid}`, {
    method: 'POST',
    headers,
    body: { states: [{ state: stateUuid, startDate: end }] },
  });
}

/**
 * Enrols a returning patient again from the date, at the login location, as ACT Core enrols on registration: not before
 * the ended enrolment's end, which ACT Core refuses as an overlap.
 */
export async function reenrol(
  patientUuid: string,
  programUuid: string,
  date: string,
  location: string | null,
  dateCompleted: string,
  now: string,
) {
  await openmrsFetch(`${restBaseUrl}/programenrollment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: {
      patient: patientUuid,
      program: programUuid,
      dateEnrolled: notBefore(date, dateCompleted, now),
      ...(location ? { location } : {}),
    },
  });
}
