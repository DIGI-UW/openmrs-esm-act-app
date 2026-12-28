import React from 'react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { getDefaultsFromConfigSchema, openmrsFetch } from '@openmrs/esm-framework';
import { signInWith } from '../access/sign-in.test-helper';
import { type Config, configSchema } from '../config-schema';
import { type ChartEncounter } from './consultations.resource';
import { diagnosisConcepts } from './patient-details.resource';
import ConsultationsPage, { Diagnoses } from './repeated-lists.component';
import { toListedItems } from './repeated-lists.resource';

// Opening a form in a visit is open-form-in-visit's own test; here it records which form was opened.
const openForm = vi.fn();
vi.mock('../visits/open-form-in-visit', () => ({
  useOpenFormInVisit: vi.fn(() => ({ open: openForm, isOpening: false })),
}));

const config = getDefaultsFromConfigSchema(configSchema) as Config;
const c = config.consultations.concepts;
const coded = (uuid: string, display: string) => ({ uuid, display });
const obs = (concept: string, value: unknown, groupMembers?: Array<unknown>) => ({
  concept: { uuid: concept },
  value,
  groupMembers,
});

const warfarin = coded(config.consultations.vitaminKAntagonists[0], 'Warfarin');
const aspirin = coded('aspirin', 'Aspirin');
const furosemide = coded('furosemide', 'Furosemide');

/** A medication group as the form saves it: the group and the medicine share one concept. */
const medication = (medicine: object, extra: Array<[string, unknown]> = []) =>
  obs(c.medication, null, [obs(c.medication, medicine), ...extra.map(([concept, value]) => obs(concept, value))]);

const consultation = (uuid: string, date: string, obsList: Array<unknown> = []): ChartEncounter =>
  ({ uuid, encounterDatetime: `${date}T09:00:00.000+0300`, encounterProviders: [], obs: obsList }) as ChartEncounter;

describe('toListedItems', () => {
  it('lists each item once, newest first, dated by its Date Added or else the first consultation to record it', () => {
    const condition = (name: object, added?: string) =>
      obs(c.chronicCondition, null, [obs(c.chronicCondition, name), ...(added ? [obs(c.dateAdded, added)] : [])]);
    const items = toListedItems(
      [
        consultation('new', '2026-04-01', [condition(coded('asthma', 'Asthma')), condition(coded('hiv', 'HIV'))]),
        consultation('old', '2025-10-01', [condition(coded('hiv', 'HIV'))]),
      ],
      c,
      c.chronicCondition,
    );

    expect(items.map((one) => one.name)).toEqual(['Asthma', 'HIV']);
    expect(items[1].added).toBe('2025-10-01T09:00:00.000+0300');
    // Edit reopens the latest consultation that records the item, whatever order they come in
    expect(items[1].encounterUuid).toBe('new');
    expect(
      toListedItems(
        [
          consultation('old', '2025-10-01', [condition(coded('hiv', 'HIV'))]),
          consultation('new', '2026-04-01', [condition(coded('hiv', 'HIV'))]),
        ],
        c,
        c.chronicCondition,
      )[0].encounterUuid,
    ).toBe('new');
  });

  it('reopens the latest consultation by Date of Consultation Visit, not an older one typed in later (AR-272)', () => {
    const hiv = obs(c.chronicCondition, null, [obs(c.chronicCondition, coded('hiv', 'HIV'))]);
    const items = toListedItems(
      [
        consultation('new', '2026-04-01', [hiv, obs(c.date, '2026-04-01T00:00:00.000+0300')]),
        consultation('late', '2026-04-20', [hiv, obs(c.date, '2026-03-01T00:00:00.000+0300')]),
      ],
      c,
      c.chronicCondition,
    );

    expect(items[0].encounterUuid).toBe('new');
  });

  it('dates an item and its Edit by the Date of Consultation Visit, not the day the consultation was saved (AR-273)', () => {
    const hiv = obs(c.chronicCondition, null, [obs(c.chronicCondition, coded('hiv', 'HIV'))]);
    const [item] = toListedItems(
      [consultation('late', '2026-04-20', [hiv, obs(c.date, '2026-04-01T00:00:00.000+0300')])],
      c,
      c.chronicCondition,
    );

    expect(item.added).toBe('2026-04-01T00:00:00.000+0300');
    expect(item.encounterDate).toBe('2026-04-01T00:00:00.000+0300');
  });

  it('prefers a recorded Date Added to any consultation date, taking the earliest recorded', () => {
    const condition = (added?: string) =>
      obs(c.chronicCondition, null, [
        obs(c.chronicCondition, coded('hiv', 'HIV')),
        ...(added ? [obs(c.dateAdded, added)] : []),
      ]);
    const added = (...records: Array<[string, string?]>) =>
      toListedItems(
        records.map(([date, recorded], index) => consultation(`c${index}`, date, [condition(recorded)])),
        c,
        c.chronicCondition,
      )[0].added;

    expect(added(['2026-04-01'], ['2025-10-01', '2025-06-01'])).toBe('2025-06-01');
    expect(added(['2026-04-01', '2026-03-01'], ['2025-10-01'])).toBe('2026-03-01');
    expect(added(['2026-04-01', '2026-03-01'], ['2025-10-01', '2026-01-01'])).toBe('2026-01-01');
  });
});

function serve({
  consultations = [] as Array<ChartEncounter>,
  patientInformation = [] as Array<ChartEncounter>,
  mayEnter = true,
  mayEnterConsultation = mayEnter,
} = {}) {
  vi.mocked(openmrsFetch).mockImplementation((async (url: string) => {
    if (url.includes(`encounterType=${config.consultations.encounterType}`)) {
      return { data: { results: consultations, totalCount: consultations.length } };
    }
    if (url.includes(`encounterType=${diagnosisConcepts.encounterTypes.patientInformation}`)) {
      return { data: { results: patientInformation, totalCount: patientInformation.length } };
    }
    if (url.includes('/form/')) {
      const may = url.includes(config.consultations.form) ? mayEnterConsultation : mayEnter;
      return {
        data: { uuid: 'form', encounterType: { editPrivilege: may ? null : { display: 'Task: nobody' } } },
      };
    }
    return { data: { results: [], totalCount: 0 } };
  }) as never);
}

const renderIn = (element: React.ReactElement) =>
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{element}</SWRConfig>);

describe('the Consultation visits page tables', () => {
  beforeEach(async () => {
    openForm.mockClear();
    await signInWith(['Add Encounters', 'Get Encounters', 'Get Observations', 'Task: act.enterClinicalForms']);
  });

  it('shows every diagnosis with its status and dates', async () => {
    const diagnosis = (name: string, active: string) =>
      obs(diagnosisConcepts.group, null, [
        obs(diagnosisConcepts.category, coded(name, name)),
        obs(diagnosisConcepts.active, coded(active, active)),
        obs(diagnosisConcepts.started, '2025-02-03'),
      ]);
    serve({
      patientInformation: [
        {
          uuid: 'pi',
          encounterDatetime: '2026-03-01T09:00:00.000+0300',
          obs: [diagnosis('Rheumatic Heart Disease', 'Yes'), diagnosis('Congenital', 'No')],
        } as ChartEncounter,
      ],
    });

    renderIn(<Diagnoses patientUuid="winnie" />);

    const rows = await screen.findAllByTestId('repeated-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(/Rheumatic Heart Disease.*Yes.*Feb.*2025/);
    expect(rows[1]).toHaveTextContent(/Congenital.*No/);
  });

  it('shows only the diagnoses of the consultation or Patient Information that saved one last', async () => {
    const diagnosis = (name: string, saved: string) => ({
      ...obs(diagnosisConcepts.group, null, [obs(diagnosisConcepts.category, coded(name, name))]),
      auditInfo: { dateCreated: `${saved}T09:00:00.000+0000` },
    });
    const record = (uuid: string, date: string, name: string) =>
      ({ uuid, encounterDatetime: `${date}T09:00:00.000+0300`, obs: [diagnosis(name, date)] }) as ChartEncounter;
    serve({
      consultations: [record('latest', '2026-03-01', 'Rheumatic Heart Disease'), consultation('bare', '2026-04-01')],
      patientInformation: [record('older', '2025-03-01', 'Congenital')],
    });

    renderIn(<Diagnoses patientUuid="winnie" />);

    const rows = await screen.findAllByTestId('repeated-row');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('Rheumatic Heart Disease');
  });

  it('lists the record holding the diagnosis the registry reads, else the one that saved an inactive one last', async () => {
    const diagnosis = (name: string, saved: string, active?: string) => ({
      ...obs(diagnosisConcepts.group, null, [
        obs(diagnosisConcepts.category, coded(name, name)),
        ...(active ? [obs(diagnosisConcepts.active, coded(active, 'No'))] : []),
      ]),
      auditInfo: { dateCreated: `${saved}T09:00:00.000+0000` },
    });
    const information = (...groups: Array<unknown>) =>
      ({ uuid: 'pi', encounterDatetime: '2026-01-10T09:00:00.000+0300', obs: groups }) as ChartEncounter;
    const interim = {
      uuid: 'interim',
      encounterDatetime: '2026-02-01T09:00:00.000+0300',
      obs: [diagnosis('Congenital', '2026-02-01')],
    } as ChartEncounter;
    serve({
      consultations: [interim],
      patientInformation: [
        information(
          diagnosis('Rheumatic Heart Disease', '2026-01-10'),
          diagnosis('Cardiomyopathy', '2026-03-01', diagnosisConcepts.no),
        ),
      ],
    });
    const { unmount } = renderIn(<Diagnoses patientUuid="winnie" />);
    const rows = await screen.findAllByTestId('repeated-row');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('Congenital');
    unmount();

    serve({ patientInformation: [information(diagnosis('Cardiomyopathy', '2026-03-01', diagnosisConcepts.no))] });
    renderIn(<Diagnoses patientUuid="winnie" />);
    expect(await screen.findByTestId('repeated-row')).toHaveTextContent(/Cardiomyopathy.*No/);
  });

  it('shows chronic conditions and RHD complications each once, and leaves allergies to the Allergies page', async () => {
    const item = (list: string, name: string) => obs(list, null, [obs(list, coded(name, name))]);
    serve({
      consultations: [
        consultation('new', '2026-04-01', [
          item(c.chronicCondition, 'Asthma'),
          item(c.allergy, 'Penicillin'),
          item(c.complication, 'Atrial fibrillation'),
        ]),
        consultation('old', '2025-10-01', [item(c.chronicCondition, 'Asthma')]),
      ],
    });

    renderIn(<ConsultationsPage patientUuid="winnie" />);

    const conditions = await screen.findByRole('table', { name: 'Chronic health conditions' });
    expect(within(conditions).getAllByTestId('repeated-row')).toHaveLength(1);
    expect(screen.queryByRole('table', { name: 'Allergies' })).not.toBeInTheDocument();
    expect(screen.queryByText('Penicillin')).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('table', { name: 'RHD complications' })).getByText('Atrial fibrillation'),
    ).toBeInTheDocument();
  });

  it("opens Patient Information from a consultation diagnosis's Edit, and an item's latest consultation from its", async () => {
    const item = (list: string, name: string) => obs(list, null, [obs(list, coded(name, name))]);
    const diagnosis = obs(diagnosisConcepts.group, null, [obs(diagnosisConcepts.category, coded('rhd', 'RHD'))]);
    serve({
      consultations: [
        consultation('new', '2026-04-01', [item(c.chronicCondition, 'Asthma'), diagnosis]),
        consultation('old', '2025-10-01', [item(c.chronicCondition, 'Asthma'), item(c.complication, 'Stroke')]),
      ],
    });

    renderIn(<ConsultationsPage patientUuid="winnie" />);

    await userEvent.click(await screen.findByRole('button', { name: 'Edit RHD' }));
    expect(openForm).toHaveBeenLastCalledWith(config.patientInformationForm);
    await userEvent.click(
      await screen.findByRole('button', { name: /^Edit Asthma in the consultation of .*Apr.*2026$/ }),
    );
    expect(openForm).toHaveBeenLastCalledWith(config.consultations.form, undefined, 'new');
    await userEvent.click(screen.getByRole('button', { name: /^Edit Stroke in the consultation of .*Oct.*2025$/ }));
    expect(openForm).toHaveBeenLastCalledWith(config.consultations.form, undefined, 'old');
  });

  it('reopens the Patient Information that recorded a diagnosis, from its Edit', async () => {
    serve({
      patientInformation: [
        {
          uuid: 'pi',
          encounterDatetime: '2026-03-01T09:00:00.000+0300',
          obs: [obs(diagnosisConcepts.group, null, [obs(diagnosisConcepts.category, coded('rhd', 'RHD'))])],
        } as ChartEncounter,
      ],
    });

    renderIn(<Diagnoses patientUuid="winnie" />);

    await userEvent.click(await screen.findByRole('button', { name: 'Edit RHD' }));
    expect(openForm).toHaveBeenLastCalledWith(config.patientInformationForm, undefined, 'pi');
  });

  it('shows the tables without Edit to a user who may not record the forms', async () => {
    const item = (list: string, name: string) => obs(list, null, [obs(list, coded(name, name))]);
    serve({
      consultations: [consultation('new', '2026-04-01', [item(c.chronicCondition, 'Asthma')])],
      patientInformation: [
        {
          uuid: 'pi',
          encounterDatetime: '2026-03-01T09:00:00.000+0300',
          obs: [obs(diagnosisConcepts.group, null, [obs(diagnosisConcepts.category, coded('rhd', 'RHD'))])],
        } as ChartEncounter,
      ],
      mayEnter: false,
    });

    renderIn(<ConsultationsPage patientUuid="winnie" />);

    await within(await screen.findByRole('table', { name: 'Chronic health conditions' })).findByText('Asthma');
    await screen.findByText('RHD');
    expect(screen.queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument();
  });

  it("offers a consultation diagnosis's Edit to whoever may record Patient Information, and to no one else", async () => {
    const diagnosis = obs(diagnosisConcepts.group, null, [obs(diagnosisConcepts.category, coded('rhd', 'RHD'))]);
    serve({ consultations: [consultation('interim', '2026-04-01', [diagnosis])], mayEnterConsultation: false });
    const { unmount } = renderIn(<Diagnoses patientUuid="winnie" />);
    expect(await screen.findByRole('button', { name: 'Edit RHD' })).toBeInTheDocument();
    unmount();

    serve({
      consultations: [consultation('interim', '2026-04-01', [diagnosis])],
      mayEnter: false,
      mayEnterConsultation: true,
    });
    renderIn(<Diagnoses patientUuid="winnie" />);
    await screen.findByText('RHD');
    expect(screen.queryByRole('button', { name: 'Edit RHD' })).not.toBeInTheDocument();
  });
});
