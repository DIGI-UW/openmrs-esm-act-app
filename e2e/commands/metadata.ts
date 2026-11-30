export const actIdIdentifierType = '240f85fa-46e1-540e-9234-2796c623f7ea';
export const actIdSource = 'f1c4a7be-160e-5d9b-ae5a-345cb15186dc';
export const facilityVisitType = 'bf86d5a7-9511-5c11-acb1-8f8718775cd5';
export const clinicianEncounterRole = '240b26f9-dd88-4172-823d-4a8bfeb7841f';

export const personAttributeTypes = {
  primaryCareClinic: '695f2990-236f-5d7c-b8aa-ddbdb22400f4',
  cardiacClinic: 'fe261119-2911-5b36-be40-8f9827826987',
  consent: 'e15bf9b7-249e-5d75-907d-937b8d9b0c46',
  consentDate: 'b29617e3-c49e-5893-8dc7-e06b125a0264',
  consentRelationship: '23f7173b-bec5-5fac-81db-cbbb1046e05e',
  researchOptIn: 'a78f6ae3-faec-5db8-9493-53877985ca7f',
};

export const consentRelationshipSelf = 'edebe52c-de16-5ba7-ad1c-9f0d6a2bb323';

export const forms = {
  patientInformation: 'a6646c51-130d-3b59-a442-959bea93487d',
  consultation: '4b063fc7-996f-3001-8500-8940e201be8f',
  bpgDelivery: '0119d2e6-e2e1-391c-9b88-d59a10b0780d',
};

export const concepts = {
  yes: '1065AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  diagnosisGroup: '594b4495-36dc-52a6-9810-15a9e2e2dcb9',
  diagnosisCategory: '1a5aa050-661d-5e89-95d7-c1eba476df22',
  categoryRhd: '4e529463-2036-5327-ad69-7cbd39df86a1',
  rhdDetails: 'cfe17bb5-4a76-5f3a-9e1c-7b1e9b84a8e3',
  rhdStageB: '5e019f88-6b33-5749-8804-d9686ae680d5',
  diagnosisActive: 'b1b5d279-8013-5ae4-83a7-0f2bd9bc8457',
  diagnosisStarted: '62321320-695e-5319-a306-40dfd6ad94b7',
  consultationDate: 'c3edefd2-5777-5084-b01e-fd4ca0e40162',
  nyhaClass: '2f51b894-383c-53bb-9997-583e9761d132',
  nyhaClassI: '9b905331-5cd5-5624-9f02-a88efaf771d6',
  nextVisitAmount: 'ba4b8a87-2ce8-559e-9a30-45504a9b6c1f',
  nextVisitPeriod: '1732AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  months: '1074AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  secondaryProphylaxis: '668e0221-8b41-5669-9ad8-78e193d42494',
  bpgEvery28Days: '50be4b26-6c5b-5aaa-9254-3bfd313b4522',
  prophylaxisStarted: '5bcc7d12-b279-5955-815c-090a1f392071',
  injectionDate: '183fb30e-b861-5b7c-806f-7118a40f2b51',
  bpgDose: '6a52b6aa-2427-4fa2-93cb-18956f50c16a',
  bpgDose12: '0cd38c13-17ac-48da-a946-1b21789e5027',
  tolerance: '9684b2da-a340-5a70-b8c5-114ba0b1ebcc',
  tolerated: '384326ed-1860-5756-b6d2-9c05b7952b32',
};

export const actRoles = {
  cc: { name: 'Organizational: ACT Community Clinician', uuid: 'b9ab4b76-e7b9-46a7-b4ec-5b7fdd8fa540' },
  dc: { name: 'Organizational: ACT Data Clerk', uuid: '61e9bb28-11df-4df1-965d-11ef928d5239' },
  cl: { name: 'Organizational: ACT Clinician', uuid: '60625a0c-3cea-4fe5-b6ca-615c743ad9d4' },
  sa: { name: 'Organizational: ACT Site Administrator', uuid: 'a1295a20-7273-4339-b5df-2f8a3a841c77' },
  ia: { name: 'Organizational: ACT Instance Administrator', uuid: '07a7affa-b7de-46d9-9faa-aac4ef2eccba' },
  ga: { name: 'Organizational: ACT Global Administrator', uuid: 'c95f35f4-0422-46a3-a593-a6615fab90bc' },
};

export type ActRole = keyof typeof actRoles;

export const locationTags = {
  cardiacClinic: 'RHD Tertiary',
  primaryCareClinic: 'RHD Community',
  login: 'Login Location',
  visit: 'Visit Location',
};
