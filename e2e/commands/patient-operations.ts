import { type APIRequestContext, expect } from '@playwright/test';
import dayjs from 'dayjs';
import { e2eCardiacClinic, e2ePrimaryCareClinic } from './clinic-operations';
import { actIdIdentifierType, actIdSource, concepts, consentRelationshipSelf, personAttributeTypes } from './metadata';
import { type Patient } from './types';
import { describeResponse } from './rest-error';

const randomLetters = (length: number) =>
  Array.from({ length }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('');

/** Registers a consenting patient at the suite's clinics, as the ACT registration form does; ACT Core enrols them. */
export async function generateActPatient(
  api: APIRequestContext,
  { gender = 'M', birthdate = '2010-05-01' }: { gender?: 'M' | 'F'; birthdate?: string } = {},
): Promise<Patient> {
  const identifierRes = await api.post(`idgen/identifiersource/${actIdSource}/identifier`, { data: {} });
  expect(identifierRes.ok(), `generating an ACT ID: ${await describeResponse(identifierRes)}`).toBeTruthy();
  const { identifier } = await identifierRes.json();
  const givenName = 'Etoe';
  const familyName = `Test${randomLetters(8)}`;

  const patientRes = await api.post('patient?v=custom:(uuid)', {
    data: {
      identifiers: [
        { identifier, identifierType: actIdIdentifierType, location: e2ePrimaryCareClinic.uuid, preferred: true },
      ],
      person: {
        names: [{ givenName, familyName, preferred: true }],
        gender,
        birthdate,
        addresses: [
          { country: 'Uganda', stateProvince: 'Northern Region', countyDistrict: 'Gulu', cityVillage: 'Laroo' },
        ],
        attributes: [
          { attributeType: personAttributeTypes.primaryCareClinic, value: e2ePrimaryCareClinic.uuid },
          { attributeType: personAttributeTypes.cardiacClinic, value: e2eCardiacClinic.uuid },
          { attributeType: personAttributeTypes.consent, value: concepts.yes },
          { attributeType: personAttributeTypes.consentDate, value: dayjs().subtract(30, 'day').format('YYYY-MM-DD') },
          { attributeType: personAttributeTypes.consentRelationship, value: consentRelationshipSelf },
        ],
      },
    },
  });
  expect(patientRes.ok(), `registering a patient: ${await describeResponse(patientRes)}`).toBeTruthy();
  const { uuid } = await patientRes.json();
  return { uuid, identifier, givenName, familyName, fullName: `${givenName} ${familyName}` };
}

export async function deletePatient(api: APIRequestContext, uuid: string) {
  const res = await api.delete(`patient/${uuid}?reason=${encodeURIComponent('E2E test data')}`);
  expect(res.ok(), `voiding patient ${uuid}: ${await describeResponse(res)}`).toBeTruthy();
}
