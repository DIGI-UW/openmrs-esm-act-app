import { type APIRequestContext, expect } from '@playwright/test';
import dayjs, { type Dayjs } from 'dayjs';
import { e2ePrimaryCareClinic } from './clinic-operations';
import { clinicianEncounterRole, concepts, facilityVisitType, forms } from './metadata';
import { type Obs } from './types';
import { describeResponse } from './rest-error';

interface FormQuestion {
  id: string;
  type?: string;
  questionOptions?: { concept?: string };
  questions?: Array<FormQuestion>;
}

type FieldIds = Map<string, string>;

const fieldKey = (scope: string, concept: string, group: boolean) => `${scope}|${concept}|${group}`;

// The form engine shows a saved obs only under the form field path of its question.
async function formFieldIds(api: APIRequestContext, form: string): Promise<{ encounterType: string; ids: FieldIds }> {
  const res = await api.get(`form/${form}?v=custom:(encounterType:(uuid),resources:(name,valueReference))`);
  expect(res.ok(), `reading form ${form}`).toBeTruthy();
  const { encounterType, resources } = await res.json();
  const schemaRef = resources.find((r: { name: string }) => r.name === 'JSON schema')?.valueReference;
  const schema = (await (await api.get(`clobdata/${schemaRef}`)).json()) as {
    pages: Array<{ sections: Array<{ questions: Array<FormQuestion> }> }>;
  };
  const ids: FieldIds = new Map();
  const walk = (questions: Array<FormQuestion>, scope: string) => {
    for (const q of questions) {
      const concept = q.questionOptions?.concept;
      const key = concept && fieldKey(scope, concept, q.type === 'obsGroup');
      if ((q.type === 'obs' || q.type === 'obsGroup') && key && !ids.has(key)) {
        ids.set(key, q.id);
      }
      if (q.questions) {
        walk(q.questions, q.type === 'obsGroup' ? q.id : scope);
      }
    }
  };
  schema.pages.forEach((page) => page.sections.forEach((section) => walk(section.questions ?? [], '')));
  return { encounterType: encounterType.uuid, ids };
}

function withPaths(ids: FieldIds, obs: Array<Obs>, scope = ''): Array<Obs> {
  return obs.map((o) => {
    const id = ids.get(fieldKey(scope, o.concept, Boolean(o.groupMembers)));
    const path = id ? { formFieldNamespace: 'rfe-forms', formFieldPath: `rfe-forms-${id}` } : {};
    return {
      ...o,
      ...path,
      ...(o.groupMembers ? { groupMembers: withPaths(ids, o.groupMembers, id ?? scope) } : {}),
    };
  });
}

async function currentProvider(api: APIRequestContext): Promise<string> {
  const session = await (await api.get('session?v=custom:(currentProvider:(uuid))')).json();
  return session.currentProvider.uuid;
}

const at = (day: Dayjs, hour = 9) =>
  day.hour(hour).minute(0).second(0).millisecond(0).format('YYYY-MM-DDTHH:mm:ss.SSSZZ');

export async function recordFormEncounter(
  api: APIRequestContext,
  patientUuid: string,
  form: string,
  day: Dayjs,
  obs: Array<Obs>,
  location = e2ePrimaryCareClinic.uuid,
): Promise<string> {
  const { encounterType, ids } = await formFieldIds(api, form);
  const visit = await api.post('visit?v=custom:(uuid)', {
    data: {
      patient: patientUuid,
      visitType: facilityVisitType,
      location,
      startDatetime: at(day, 8),
      stopDatetime: at(day, 17),
    },
  });
  expect(visit.ok(), `starting a visit: ${await describeResponse(visit)}`).toBeTruthy();
  const res = await api.post('encounter?v=custom:(uuid)', {
    data: {
      patient: patientUuid,
      encounterType,
      form,
      location,
      encounterDatetime: at(day),
      visit: (await visit.json()).uuid,
      encounterProviders: [{ provider: await currentProvider(api), encounterRole: clinicianEncounterRole }],
      obs: withPaths(ids, obs),
    },
  });
  expect(res.ok(), `saving the encounter: ${await describeResponse(res)}`).toBeTruthy();
  return (await res.json()).uuid;
}

const value = (concept: string, v: string | number) => ({ concept, value: v });
const date = (concept: string, day: Dayjs) => ({ concept, value: at(day) });

/** Patient Information with an active RHD stage B diagnosis, which makes the patient need prophylaxis. */
export function recordRhdDiagnosis(api: APIRequestContext, patientUuid: string, day = dayjs().subtract(10, 'day')) {
  return recordFormEncounter(api, patientUuid, forms.patientInformation, day, [
    {
      concept: concepts.diagnosisGroup,
      groupMembers: [
        value(concepts.diagnosisCategory, concepts.categoryRhd),
        value(concepts.diagnosisActive, concepts.yes),
        date(concepts.diagnosisStarted, day),
        value(concepts.rhdDetails, concepts.rhdStageB),
      ],
    },
  ]);
}

/** A consultation prescribing BPG every 28 days, and the next review in six months. */
export function recordBpgPrescription(api: APIRequestContext, patientUuid: string, day = dayjs().subtract(9, 'day')) {
  return recordFormEncounter(api, patientUuid, forms.consultation, day, [
    date(concepts.consultationDate, day),
    value(concepts.nyhaClass, concepts.nyhaClassI),
    value(concepts.nextVisitAmount, 6),
    value(concepts.nextVisitPeriod, concepts.months),
    {
      concept: concepts.secondaryProphylaxis,
      groupMembers: [
        value(concepts.secondaryProphylaxis, concepts.bpgEvery28Days),
        date(concepts.prophylaxisStarted, day),
      ],
    },
  ]);
}

export function recordBpgDose(api: APIRequestContext, patientUuid: string, day = dayjs().subtract(8, 'day')) {
  return recordFormEncounter(api, patientUuid, forms.bpgDelivery, day, [
    date(concepts.injectionDate, day),
    value(concepts.bpgDose, concepts.bpgDose12),
    value(concepts.tolerance, concepts.tolerated),
  ]);
}
