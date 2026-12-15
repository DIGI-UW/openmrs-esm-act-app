import React from 'react';
import dayjs from 'dayjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { signInWith } from '../access/sign-in.test-helper';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ScopedMutator, SWRConfig, useSWRConfig } from 'swr';
import {
  type AssignedExtension,
  getAssignedExtensions,
  getDefaultsFromConfigSchema,
  launchWorkspace2,
  openmrsFetch,
  restBaseUrl,
  useAssignedExtensions,
  useConfig,
} from '@openmrs/esm-framework';
import { type Config, configSchema } from '../config-schema';
import { useOpenFormInVisit } from '../visits/open-form-in-visit';
import ProphylaxisCard from './prophylaxis-card.component';

// Who may record a form is may-enter-form's own test; here the Record forms may be recorded.
vi.mock('../access/may-enter-form', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  MayEnterForm: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('../visits/open-form-in-visit', () => ({ useOpenFormInVisit: vi.fn() }));
// The framework's test mock has no getAssignedExtensions, which reads a dashboard group's slot.
vi.mock('@openmrs/esm-framework', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getAssignedExtensions: vi.fn(() => []),
}));

const mockOpenmrsFetch = vi.mocked(openmrsFetch);
const config = getDefaultsFromConfigSchema(configSchema) as Config;
const openForm = vi.fn();
const clinicalForms = 'Task: act.enterClinicalForms';

// Winnie Auma on the seeded distro, from actcore's prophylaxis endpoint.
const winnie = {
  regimen: 'Q28 day BPG',
  type: 'BPG',
  intervalDays: 28,
  lastGiven: '2026-08-13',
  nextDue: '2026-09-10',
  status: 'overdue',
  onTime: { given: 3, total: 4, months: 6 },
};

/**
 * The server: ACT Core's summary for every request but the patient's encounters, which hold `encounters`, the
 * update's encounter type, which its edit privilege guards, and the consultation form, whose edit privilege a clinician holds.
 */
function respondWith(
  summary: object | Error,
  {
    encounters = [] as Array<object>,
    editPrivilege = 'Add Encounters',
    serverNow = dayjs().format('YYYY-MM-DDTHH:mm:ss.SSSZ') as string | null,
  } = {},
) {
  mockOpenmrsFetch.mockImplementation(((url: string) => {
    if (summary instanceof Error) {
      return Promise.reject(summary);
    }
    // The server's stamp on a FHIR search bundle, in its own zone; null makes the read fail.
    if (String(url).includes('/ws/fhir2/R4/Patient?')) {
      return serverNow === null
        ? Promise.reject(new Error('FHIR unavailable'))
        : Promise.resolve({ data: { resourceType: 'Bundle', meta: { lastUpdated: serverNow }, total: 1 } });
    }
    if (String(url).includes('/encountertype/')) {
      return Promise.resolve({ data: { editPrivilege: { display: editPrivilege } } });
    }
    if (String(url).includes(`/form/${config.consultations.form}`)) {
      return Promise.resolve({ data: { encounterType: { editPrivilege: { display: clinicalForms } } } });
    }
    if (String(url).includes('encounterType:(uuid),obs:(')) {
      return Promise.resolve({ data: { results: encounters, totalCount: encounters.length } });
    }
    return Promise.resolve({ data: summary });
  }) as never);
}

let mutateCache: ScopedMutator;

function CacheMutator() {
  mutateCache = useSWRConfig().mutate;
  return null;
}

function renderCard() {
  return render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <CacheMutator />
      <ProphylaxisCard patientUuid="winnie" />
    </SWRConfig>,
  );
}

// The chart's invalidatePatientEncounters, which the forms app runs after every save.
const invalidatePatientEncounters = (patientUuid: string) =>
  mutateCache(
    (key) =>
      typeof key === 'string' && key.includes(`${restBaseUrl}/encounter`) && key.includes(`patient=${patientUuid}`),
  );

const pageLink = {
  name: 'act-prophylaxis-dashboard-link',
  meta: { slot: 'act-prophylaxis-dashboard-slot', path: 'act-prophylaxis' },
  config: {},
} as unknown as AssignedExtension;

function navHas(links: Array<object>, groups: Record<string, Array<object>> = {}) {
  vi.mocked(useAssignedExtensions).mockReturnValue(links as Array<AssignedExtension>);
  vi.mocked(getAssignedExtensions).mockImplementation((slot) => (groups[slot] ?? []) as Array<AssignedExtension>);
}

const field = (name: string) => screen.getByTestId(`prophylaxis-${name}`);

// The card also reads the next steps, for a held BPG; these count the summary's own requests.
const summaryRequests = () =>
  mockOpenmrsFetch.mock.calls.filter(([url]) => String(url).includes('/actcore/prophylaxis')).length;

describe('ProphylaxisCard', () => {
  beforeEach(async () => {
    await signInWith(['Add Encounters']);
    window.getOpenmrsSpaBase = () => '/openmrs/spa/';
    navHas([pageLink]);
    vi.mocked(useOpenFormInVisit).mockReturnValue({ open: openForm, isOpening: false });
  });

  it('shows the regimen, last dose, overdue next due and on-time count', async () => {
    respondWith(winnie);

    renderCard();

    expect(await screen.findByText('BPG · every 4 weeks')).toBeInTheDocument();
    expect(field('last-dose')).toHaveTextContent('13-Aug-2026');
    expect(field('next-due')).toHaveTextContent(/^10-Sept?-2026$/);
    expect(field('next-due')).toHaveAttribute('data-overdue', 'true');
    expect(field('on-time')).toHaveTextContent('3 of 4');
  });

  it("shows ACT Core's adherence as a percentage, with the on-time count beneath it", async () => {
    respondWith({ ...winnie, adherence: 22 / 28 });

    renderCard();

    expect(await screen.findByText('Adherence (12 months)')).toBeInTheDocument();
    expect(screen.queryByText('On-time (6 months)')).not.toBeInTheDocument();
    expect(field('on-time')).toHaveTextContent(/^79%/);
    expect(screen.getByTestId('prophylaxis-on-time-detail')).toHaveTextContent('3 of 4 on time, 6 months');
  });

  it('shows the adherence alone when no injection fell in the on-time window', async () => {
    respondWith({ ...winnie, adherence: 1, onTime: null });

    renderCard();

    await screen.findByText('Adherence (12 months)');
    expect(field('on-time')).toHaveTextContent(/^100%$/);
    expect(screen.queryByTestId('prophylaxis-on-time-detail')).not.toBeInTheDocument();
  });

  it.each(['ok', 'dueSoon', 'dueToday'])('does not mark a next due that is %s', async (status) => {
    respondWith({ ...winnie, status, nextDue: '2026-10-20' });

    renderCard();

    await screen.findByText('BPG · every 4 weeks');
    expect(field('next-due')).toHaveAttribute('data-overdue', 'false');
  });

  it('counts a regimen that is not whole weeks in days', async () => {
    respondWith({ ...winnie, regimen: 'Q10 day BPG', intervalDays: 10 });

    renderCard();

    expect(await screen.findByText('BPG · every 10 days')).toBeInTheDocument();
  });

  it("names an oral regimen and shows the latest Oral Adherence report's adherence", async () => {
    const adherence = '3b4d1b4c-3b2a-5b5c-9a3c-0c8c4c5c6c7c';
    vi.mocked(useConfig<Config>).mockReturnValue({
      ...(getDefaultsFromConfigSchema(configSchema) as Config),
      prophylaxisPage: {
        ...(getDefaultsFromConfigSchema(configSchema) as Config).prophylaxisPage,
        concepts: {
          ...(getDefaultsFromConfigSchema(configSchema) as Config).prophylaxisPage.concepts,
          adherence,
        },
      },
    });
    const report = (date: string, value: number | null) => ({
      uuid: date,
      encounterDatetime: date,
      obs: value == null ? [] : [{ concept: { uuid: adherence }, value }],
    });
    mockOpenmrsFetch.mockImplementation(((url: string) =>
      Promise.resolve({
        data: url.includes('/actcore/prophylaxis')
          ? { ...winnie, type: 'Oral', regimen: 'Oral penicillin V', intervalDays: 0, onTime: null, status: 'ok' }
          : {
              results: [report('2026-08-01', 85), report('2026-09-01', 70), report('2026-09-20', null)],
              totalCount: 3,
            },
      })) as never);

    renderCard();

    expect(await screen.findByText('Oral penicillin V')).toBeInTheDocument();
    expect(screen.getByText('Adherence (last report)')).toBeInTheDocument();
    // ACT Core dates an oral regimen by its latest report and when that report's supply runs out.
    expect(screen.getByText('Last report')).toBeInTheDocument();
    expect(screen.getByText('Next refill')).toBeInTheDocument();
    await waitFor(() => expect(field('on-time')).toHaveTextContent('70%'));
  });

  it("shows a back-entered report's adherence, as ACT Core takes the latest report by encounter date", async () => {
    const defaults = getDefaultsFromConfigSchema(configSchema) as Config;
    const { adherence, estimateDate } = defaults.prophylaxisPage.concepts;
    vi.mocked(useConfig<Config>).mockReturnValue(defaults);
    const report = (entered: string, estimated: string, value: number) => ({
      uuid: entered,
      encounterDatetime: entered,
      obs: [
        { concept: { uuid: estimateDate }, value: estimated },
        { concept: { uuid: adherence }, value },
      ],
    });
    mockOpenmrsFetch.mockImplementation(((url: string) =>
      Promise.resolve({
        data: url.includes('/actcore/prophylaxis')
          ? { ...winnie, type: 'Oral', regimen: null, intervalDays: 0, onTime: null, status: 'ok' }
          : {
              results: [report('2026-09-01', '2026-09-01', 90), report('2026-09-20', '2026-08-15', 60)],
              totalCount: 2,
            },
      })) as never);

    renderCard();

    await waitFor(() => expect(field('on-time')).toHaveTextContent('60%'));
  });

  it('says -- for an oral regimen with no adherence reported', async () => {
    mockOpenmrsFetch.mockImplementation(((url: string) =>
      Promise.resolve({
        data: url.includes('/actcore/prophylaxis')
          ? { ...winnie, type: 'Oral', regimen: null, intervalDays: 0, onTime: null, status: 'ok' }
          : { results: [], totalCount: 0 },
      })) as never);

    renderCard();

    expect(await screen.findByText('Oral')).toBeInTheDocument();
    expect(field('on-time')).toHaveTextContent('--');
  });

  it('says No prescription for a BPG summary with no interval', async () => {
    respondWith({ ...winnie, intervalDays: null });

    renderCard();

    expect(await screen.findByText('No prescription')).toBeInTheDocument();
  });

  it('says No prescription for a patient with none in force', async () => {
    respondWith({
      regimen: null,
      type: null,
      intervalDays: null,
      lastGiven: null,
      nextDue: null,
      status: 'none',
      onTime: null,
    });

    renderCard();

    expect(await screen.findByText('No prescription')).toBeInTheDocument();
    expect(field('last-dose')).toHaveTextContent('--');
    expect(field('next-due')).toHaveTextContent('--');
  });

  it("links to the chart's Prophylaxis page, which lists every injection and oral report", async () => {
    respondWith(winnie);
    renderCard();

    expect(await screen.findByRole('link', { name: 'History' })).toHaveAttribute(
      'href',
      '/openmrs/spa/patient/winnie/chart/act-prophylaxis',
    );
  });

  it('links to the Prophylaxis page when the distro puts it in a dashboard group', async () => {
    navHas([{ name: 'act-group', meta: {}, config: { slotName: 'act-group-slot' } }], { 'act-group-slot': [pageLink] });
    respondWith(winnie);
    renderCard();

    expect(await screen.findByRole('link', { name: 'History' })).toHaveAttribute(
      'href',
      '/openmrs/spa/patient/winnie/chart/act-prophylaxis',
    );
  });

  it("links to the path the distro's config gives the Prophylaxis page", async () => {
    navHas([{ ...pageLink, config: { path: 'bpg-history' } }]);
    respondWith(winnie);
    renderCard();

    expect(await screen.findByRole('link', { name: 'History' })).toHaveAttribute(
      'href',
      '/openmrs/spa/patient/winnie/chart/bpg-history',
    );
  });

  it("has no History link when the chart's nav has no Prophylaxis page", async () => {
    navHas([{ name: 'act-cardiac-tests-dashboard-link', meta: { path: 'act-cardiac-tests' }, config: {} }]);
    respondWith(winnie);
    renderCard();

    await screen.findByText('BPG · every 4 weeks');
    expect(screen.queryByRole('link', { name: 'History' })).not.toBeInTheDocument();
  });

  it('shows nothing when the summary cannot be read', async () => {
    respondWith(new Error('Privilege required: Get Observations'));

    const { container } = renderCard();

    await waitFor(() => expect(mockOpenmrsFetch).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    ['Record BPG', '0119d2e6-e2e1-391c-9b88-d59a10b0780d'],
    ['Record oral', 'ba29e982-ce18-302a-9fc4-d4b2c3983465'],
  ])('%s opens that form in a visit', async (action, formUuid) => {
    respondWith({ ...winnie, type: null });

    renderCard();

    await userEvent.click(await screen.findByRole('button', { name: new RegExp(`^${action}`) }));
    expect(openForm).toHaveBeenCalledWith(formUuid);
  });

  it.each([
    ['BPG', 'Record BPG'],
    ['Oral', 'Record oral'],
  ])('offers only the form for a %s prescription', async (type, action) => {
    respondWith({ ...winnie, type });

    renderCard();

    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Record/ })).toHaveLength(1));
    expect(screen.getByRole('button', { name: new RegExp(`^${action}`) })).toBeInTheDocument();
  });

  it.each(['BPG', 'Oral'])(
    'offers a clinician both forms for a %s prescription, to change the regimen',
    async (type) => {
      await signInWith(['Add Encounters', 'Task: act.enterClinicalForms']);
      respondWith({ ...winnie, type });

      renderCard();

      expect(await screen.findByRole('button', { name: /^Record BPG/ })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Record oral/ })).toBeInTheDocument();
    },
  );

  describe('the current prescription and Update prophylaxis', () => {
    const concepts = config.prophylaxisUpdate.concepts;
    const prescribed = {
      uuid: 'e1',
      encounterDatetime: '2026-06-10T09:00:00.000+0000',
      encounterType: { uuid: 'type' },
      obs: [
        {
          uuid: 'g1',
          concept: { uuid: concepts.prescription },
          value: null,
          groupMembers: [
            { uuid: 'm1', concept: { uuid: concepts.prescription }, value: { uuid: 'q28', display: 'Q28 day BPG' } },
            { uuid: 'm2', concept: { uuid: concepts.dateStarted }, value: '2026-06-10T00:00:00.000+0000' },
          ],
        },
        {
          uuid: 'd1',
          concept: { uuid: concepts.duration },
          value: { uuid: 'two', display: '2 years and reassess' },
        },
      ],
    };

    it('shows when the prescription in force started and how long it lasts', async () => {
      respondWith(winnie, { encounters: [prescribed] });

      renderCard();

      await waitFor(() => expect(field('started')).toHaveTextContent(/10.*Jun.*2026/));
      expect(field('duration')).toHaveTextContent('2 years and reassess');
    });

    it('shows the start of the last-started of two prescriptions in force', async () => {
      const group = (uuid: string, started: string) => ({
        uuid,
        concept: { uuid: concepts.prescription },
        value: null,
        groupMembers: [
          {
            uuid: `${uuid}-r`,
            concept: { uuid: concepts.prescription },
            value: { uuid: 'q28', display: 'Q28 day BPG' },
          },
          { uuid: `${uuid}-s`, concept: { uuid: concepts.dateStarted }, value: `${started}T00:00:00.000+0000` },
        ],
      });
      respondWith(winnie, {
        encounters: [{ ...prescribed, obs: [group('late', '2026-06-10'), group('early', '2025-01-01')] }],
      });

      renderCard();

      await waitFor(() => expect(field('started')).toHaveTextContent(/10.*Jun.*2026/));
    });

    it('offers Start prophylaxis without saying "yet" to a patient with a prescription on record that ACT Core does not count as in force', async () => {
      await signInWith(['Add Encounters', clinicalForms]);
      respondWith(
        { ...winnie, type: null, regimen: null, intervalDays: null, status: 'none' },
        {
          encounters: [prescribed],
        },
      );

      renderCard();

      expect(await screen.findByRole('button', { name: /^Start prophylaxis/ })).toBeInTheDocument();
      await waitFor(() => expect(field('started')).toHaveTextContent(/Jun/));
      expect(screen.queryByText(/No prophylaxis prescribed yet/)).not.toBeInTheDocument();
    });

    it('offers Start prophylaxis without saying "yet" to a patient whose consultation recorded None', async () => {
      await signInWith(['Add Encounters', clinicalForms]);
      const none = {
        ...prescribed,
        obs: [
          {
            ...prescribed.obs[0],
            groupMembers: [
              { uuid: 'm1', concept: { uuid: concepts.prescription }, value: { uuid: concepts.none, display: 'None' } },
              prescribed.obs[0].groupMembers[1],
            ],
          },
          prescribed.obs[1],
        ],
      };
      respondWith({ ...winnie, type: null, regimen: null, intervalDays: null, status: 'none' }, { encounters: [none] });

      renderCard();

      expect(await screen.findByRole('button', { name: /^Start prophylaxis/ })).toBeInTheDocument();
      await waitFor(() => expect(field('duration')).toHaveTextContent('2 years and reassess'));
      expect(screen.queryByText(/No prophylaxis prescribed yet/)).not.toBeInTheDocument();
    });

    describe('Start prophylaxis beside a None recorded', () => {
      const today = dayjs().format('YYYY-MM-DD');
      const none = (encounterType: string, day: string) => ({
        ...prescribed,
        encounterDatetime: `${day}T09:00:00.000+0000`,
        encounterType: { uuid: encounterType },
        obs: [
          {
            ...prescribed.obs[0],
            groupMembers: [
              { uuid: 'm1', concept: { uuid: concepts.prescription }, value: { uuid: concepts.none, display: 'None' } },
              prescribed.obs[0].groupMembers[1],
            ],
          },
        ],
      });
      const start = async (encounter: object, serverNow?: string) => {
        await signInWith(['Add Encounters', clinicalForms]);
        const user = userEvent.setup();
        respondWith(
          { ...winnie, type: null, regimen: null, intervalDays: null, status: 'none' },
          { encounters: [encounter], serverNow },
        );
        renderCard();
        const button = await screen.findByRole('button', { name: /^Start prophylaxis/ });
        await waitFor(() => expect(button).toBeEnabled());
        await user.click(button);
      };

      it('on an earlier day opens a new consultation', async () => {
        await start(none(config.consultations.encounterType, '2026-06-10'));

        expect(openForm).toHaveBeenCalledWith(config.consultations.form, config.consultations.concepts.prophylaxis);
        expect(launchWorkspace2).not.toHaveBeenCalled();
      });

      it("in today's consultation opens that consultation, as ACT Core ignores a second one the same day", async () => {
        await start(none(config.consultations.encounterType, today));

        expect(openForm).toHaveBeenCalledWith(
          config.consultations.form,
          config.consultations.concepts.prophylaxis,
          'e1',
        );
        expect(launchWorkspace2).not.toHaveBeenCalled();
      });

      it("in today's update opens Update prophylaxis, which edits that update in place", async () => {
        await start(none(config.prophylaxisUpdate.encounterType, today));

        expect(launchWorkspace2).toHaveBeenCalledWith('act-update-prophylaxis-workspace');
        expect(openForm).not.toHaveBeenCalled();
      });

      it("in an update on the server's today, with the browser still on the day before, opens Update prophylaxis", async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        // 21:30Z is 13 Dec in a UTC browser and 00:30 on 14 Dec at the clinic.
        vi.setSystemTime(new Date('2026-12-13T21:30:00.000Z'));
        try {
          await start(none(config.prophylaxisUpdate.encounterType, '2026-12-14'), '2026-12-14T00:30:00.000+03:00');
        } finally {
          vi.useRealTimers();
        }

        expect(launchWorkspace2).toHaveBeenCalledWith('act-update-prophylaxis-workspace');
        expect(openForm).not.toHaveBeenCalled();
      });

      it("disables Start prophylaxis while the server's today is read", async () => {
        await signInWith(['Add Encounters', clinicalForms]);
        respondWith(
          { ...winnie, type: null, regimen: null, intervalDays: null, status: 'none' },
          { encounters: [none(config.consultations.encounterType, '2026-06-10')] },
        );
        const served = mockOpenmrsFetch.getMockImplementation()!;
        mockOpenmrsFetch.mockImplementation(((url: string, ...rest: Array<unknown>) =>
          String(url).includes('_summary=count')
            ? new Promise(() => undefined)
            : served(url, ...(rest as []))) as never);

        renderCard();

        await waitFor(() =>
          expect(mockOpenmrsFetch.mock.calls.some(([url]) => String(url).includes('_summary=count'))).toBe(true),
        );
        expect(screen.getByRole('button', { name: /^Start prophylaxis/ })).toBeDisabled();
      });

      it("disables Start prophylaxis when the server's today cannot be read", async () => {
        await signInWith(['Add Encounters', clinicalForms]);
        respondWith(
          { ...winnie, type: null, regimen: null, intervalDays: null, status: 'none' },
          { encounters: [none(config.prophylaxisUpdate.encounterType, today)], serverNow: null },
        );

        renderCard();

        expect(await screen.findByRole('button', { name: /^Start prophylaxis/ })).toBeDisabled();
      });

      it("in today's update says Needs prescription to a user who may not record the update", async () => {
        await signInWith(['Add Encounters', clinicalForms]);
        respondWith(
          { ...winnie, type: null, regimen: null, intervalDays: null, status: 'none' },
          { encounters: [none(config.prophylaxisUpdate.encounterType, today)], editPrivilege: 'Task: act.update' },
        );

        renderCard();

        expect(await screen.findByTestId('needs-prescription')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^Start prophylaxis/ })).not.toBeInTheDocument();
      });

      it("in today's update shows nothing to start, to a user who may not record the update, while the server's today is read", async () => {
        await signInWith(['Add Encounters', clinicalForms]);
        respondWith(
          { ...winnie, type: null, regimen: null, intervalDays: null, status: 'none' },
          { encounters: [none(config.prophylaxisUpdate.encounterType, today)], editPrivilege: 'Task: act.update' },
        );
        const served = mockOpenmrsFetch.getMockImplementation()!;
        mockOpenmrsFetch.mockImplementation(((url: string, ...rest: Array<unknown>) =>
          String(url).includes('_summary=count')
            ? new Promise(() => undefined)
            : served(url, ...(rest as []))) as never);

        renderCard();

        await waitFor(() =>
          expect(mockOpenmrsFetch.mock.calls.some(([url]) => String(url).includes('_summary=count'))).toBe(true),
        );
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(screen.queryByRole('button', { name: /^Start prophylaxis/ })).not.toBeInTheDocument();
        expect(screen.queryByTestId('needs-prescription')).not.toBeInTheDocument();
      });

      it("keeps Start prophylaxis enabled when the server's today, already read, fails to be read again", async () => {
        await start(none(config.consultations.encounterType, '2026-06-10'));
        const served = mockOpenmrsFetch.getMockImplementation()!;
        mockOpenmrsFetch.mockImplementation(((url: string, ...rest: Array<unknown>) =>
          String(url).includes('_summary=count')
            ? Promise.reject(new Error('FHIR unavailable'))
            : served(url, ...(rest as []))) as never);

        await act(() => mutateCache((key) => typeof key === 'string' && key.includes('_summary=count')));

        expect(screen.getByRole('button', { name: /^Start prophylaxis/ })).toBeEnabled();
      });

      it("in today's update shows nothing to start while the update's privilege is being read", async () => {
        await signInWith(['Add Encounters', clinicalForms]);
        respondWith(
          { ...winnie, type: null, regimen: null, intervalDays: null, status: 'none' },
          { encounters: [none(config.prophylaxisUpdate.encounterType, today)] },
        );
        const served = mockOpenmrsFetch.getMockImplementation()!;
        mockOpenmrsFetch.mockImplementation(((url: string, ...rest: Array<unknown>) =>
          String(url).includes('/encountertype/')
            ? new Promise(() => undefined)
            : served(url, ...(rest as []))) as never);

        renderCard();

        expect(await screen.findByText('No prescription')).toBeInTheDocument();
        await waitFor(() =>
          expect(mockOpenmrsFetch.mock.calls.some(([url]) => String(url).includes('/encountertype/'))).toBe(true),
        );
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(screen.queryByTestId('needs-prescription')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /^Start prophylaxis/ })).not.toBeInTheDocument();
      });
    });

    it('says -- for a patient with no prescription on record', async () => {
      respondWith(winnie);

      renderCard();

      await waitFor(() => expect(field('started')).toHaveTextContent('--'));
      expect(field('duration')).toHaveTextContent('--');
    });

    it('offers Update prophylaxis to a user who may record the update encounter', async () => {
      respondWith(winnie, { encounters: [prescribed] });

      renderCard();

      expect(await screen.findByRole('button', { name: /Update prophylaxis/ })).toBeInTheDocument();
    });

    it('offers it to nobody who lacks the encounter type edit privilege', async () => {
      respondWith(winnie, { encounters: [prescribed], editPrivilege: 'Task: act.enterClinicalForms' });

      renderCard();

      await waitFor(() => expect(field('started')).toHaveTextContent(/Jun/));
      expect(screen.queryByRole('button', { name: /Update prophylaxis/ })).not.toBeInTheDocument();
    });
  });

  it('offers Start prophylaxis, opening the consultation at its prophylaxis question, to a patient with none in force', async () => {
    await signInWith(['Add Encounters', clinicalForms]);
    const user = userEvent.setup();
    respondWith({ ...winnie, type: null, regimen: null, intervalDays: null, status: 'none' });

    renderCard();

    await user.click(await screen.findByRole('button', { name: /^Start prophylaxis/ }));
    expect(openForm).toHaveBeenCalledWith(config.consultations.form, config.consultations.concepts.prophylaxis);
    // With no prescription on record there is no day to compare, so the server's today is not read.
    expect(mockOpenmrsFetch.mock.calls.some(([url]) => String(url).includes('_summary=count'))).toBe(false);
    expect(screen.getByText('No prophylaxis prescribed yet. Start it in a consultation visit.')).toBeInTheDocument();
    expect(screen.queryByTestId('needs-prescription')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Record BPG/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Record oral/ })).not.toBeInTheDocument();
  });

  it('says none is prescribed yet, and offers Start prophylaxis, only once the prescriptions have loaded', async () => {
    await signInWith(['Add Encounters', clinicalForms]);
    respondWith({ ...winnie, type: null, regimen: null, intervalDays: null, status: 'none' });
    const served = mockOpenmrsFetch.getMockImplementation()!;
    mockOpenmrsFetch.mockImplementation(((url: string, ...rest: Array<unknown>) =>
      String(url).includes('encounterType:(uuid),obs:(')
        ? new Promise(() => undefined)
        : served(url, ...(rest as []))) as never);

    renderCard();

    expect(await screen.findByRole('button', { name: /^Start prophylaxis/ })).toBeDisabled();
    expect(screen.queryByText(/No prophylaxis prescribed yet/)).not.toBeInTheDocument();
  });

  it('says Needs prescription to a community clinician, who may not record a consultation', async () => {
    respondWith({ ...winnie, type: null, regimen: null, intervalDays: null, status: 'none' });

    renderCard();

    expect(await screen.findByTestId('needs-prescription')).toHaveTextContent('Needs prescription');
    expect(screen.queryByRole('button', { name: /^Start prophylaxis/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/No prophylaxis prescribed yet/)).not.toBeInTheDocument();
  });

  it('disables Start prophylaxis when the prescriptions cannot be read', async () => {
    await signInWith(['Add Encounters', clinicalForms]);
    respondWith({ ...winnie, type: null, regimen: null, intervalDays: null, status: 'none' });
    const served = mockOpenmrsFetch.getMockImplementation()!;
    mockOpenmrsFetch.mockImplementation(((url: string, ...rest: Array<unknown>) =>
      String(url).includes('encounterType:(uuid),obs:(')
        ? Promise.reject(new Error('Privilege required: Get Encounters'))
        : served(url, ...(rest as []))) as never);

    renderCard();

    const button = await screen.findByRole('button', { name: /^Start prophylaxis/ });
    await waitFor(() =>
      expect(mockOpenmrsFetch.mock.calls.some(([url]) => String(url).includes('encounterType:(uuid),obs:('))).toBe(
        true,
      ),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(button).toBeDisabled();
  });

  it('shows neither Start prophylaxis nor Needs prescription while the consultation form is being read', async () => {
    await signInWith(['Add Encounters', clinicalForms]);
    respondWith({ ...winnie, type: null, regimen: null, intervalDays: null, status: 'none' });
    const served = mockOpenmrsFetch.getMockImplementation()!;
    mockOpenmrsFetch.mockImplementation(((url: string, ...rest: Array<unknown>) =>
      String(url).includes(`/form/${config.consultations.form}`)
        ? new Promise(() => undefined)
        : served(url, ...(rest as []))) as never);

    renderCard();

    expect(await screen.findByText('No prescription')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByTestId('needs-prescription')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Start prophylaxis/ })).not.toBeInTheDocument();
  });

  it('says Needs prescription when the consultation form cannot be read', async () => {
    await signInWith(['Add Encounters', clinicalForms]);
    respondWith({ ...winnie, type: null, regimen: null, intervalDays: null, status: 'none' });
    const served = mockOpenmrsFetch.getMockImplementation()!;
    mockOpenmrsFetch.mockImplementation(((url: string, ...rest: Array<unknown>) =>
      String(url).includes(`/form/${config.consultations.form}`)
        ? Promise.reject(new Error('Privilege required: Get Forms'))
        : served(url, ...(rest as []))) as never);

    renderCard();

    expect(await screen.findByTestId('needs-prescription')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Start prophylaxis/ })).not.toBeInTheDocument();
  });

  it('disables Start prophylaxis while a form is being opened', async () => {
    await signInWith(['Add Encounters', clinicalForms]);
    respondWith({ ...winnie, type: null, regimen: null, intervalDays: null, status: 'none' });
    vi.mocked(useOpenFormInVisit).mockReturnValue({ open: openForm, isOpening: true });

    renderCard();

    expect(await screen.findByRole('button', { name: /^Start prophylaxis/ })).toBeDisabled();
  });

  it('shows BPG on hold instead of Record BPG while ACT Core holds the BPG step', async () => {
    const reason = 'On hold: a clinician must review before the next dose';
    mockOpenmrsFetch.mockImplementation(((url: string) =>
      Promise.resolve({
        data: url.includes('nextsteps')
          ? {
              steps: [
                {
                  key: 'refer',
                  form: null,
                  title: 'Refer to clinician',
                  reason: 'Anaphylaxis',
                  isNew: true,
                  done: false,
                },
                {
                  key: 'bpg',
                  form: null,
                  title: 'Give BPG injection',
                  reason,
                  isNew: false,
                  done: false,
                  onHold: true,
                },
              ],
            }
          : winnie,
      })) as never);

    renderCard();

    expect(await screen.findByTestId('bpg-on-hold')).toHaveTextContent('BPG on hold');
    expect(screen.getByTestId('bpg-on-hold')).toHaveAttribute('title', reason);
    expect(screen.getByText('BPG on hold', { selector: '.cds--tag--red .cds--tag__label' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Record BPG/ })).not.toBeInTheDocument();
  });

  it('offers Record BPG while the BPG step is due but not on hold', async () => {
    mockOpenmrsFetch.mockImplementation(((url: string) =>
      Promise.resolve({
        data: url.includes('nextsteps')
          ? {
              steps: [
                {
                  key: 'bpg',
                  form: 'bpg-form-uuid',
                  title: 'Give BPG injection',
                  reason: 'Due',
                  isNew: false,
                  done: false,
                  onHold: false,
                },
              ],
            }
          : winnie,
      })) as never);

    renderCard();

    await screen.findByText('BPG · every 4 weeks');
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(screen.getByRole('button', { name: /^Record BPG/ })).toBeInTheDocument();
    expect(screen.queryByTestId('bpg-on-hold')).not.toBeInTheDocument();
  });

  it('keeps Record oral while a BPG step is on hold, as the hold is on injections', async () => {
    mockOpenmrsFetch.mockImplementation(((url: string) =>
      Promise.resolve({
        data: url.includes('nextsteps')
          ? {
              steps: [
                {
                  key: 'bpg',
                  form: null,
                  title: 'Give BPG injection',
                  reason: 'On hold',
                  isNew: false,
                  done: false,
                  onHold: true,
                },
              ],
            }
          : { ...winnie, type: 'Oral', regimen: 'Oral penicillin V', intervalDays: 0, onTime: null },
      })) as never);

    renderCard();

    expect(await screen.findByRole('button', { name: /^Record oral/ })).toBeInTheDocument();
    expect(screen.queryByTestId('bpg-on-hold')).not.toBeInTheDocument();
  });

  it('does not ask for the next steps when nextSteps.enabled is false', async () => {
    const defaults = getDefaultsFromConfigSchema(configSchema) as Config;
    vi.mocked(useConfig<Config>).mockReturnValue({ ...defaults, nextSteps: { enabled: false } });
    respondWith(winnie);

    renderCard();
    await screen.findByText('BPG · every 4 weeks');
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(mockOpenmrsFetch.mock.calls.map(([url]) => String(url))).not.toContainEqual(
      expect.stringContaining('/actcore/nextsteps'),
    );
    expect(screen.getByRole('button', { name: /^Record BPG/ })).toBeInTheDocument();
  });

  it('asks for the summary again when a form save invalidates the patient encounters', async () => {
    respondWith(winnie);
    renderCard();
    await screen.findByText('BPG · every 4 weeks');
    expect(field('next-due')).toHaveAttribute('data-overdue', 'true');

    // A past date, as the framework writes the day the test runs as Today.
    respondWith({ ...winnie, lastGiven: '2026-09-28', nextDue: '2026-10-26', status: 'ok' });
    await invalidatePatientEncounters('winnie');

    await waitFor(() => expect(field('last-dose')).toHaveTextContent(/^28-Sept?-2026$/));
    expect(field('next-due')).toHaveAttribute('data-overdue', 'false');
    expect(summaryRequests()).toBe(2);
  });

  it('does not ask again when another patient encounters are invalidated', async () => {
    respondWith(winnie);
    renderCard();
    await screen.findByText('BPG · every 4 weeks');

    await invalidatePatientEncounters('someone-else');
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(summaryRequests()).toBe(1);
  });

  it('asks for the summary once on mount', async () => {
    respondWith(winnie);

    renderCard();
    await screen.findByText('BPG · every 4 weeks');
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(summaryRequests()).toBe(1);
  });

  it('disables the Record actions while a form is being opened', async () => {
    respondWith({ ...winnie, type: null });
    vi.mocked(useOpenFormInVisit).mockReturnValue({ open: openForm, isOpening: true });

    renderCard();

    expect(await screen.findByRole('button', { name: /^Record BPG/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Record oral/ })).toBeDisabled();
  });

  it('shows a skeleton while the summary loads, with the Record actions ready', async () => {
    mockOpenmrsFetch.mockImplementation((() => new Promise(() => {})) as never);

    renderCard();

    expect(await screen.findByTestId('prophylaxis-loading')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Record BPG/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /^Record oral/ })).toBeEnabled();
  });
});
