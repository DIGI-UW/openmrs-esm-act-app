import React from 'react';
import dayjs from 'dayjs';
import { SWRConfig, useSWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  getDefaultsFromConfigSchema,
  launchWorkspace2,
  OpenmrsDatePicker,
  openmrsFetch,
  restBaseUrl,
  showSnackbar,
  useSession,
  Workspace2,
} from '@openmrs/esm-framework';
import { signInWith } from '../access/sign-in.test-helper';
import { type Config, configSchema } from '../config-schema';
import UpdateProphylaxis from './update-prophylaxis.component';
import UpdateProphylaxisWorkspace from './update-prophylaxis.workspace';

const config = getDefaultsFromConfigSchema(configSchema) as Config;
const { concepts } = config.prophylaxisUpdate;
let today: string;
const q28 = { uuid: '50be4b26-6c5b-5aaa-9254-3bfd313b4522', display: 'Q28 day BPG' };
const q21 = '2f3ee632-dd14-51b0-a4ec-de10e7958019';

const prescribed = (uuid: string, datetime: string, started = '2026-06-10') => ({
  uuid,
  encounterDatetime: datetime,
  encounterType: { uuid: 'type' },
  obs: [
    {
      uuid: `${uuid}-group`,
      concept: { uuid: concepts.prescription },
      value: null,
      groupMembers: [
        { uuid: 'm1', concept: { uuid: concepts.prescription }, value: q28 },
        { uuid: 'm2', concept: { uuid: concepts.dateStarted }, value: `${started}T00:00:00.000+0000` },
      ],
    },
    {
      uuid: `${uuid}-duration`,
      concept: { uuid: concepts.duration },
      value: { uuid: 'two', display: '2 years and reassess' },
    },
  ],
});

// The server's stamp on a FHIR search bundle, in its own zone; null makes the read fail.
let serverNow: string | null;

function serve(encounters: Array<object>, now: string | null = dayjs().format('YYYY-MM-DDTHH:mm:ss.SSSZ')) {
  serverNow = now;
  vi.mocked(openmrsFetch).mockImplementation(((url: string) => {
    if (String(url).includes('/ws/fhir2/R4/Patient?')) {
      return serverNow === null
        ? Promise.reject(new Error('FHIR unavailable'))
        : Promise.resolve({ data: { resourceType: 'Bundle', meta: { lastUpdated: serverNow }, total: 1 } });
    }
    if (String(url).includes('/encountertype/')) {
      return Promise.resolve({ data: { editPrivilege: { display: 'Add Encounters' } } });
    }
    if (String(url).includes('encounterType:(uuid),obs:(')) {
      return Promise.resolve({ data: { results: encounters, totalCount: encounters.length } });
    }
    return Promise.resolve({ data: {} });
  }) as never);
}

const posts = () =>
  vi
    .mocked(openmrsFetch)
    .mock.calls.filter(([, init]) => (init as { method?: string } | undefined)?.method === 'POST')
    .map(([url, init]) => [url, (init as { body: { obs: Array<Record<string, unknown>> } }).body] as const);

const shown = (value: string) => dayjs(value).format('DD/MM/YYYY');
// The props a picker was last given: its mock renders neither its bounds nor its value as given.
const picker = (id: string) =>
  vi
    .mocked(OpenmrsDatePicker)
    .mock.calls.filter(([props]) => props.id === id)
    .pop()![0];

const memberValue = (group: Record<string, unknown>, concept: string) =>
  (group.groupMembers as Array<{ concept: string; value: unknown }>).find((one) => one.concept === concept)?.value;

const closeWorkspace = vi.fn();
let refetch: () => Promise<unknown>;
function Refetch() {
  const { mutate } = useSWRConfig();
  refetch = () => mutate(() => true);
  return null;
}
function renderUpdate() {
  render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <Refetch />
      <UpdateProphylaxisWorkspace
        workspaceProps={null}
        windowProps={null}
        groupProps={{ patientUuid: 'winnie' }}
        launchChildWorkspace={vi.fn()}
        closeWorkspace={closeWorkspace}
        workspaceName="act-update-prophylaxis-workspace"
        windowName="act-update-prophylaxis"
        isRootWorkspace
        showActionMenu={false}
      />
    </SWRConfig>,
  );
}
async function openUpdate() {
  renderUpdate();
  await screen.findByTestId('current-prescription');
}

describe('UpdateProphylaxisWorkspace', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date());
    today = dayjs().format('YYYY-MM-DD');
    await signInWith(['Add Encounters']);
    vi.mocked(useSession).mockReturnValue({
      ...vi.mocked(useSession)(),
      sessionLocation: { uuid: 'gulu', display: 'Gulu' },
    } as never);
    vi.mocked(showSnackbar).mockClear();
    closeWorkspace.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the current regimen, start and duration, and saves a changed regimen as a new encounter starting today', async () => {
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000')]);
    await openUpdate();

    const current = screen.getByTestId('current-prescription');
    expect(current).toHaveTextContent('Q28 day BPG');
    expect(current).toHaveTextContent(/10.*Jun.*2026/);
    expect(current).toHaveTextContent('2 years and reassess');
    await userEvent.selectOptions(screen.getByLabelText('Regimen'), q21);
    expect(screen.getByLabelText('Date started')).toHaveValue(shown(today));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    const [[url, body]] = posts() as unknown as [
      [string, Record<string, unknown> & { obs: Array<Record<string, unknown>> }],
    ];
    expect(url).toBe(`${restBaseUrl}/encounter`);
    expect(body).toMatchObject({
      patient: 'winnie',
      encounterType: config.prophylaxisUpdate.encounterType,
      location: 'gulu',
    });
    expect(memberValue(body.obs[0], concepts.prescription)).toBe(q21);
    expect(memberValue(body.obs[0], concepts.dateStarted)).toBe(today);
    expect(memberValue(body.obs[1], concepts.prescription)).toBe(q28.uuid);
    expect(memberValue(body.obs[1], concepts.dateStarted)).toBe('2026-06-10');
    expect(body.obs.find((one) => one.concept === concepts.duration)?.value).toBe('two');
    expect(showSnackbar).toHaveBeenCalledWith(expect.objectContaining({ kind: 'success' }));
    await waitFor(() => expect(closeWorkspace).toHaveBeenCalledWith({ discardUnsavedChanges: true }));
  });

  it('keeps the start of a regimen that is not changed', async () => {
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000')]);
    await openUpdate();

    expect(screen.getByLabelText('Date started')).toHaveValue(shown('2026-06-10'));
  });

  it('needs a reason to stop, and saves the stop with the prescription start, stop date and reason', async () => {
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000')]);
    await openUpdate();

    await userEvent.click(screen.getByLabelText('Stop this prophylaxis'));
    const stop = screen.getByRole('button', { name: 'Stop prophylaxis' });
    expect(stop).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText('Reason stopped'), 'eaf16fa9-03d7-5846-94c3-b02805889ed9');
    expect(stop).toBeEnabled();
    await userEvent.click(stop);

    await waitFor(() => expect(posts()).toHaveLength(1));
    const [[, body]] = posts();
    expect(memberValue(body.obs[0], concepts.prescription)).toBe(q28.uuid);
    expect(memberValue(body.obs[0], concepts.dateStarted)).toBe('2026-06-10');
    expect(memberValue(body.obs[0], concepts.dateStopped)).toBe(today);
    expect(memberValue(body.obs[0], concepts.reasonStopped)).toBe('eaf16fa9-03d7-5846-94c3-b02805889ed9');
  });

  it('stops the main prescription with its own regimen and start, whatever the form was changed to first', async () => {
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000')]);
    await openUpdate();

    await userEvent.selectOptions(screen.getByLabelText('Regimen'), q21);
    await userEvent.click(screen.getByLabelText('Stop this prophylaxis'));
    await userEvent.selectOptions(screen.getByLabelText('Reason stopped'), 'eaf16fa9-03d7-5846-94c3-b02805889ed9');
    // Before the changed regimen's start, which is today, but after the stopped prescription's.
    fireEvent.change(screen.getByLabelText('Date stopped'), { target: { value: '2026-07-01' } });
    await userEvent.click(screen.getByRole('button', { name: 'Stop prophylaxis' }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    const [[, body]] = posts();
    expect(memberValue(body.obs[0], concepts.prescription)).toBe(q28.uuid);
    expect(memberValue(body.obs[0], concepts.dateStarted)).toBe('2026-06-10');
    expect(memberValue(body.obs[0], concepts.dateStopped)).toBe('2026-07-01');
  });

  it("changes today's record in place, and says so, because ACT Core keeps the first record of a day", async () => {
    serve([prescribed('todays', `${today}T08:00:00.000+0000`, today)]);
    await openUpdate();

    expect(screen.getByText('Recorded today')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Regimen'), q21);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    const [[url, body]] = posts();
    expect(url).toBe(`${restBaseUrl}/encounter/todays`);
    expect(body.obs.filter((one) => one.voided).map((one) => one.uuid)).toEqual([
      'todays-group',
      'm1',
      'm2',
      'todays-duration',
    ]);
  });

  it("starts a changed regimen on the server's today, and allows no later day, when the browser is a day behind", async () => {
    // 21:30Z is 13 Dec in a UTC browser and 00:30 on 14 Dec at the clinic.
    vi.setSystemTime(new Date('2026-12-13T21:30:00.000Z'));
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000')], '2026-12-14T00:30:00.000+03:00');
    await openUpdate();

    await userEvent.selectOptions(screen.getByLabelText('Regimen'), q21);
    expect(screen.getByLabelText('Date started')).toHaveValue('14/12/2026');
    expect(picker('update-prophylaxis-started').maxDate).toBe('2026-12-14');
    await userEvent.click(screen.getByLabelText('Stop this prophylaxis'));
    expect(screen.getByLabelText('Date stopped')).toHaveValue('14/12/2026');
    expect(picker('update-prophylaxis-stopped').maxDate).toBe('2026-12-14');
    expect(picker('update-prophylaxis-stopped').minDate).toBe('2026-06-10');
    await userEvent.click(screen.getByLabelText('Stop this prophylaxis'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    const [[url, body]] = posts();
    expect(url).toBe(`${restBaseUrl}/encounter`);
    expect(memberValue(body.obs[0], concepts.dateStarted)).toBe('2026-12-14');
  });

  it("refuses a start or a stop after the server's today when the browser is a day ahead", async () => {
    // 01:00Z is 15 Dec in a UTC browser and 23:00 on 14 Dec at the server.
    vi.setSystemTime(new Date('2026-12-15T01:00:00.000Z'));
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000')], '2026-12-14T23:00:00.000-02:00');
    await openUpdate();
    const save = screen.getByRole('button', { name: 'Save' });

    await userEvent.selectOptions(screen.getByLabelText('Regimen'), q21);
    fireEvent.change(screen.getByLabelText('Date started'), { target: { value: '2026-12-15' } });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Date started'), { target: { value: '2026-12-14' } });
    expect(save).toBeEnabled();

    await userEvent.click(screen.getByLabelText('Stop this prophylaxis'));
    await userEvent.selectOptions(screen.getByLabelText('Reason stopped'), 'eaf16fa9-03d7-5846-94c3-b02805889ed9');
    const stop = screen.getByRole('button', { name: 'Stop prophylaxis' });
    fireEvent.change(screen.getByLabelText('Date stopped'), { target: { value: '2026-12-15' } });
    expect(stop).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Date stopped'), { target: { value: '2026-12-14' } });
    expect(stop).toBeEnabled();
  });

  it("keeps a start already recorded after the server's today, and asks for it corrected before a stop", async () => {
    vi.setSystemTime(new Date('2026-12-16T08:00:00.000Z'));
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000', '2026-12-20')], '2026-12-16T11:00:00.000+03:00');
    await openUpdate();
    const save = screen.getByRole('button', { name: 'Save' });

    await userEvent.selectOptions(screen.getByLabelText('Duration'), config.prophylaxisUpdate.durations[0].uuid);
    expect(save).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Date started'), { target: { value: '2026-12-21' } });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Date started'), { target: { value: '2026-12-20' } });
    expect(save).toBeEnabled();

    await userEvent.click(screen.getByLabelText('Stop this prophylaxis'));
    expect(screen.getByText('This prophylaxis starts after today')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Reason stopped'), 'eaf16fa9-03d7-5846-94c3-b02805889ed9');
    expect(screen.getByRole('button', { name: 'Stop prophylaxis' })).toBeDisabled();
    await userEvent.click(screen.getByLabelText('Stop this prophylaxis'));
    expect(screen.queryByText('This prophylaxis starts after today')).not.toBeInTheDocument();

    await userEvent.click(save);
    await waitFor(() => expect(posts()).toHaveLength(1));
    const [[, body]] = posts();
    expect(memberValue(body.obs[0], concepts.dateStarted)).toBe('2026-12-20');
    expect(body.obs.find((one) => one.concept === concepts.duration)?.value).toBe(
      config.prophylaxisUpdate.durations[0].uuid,
    );
  });

  it("edits in place the update recorded on the server's today when the browser is still on the day before", async () => {
    vi.setSystemTime(new Date('2026-12-13T21:30:00.000Z'));
    serve([prescribed('todays', '2026-12-14T00:20:00.000+0300', '2026-12-14')], '2026-12-14T00:30:00.000+03:00');
    await openUpdate();

    expect(screen.getByText('Recorded today')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Regimen'), q21);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0][0]).toBe(`${restBaseUrl}/encounter/todays`);
  });

  it("saves a new record, on the days it showed, when the server's midnight passes before the save", async () => {
    vi.setSystemTime(new Date('2026-12-14T20:55:00.000Z'));
    serve([prescribed('todays', '2026-12-14T09:00:00.000+0300', '2026-06-10')], '2026-12-14T23:55:00.000+03:00');
    await openUpdate();
    expect(screen.getByText('Recorded today')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Regimen'), q21);
    expect(screen.getByLabelText('Date started')).toHaveValue('14/12/2026');

    vi.setSystemTime(new Date('2026-12-14T21:05:00.000Z'));
    serverNow = '2026-12-15T00:05:00.000+03:00';
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(posts()).toHaveLength(1));
    const [[url, body]] = posts();
    expect(url).toBe(`${restBaseUrl}/encounter`);
    expect(memberValue(body.obs[0], concepts.dateStarted)).toBe('2026-12-14');
  });

  it("follows the server's today, read again while the form is open, until a date is picked", async () => {
    vi.setSystemTime(new Date('2026-12-14T20:55:00.000Z'));
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000')], '2026-12-14T23:55:00.000+03:00');
    await openUpdate();
    await userEvent.selectOptions(screen.getByLabelText('Regimen'), q21);
    expect(screen.getByLabelText('Date started')).toHaveValue('14/12/2026');

    serverNow = '2026-12-15T00:05:00.000+03:00';
    await act(() => refetch());

    await waitFor(() => expect(screen.getByLabelText('Date started')).toHaveValue('15/12/2026'));
    expect(picker('update-prophylaxis-started').maxDate).toBe('2026-12-15');
  });

  it("keeps the form when the server's today cannot be read again while it is open", async () => {
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000')]);
    await openUpdate();
    await userEvent.selectOptions(screen.getByLabelText('Regimen'), q21);

    serverNow = null;
    await act(() => refetch());

    expect(screen.getByLabelText('Regimen')).toHaveValue(q21);
    expect(screen.queryByText('The prophylaxis could not be loaded')).not.toBeInTheDocument();
  });

  it("keeps the days it showed through a retry saved after the server's midnight", async () => {
    vi.setSystemTime(new Date('2026-12-14T20:55:00.000Z'));
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000')], '2026-12-14T23:55:00.000+03:00');
    await openUpdate();
    const serving = vi.mocked(openmrsFetch).getMockImplementation()!;
    let refused = false;
    vi.mocked(openmrsFetch).mockImplementation(((url: string, init?: { method?: string }) => {
      if (init?.method === 'POST' && !refused) {
        refused = true;
        return Promise.reject(new Error('Refused'));
      }
      return serving(url, init as never);
    }) as never);
    await userEvent.selectOptions(screen.getByLabelText('Regimen'), q21);

    serverNow = '2026-12-15T00:05:00.000+03:00';
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(showSnackbar).toHaveBeenCalledWith(expect.objectContaining({ kind: 'error' })));
    expect(screen.getByLabelText('Date started')).toHaveValue('14/12/2026');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(memberValue(posts()[1][1].obs[0], concepts.dateStarted)).toBe('2026-12-14');
  });

  it("keeps the stop date it showed through a retry saved after the server's midnight", async () => {
    vi.setSystemTime(new Date('2026-12-14T20:55:00.000Z'));
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000')], '2026-12-14T23:55:00.000+03:00');
    await openUpdate();
    const serving = vi.mocked(openmrsFetch).getMockImplementation()!;
    let refused = false;
    vi.mocked(openmrsFetch).mockImplementation(((url: string, init?: { method?: string }) => {
      if (init?.method === 'POST' && !refused) {
        refused = true;
        return Promise.reject(new Error('Refused'));
      }
      return serving(url, init as never);
    }) as never);
    await userEvent.click(screen.getByLabelText('Stop this prophylaxis'));
    await userEvent.selectOptions(screen.getByLabelText('Reason stopped'), 'eaf16fa9-03d7-5846-94c3-b02805889ed9');

    serverNow = '2026-12-15T00:05:00.000+03:00';
    await userEvent.click(screen.getByRole('button', { name: 'Stop prophylaxis' }));
    await waitFor(() => expect(showSnackbar).toHaveBeenCalledWith(expect.objectContaining({ kind: 'error' })));
    await userEvent.click(screen.getByRole('button', { name: 'Stop prophylaxis' }));

    await waitFor(() => expect(posts()).toHaveLength(2));
    expect(memberValue(posts()[1][1].obs[0], concepts.dateStopped)).toBe('2026-12-14');
  });

  it("saves nothing when the server's today cannot be read at save", async () => {
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000')]);
    await openUpdate();
    await userEvent.selectOptions(screen.getByLabelText('Regimen'), q21);

    serverNow = null;
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(showSnackbar).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'error', title: 'The prophylaxis could not be updated' }),
      ),
    );
    expect(posts()).toHaveLength(0);
    expect(closeWorkspace).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Regimen')).toHaveValue(q21);
  });

  it("offers no form, and says why, when the server's today cannot be read", async () => {
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000')], null);
    renderUpdate();

    expect(await screen.findByText('The prophylaxis could not be loaded')).toBeInTheDocument();
    expect(screen.queryByLabelText('Regimen')).not.toBeInTheDocument();
  });

  it('offers no form, and says why, when the prescriptions cannot be read', async () => {
    serve([]);
    const serving = vi.mocked(openmrsFetch).getMockImplementation()!;
    vi.mocked(openmrsFetch).mockImplementation(((url: string, init?: object) =>
      String(url).includes('encounterType:(uuid),obs:(')
        ? Promise.reject(new Error('Forbidden'))
        : serving(url, init as never)) as never);
    renderUpdate();

    expect(await screen.findByText('The prophylaxis could not be loaded')).toBeInTheDocument();
    expect(screen.queryByText('No prescription')).not.toBeInTheDocument();
  });

  it('offers a patient with no prescription a first one, and no stop', async () => {
    serve([]);
    await openUpdate();

    expect(screen.getByTestId('current-prescription')).toHaveTextContent('No prescription');
    expect(screen.queryByLabelText('Stop this prophylaxis')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText('Regimen'), q21);
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('keeps the workspace open and says why when the save is refused', async () => {
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000')]);
    await openUpdate();
    const serving = vi.mocked(openmrsFetch).getMockImplementation()!;
    vi.mocked(openmrsFetch).mockImplementation(((url: string, init?: { method?: string }) =>
      init?.method === 'POST'
        ? Promise.reject(new Error('Privileges required'))
        : serving(url, init as never)) as never);

    await userEvent.selectOptions(screen.getByLabelText('Regimen'), q21);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(showSnackbar).toHaveBeenCalledWith(expect.objectContaining({ kind: 'error' })));
    expect(screen.getByTestId('current-prescription')).toBeInTheDocument();
    expect(closeWorkspace).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(closeWorkspace).toHaveBeenCalledWith();
  });

  it('starts the form over from the prescription when another workspace changes it while this one is open', async () => {
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000')]);
    await openUpdate();
    await userEvent.selectOptions(screen.getByLabelText('Regimen'), q21);

    serve([
      prescribed('earlier', '2026-06-10T09:00:00.000+0000'),
      prescribed('later', '2026-07-10T09:00:00.000+0000', '2026-07-10'),
    ]);
    await act(() => refetch());

    await waitFor(() => expect(screen.getByLabelText('Regimen')).toHaveValue(q28.uuid));
    expect(screen.getByLabelText('Date started')).toHaveValue(shown('2026-07-10'));
  });

  it('flags unsaved changes once the form is edited, so closing the workspace asks first', async () => {
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000')]);
    await openUpdate();
    const unsaved = () => vi.mocked(Workspace2).mock.lastCall![0].hasUnsavedChanges;

    expect(unsaved()).toBe(false);
    await userEvent.selectOptions(screen.getByLabelText('Regimen'), q21);
    expect(unsaved()).toBe(true);
    await userEvent.selectOptions(screen.getByLabelText('Regimen'), q28.uuid);
    expect(unsaved()).toBe(false);
  });
});

describe('UpdateProphylaxis', () => {
  beforeEach(async () => {
    await signInWith(['Add Encounters']);
    vi.mocked(launchWorkspace2).mockClear();
  });

  it('opens the workspace, which takes the patient from the chart, once the prescription has loaded', async () => {
    serve([prescribed('earlier', '2026-06-10T09:00:00.000+0000')]);
    render(
      <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
        <UpdateProphylaxis patientUuid="winnie" />
      </SWRConfig>,
    );
    const button = await screen.findByRole('button', { name: /Update prophylaxis/ });
    await waitFor(() => expect(button).toBeEnabled());

    await userEvent.click(button);

    expect(launchWorkspace2).toHaveBeenCalledWith('act-update-prophylaxis-workspace');
  });
});
