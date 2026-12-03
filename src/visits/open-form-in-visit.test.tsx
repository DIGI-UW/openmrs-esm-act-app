import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  createGlobalStore,
  getDefaultsFromConfigSchema,
  launchWorkspace2,
  openmrsFetch,
  saveVisit,
  showSnackbar,
  useConfig,
  useSession,
  useVisit,
} from '@openmrs/esm-framework';
import { type Config, configSchema } from '../config-schema';
import { focusFormQuestion } from '../flag-gaps/focus-question';
import { forgetOpenedForms, useOpenFormInVisit, visitWaitMs } from './open-form-in-visit';

vi.mock('../flag-gaps/focus-question', () => ({ focusFormQuestion: vi.fn() }));

const bpgForm = { uuid: '0119d2e6-e2e1-391c-9b88-d59a10b0780d', name: 'RHD BPG Delivery', display: 'RHD BPG Delivery' };
const newVisit = { uuid: 'new-visit', visitType: { display: 'RHD Clinic Visit' } };
const patientInformation = {
  uuid: 'a6646c51-130d-3b59-a442-959bea93487d',
  name: 'RHD Patient Information',
  display: 'RHD Patient Information',
  encounterType: { uuid: 'ffdc883f-f99f-496a-83f9-2c3c581e1af0' },
};

/** The server: the Patient Information form, and these saved encounters of its type. */
function patientInformationWith(encounters: Array<{ uuid: string; encounterDatetime: string }>) {
  vi.mocked(openmrsFetch).mockImplementation((async (url: string) =>
    url.includes('/encounter?')
      ? { data: { results: encounters } }
      : {
          data: url.includes('/form/') && url.includes(patientInformation.uuid) ? patientInformation : bpgForm,
        }) as never);
}

let chart: ReturnType<typeof createGlobalStore<Record<string, unknown>>>;
const mutateVisit = vi.fn();

function openedForms() {
  return vi.mocked(launchWorkspace2).mock.calls.filter(([name]) => name === 'patient-form-entry-workspace');
}

describe('useOpenFormInVisit', () => {
  beforeEach(() => {
    forgetOpenedForms();
    vi.mocked(useConfig<Config>).mockReturnValue(getDefaultsFromConfigSchema(configSchema) as Config);
    vi.mocked(useSession).mockReturnValue({ sessionLocation: { uuid: 'clinic' } } as never);
    vi.mocked(openmrsFetch).mockResolvedValue({ data: bpgForm } as never);
    vi.mocked(saveVisit).mockResolvedValue({ data: newVisit } as never);
    vi.mocked(useVisit).mockReturnValue({ activeVisit: null, isLoading: false, mutate: mutateVisit } as never);
    chart = createGlobalStore('patient-chart-global-store', {
      patientUuid: 'winnie',
      activeVisit: null,
      workspaceGroupVisitUuid: 'old-visit',
    });
  });

  it('opens the form at once in the visit the chart already has', async () => {
    chart.setState({ patientUuid: 'winnie', activeVisit: { uuid: 'old-visit', patient: { uuid: 'winnie' } } });
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    await act(() => result.current.open(bpgForm.uuid));

    expect(saveVisit).not.toHaveBeenCalled();
    expect(openedForms()).toEqual([
      [
        'patient-form-entry-workspace',
        expect.objectContaining({
          form: bpgForm,
          encounterUuid: '',
          workspaceTitle: 'RHD BPG Delivery',
          additionalProps: expect.objectContaining({ mode: 'enter', openClinicalFormsWorkspaceOnFormClose: false }),
        }),
      ],
    ]);
  });

  it("edits the patient's latest Patient Information, without starting a visit, rather than adding a second", async () => {
    patientInformationWith([
      { uuid: 'older', encounterDatetime: '2026-03-01T09:00:00.000+0300' },
      { uuid: 'latest', encounterDatetime: '2026-09-15T09:00:00.000+0300' },
      { uuid: 'middle', encounterDatetime: '2026-06-01T09:00:00.000+0300' },
    ]);
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    await act(() => result.current.open(patientInformation.uuid));

    expect(saveVisit).not.toHaveBeenCalled();
    expect(vi.mocked(openmrsFetch).mock.calls.map(([url]) => url)).toContainEqual(
      expect.stringContaining('/encounter?patient=winnie&encounterType=ffdc883f-f99f-496a-83f9-2c3c581e1af0'),
    );
    expect(openedForms()).toEqual([
      [
        'patient-form-entry-workspace',
        expect.objectContaining({
          form: patientInformation,
          encounterUuid: 'latest',
          additionalProps: expect.objectContaining({ mode: 'edit' }),
        }),
      ],
    ]);
  });

  it('edits the saved record it is given, without starting a visit', async () => {
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    await act(() => result.current.open(bpgForm.uuid, undefined, 'saved-delivery'));

    expect(saveVisit).not.toHaveBeenCalled();
    expect(openedForms()).toEqual([
      [
        'patient-form-entry-workspace',
        expect.objectContaining({
          form: bpgForm,
          encounterUuid: 'saved-delivery',
          additionalProps: expect.objectContaining({ mode: 'edit' }),
        }),
      ],
    ]);
  });

  it('launches the same props when a form is opened again, so the open form is left as it is', async () => {
    chart.setState({ patientUuid: 'winnie', activeVisit: { uuid: 'old-visit', patient: { uuid: 'winnie' } } });
    const { result, rerender } = renderHook(() => useOpenFormInVisit('winnie'));

    await act(() => result.current.open(bpgForm.uuid));
    rerender();
    await act(() => result.current.open(bpgForm.uuid));
    await act(() => result.current.open(bpgForm.uuid, undefined, 'saved-delivery'));
    rerender();
    await act(() => result.current.open(bpgForm.uuid, undefined, 'saved-delivery'));

    const [enter, enterAgain, edit, editAgain] = openedForms().map(([, props]) => props as Record<string, unknown>);
    for (const [first, second] of [
      [enter, enterAgain],
      [edit, editAgain],
    ]) {
      for (const key of Object.keys(first)) {
        expect(second[key]).toBe(first[key]);
      }
    }
  });

  it('launches the same form when a form is opened again from another card, or after its card remounts', async () => {
    chart.setState({ patientUuid: 'winnie', activeVisit: { uuid: 'old-visit', patient: { uuid: 'winnie' } } });
    vi.mocked(openmrsFetch).mockImplementation((async () => ({ data: { ...bpgForm } })) as never);
    const { result: card, unmount } = renderHook(() => useOpenFormInVisit('winnie'));
    await act(() => card.current.open(bpgForm.uuid));
    unmount();
    const { result: otherCard } = renderHook(() => useOpenFormInVisit('winnie'));

    await act(() => otherCard.current.open(bpgForm.uuid));

    const [opened, openedAgain] = openedForms().map(([, props]) => props as Record<string, unknown>);
    expect(openedAgain.form).toBe(opened.form);
  });

  it('starts Patient Information afresh, in a visit, for a patient who has none', async () => {
    patientInformationWith([]);
    chart.setState({ patientUuid: 'winnie', activeVisit: { uuid: 'old-visit', patient: { uuid: 'winnie' } } });
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    await act(() => result.current.open(patientInformation.uuid));

    expect(openedForms()).toEqual([
      [
        'patient-form-entry-workspace',
        expect.objectContaining({ encounterUuid: '', additionalProps: expect.objectContaining({ mode: 'enter' }) }),
      ],
    ]);
  });

  it('looks up no saved encounter for a form that is filled in at every visit', async () => {
    chart.setState({ patientUuid: 'winnie', activeVisit: { uuid: 'old-visit', patient: { uuid: 'winnie' } } });
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    await act(() => result.current.open(bpgForm.uuid));

    expect(vi.mocked(openmrsFetch).mock.calls.some(([url]) => String(url).includes('/encounter?'))).toBe(false);
  });

  it('opens the form through the launcher given, as a child of a workspace that shares the window', async () => {
    chart.setState({ patientUuid: 'winnie', activeVisit: { uuid: 'old-visit', patient: { uuid: 'winnie' } } });
    const launchChildWorkspace = vi.fn();
    const { result } = renderHook(() => useOpenFormInVisit('winnie', launchChildWorkspace));

    await act(() => result.current.open(bpgForm.uuid));

    expect(openedForms()).toEqual([]);
    expect(launchChildWorkspace).toHaveBeenCalledWith(
      'patient-form-entry-workspace',
      expect.objectContaining({ form: bpgForm, encounterUuid: '' }),
    );
  });

  it('opens a saved record for editing through the launcher given', async () => {
    const launchChildWorkspace = vi.fn();
    const { result } = renderHook(() => useOpenFormInVisit('winnie', launchChildWorkspace));

    await act(() => result.current.open(bpgForm.uuid, undefined, 'saved-delivery'));

    expect(openedForms()).toEqual([]);
    expect(launchChildWorkspace).toHaveBeenCalledWith(
      'patient-form-entry-workspace',
      expect.objectContaining({
        form: bpgForm,
        encounterUuid: 'saved-delivery',
        additionalProps: expect.objectContaining({ mode: 'edit' }),
      }),
    );
  });

  it('scrolls the opened form to the question for a concept when given one', async () => {
    chart.setState({ patientUuid: 'winnie', activeVisit: { uuid: 'old-visit', patient: { uuid: 'winnie' } } });
    vi.mocked(focusFormQuestion).mockResolvedValue(undefined);
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    await act(() => result.current.open(bpgForm.uuid, 'injection-date-uuid'));

    expect(openedForms()).toHaveLength(1);
    expect(focusFormQuestion).toHaveBeenCalledWith(bpgForm, 'injection-date-uuid');
  });

  it('leaves the form at the top when no concept is given', async () => {
    chart.setState({ patientUuid: 'winnie', activeVisit: { uuid: 'old-visit', patient: { uuid: 'winnie' } } });
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    await act(() => result.current.open(bpgForm.uuid));

    expect(focusFormQuestion).not.toHaveBeenCalled();
  });

  it('starts a visit for a patient with none, then opens the form once the chart has relaunched with it', async () => {
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    let opening: Promise<void>;
    act(() => {
      opening = result.current.open(bpgForm.uuid);
    });
    await vi.waitFor(() => expect(saveVisit).toHaveBeenCalled());

    expect(vi.mocked(saveVisit).mock.calls[0][0]).toEqual({
      patient: 'winnie',
      visitType: 'bf86d5a7-9511-5c11-acb1-8f8718775cd5',
      location: 'clinic',
      startDatetime: null,
    });
    await vi.waitFor(() => expect(mutateVisit).toHaveBeenCalled());
    expect(showSnackbar).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'success',
        title: 'RHD Clinic Visit started',
        subtitle: 'Started automatically so the form can be saved',
      }),
    );
    expect(openedForms()).toEqual([]);

    // The visit reaching the store is not enough: the workspace group must have relaunched with it.
    act(() => chart.setState({ activeVisit: { ...newVisit, patient: { uuid: 'winnie' } } }));
    act(() => chart.setState({ workspaceGroupVisitUuid: 'old-visit' }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(openedForms()).toEqual([]);

    act(() => chart.setState({ workspaceGroupVisitUuid: 'new-visit' }));
    await act(() => opening);

    expect(openedForms()).toHaveLength(1);
  });

  it('opens the form as a new workspace after starting a visit, as the chart has closed the launcher’s workspace', async () => {
    const launchChildWorkspace = vi.fn();
    const { result } = renderHook(() => useOpenFormInVisit('winnie', launchChildWorkspace));

    let opening: Promise<void>;
    act(() => {
      opening = result.current.open(bpgForm.uuid);
    });
    await vi.waitFor(() => expect(mutateVisit).toHaveBeenCalled());
    act(() => chart.setState({ workspaceGroupVisitUuid: 'new-visit' }));
    await act(() => opening);

    expect(launchChildWorkspace).not.toHaveBeenCalled();
    expect(openedForms()).toHaveLength(1);
  });

  it('starts a visit when the chart holds another patient’s visit', async () => {
    chart.setState({
      patientUuid: 'someone-else',
      activeVisit: { uuid: 'their-visit', patient: { uuid: 'someone-else' } },
    });
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    act(() => {
      result.current.open(bpgForm.uuid);
    });

    await vi.waitFor(() => expect(saveVisit).toHaveBeenCalled());
  });

  it('starts a visit when the chart has the patient but still holds the previous patient’s visit', async () => {
    chart.setState({ patientUuid: 'winnie', activeVisit: { uuid: 'their-visit', patient: { uuid: 'someone-else' } } });
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    act(() => {
      result.current.open(bpgForm.uuid);
    });

    await vi.waitFor(() => expect(saveVisit).toHaveBeenCalled());
  });

  it('opens no form, and says so, when the chart has not taken the new visit in time', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = renderHook(() => useOpenFormInVisit('winnie'));
      let opening: Promise<void>;
      act(() => {
        opening = result.current.open(bpgForm.uuid);
      });
      await vi.waitFor(() => expect(mutateVisit).toHaveBeenCalled());

      await act(() => vi.advanceTimersByTimeAsync(visitWaitMs));
      await act(() => opening);

      expect(openedForms()).toEqual([]);
      expect(showSnackbar).toHaveBeenLastCalledWith(
        expect.objectContaining({
          kind: 'error',
          subtitle: 'The visit has started. Open the form from Clinical forms.',
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens no form when the visit cannot be started', async () => {
    vi.mocked(saveVisit).mockRejectedValue(new Error('Visit location required'));
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    await act(() => result.current.open(bpgForm.uuid));

    expect(openedForms()).toEqual([]);
    expect(showSnackbar).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'error', subtitle: 'Visit location required' }),
    );
  });

  it('opens at once when the chart has not yet taken the visit useVisit found', async () => {
    vi.mocked(useVisit).mockReturnValue({
      activeVisit: { uuid: 'visit' },
      isLoading: false,
      mutate: mutateVisit,
    } as never);
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    await act(() => result.current.open(bpgForm.uuid));

    expect(saveVisit).not.toHaveBeenCalled();
    expect(openedForms()).toHaveLength(1);
  });

  it('starts one visit for two quick clicks', async () => {
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    act(() => {
      result.current.open(bpgForm.uuid);
      result.current.open('ba29e982-ce18-302a-9fc4-d4b2c3983465');
    });
    await vi.waitFor(() => expect(saveVisit).toHaveBeenCalled());
    expect(result.current.isOpening).toBe(true);
    act(() => chart.setState({ workspaceGroupVisitUuid: 'new-visit' }));
    await vi.waitFor(() => expect(result.current.isOpening).toBe(false));

    expect(saveVisit).toHaveBeenCalledTimes(1);
    expect(openedForms()).toHaveLength(1);
  });

  it('asks for a form once, however often it is opened', async () => {
    chart.setState({ patientUuid: 'winnie', activeVisit: { uuid: 'old-visit', patient: { uuid: 'winnie' } } });
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    await act(() => result.current.open(bpgForm.uuid));
    await act(() => result.current.open(bpgForm.uuid));

    expect(openmrsFetch).toHaveBeenCalledTimes(1);
    expect(openedForms()[1][1]).toEqual(openedForms()[0][1]);
  });

  it('says plainly when the user may not start a visit', async () => {
    vi.mocked(saveVisit).mockRejectedValue(
      Object.assign(new Error('Server responded with 403'), { response: { status: 403 } }),
    );
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    await act(() => result.current.open(bpgForm.uuid));

    expect(showSnackbar).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'error', subtitle: 'You may not start a visit for this patient.' }),
    );
  });

  it('counts as opening while it is still finding out whether the patient has a visit', () => {
    vi.mocked(useVisit).mockReturnValue({ activeVisit: null, isLoading: true, mutate: mutateVisit } as never);

    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    expect(result.current.isOpening).toBe(true);
  });

  it('asks for a form again after asking for it failed', async () => {
    chart.setState({ patientUuid: 'winnie', activeVisit: { uuid: 'old-visit', patient: { uuid: 'winnie' } } });
    vi.mocked(openmrsFetch).mockRejectedValueOnce(new Error('Network down'));
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    await act(() => result.current.open(bpgForm.uuid));
    await act(() => result.current.open(bpgForm.uuid));

    expect(openmrsFetch).toHaveBeenCalledTimes(2);
    expect(openedForms()).toHaveLength(1);
  });

  it('starts no visit when the form cannot be fetched', async () => {
    vi.mocked(openmrsFetch).mockRejectedValueOnce(new Error('Network down'));
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    await act(() => result.current.open(bpgForm.uuid));

    expect(saveVisit).not.toHaveBeenCalled();
    expect(openedForms()).toEqual([]);
    expect(showSnackbar).toHaveBeenCalledWith(expect.objectContaining({ kind: 'error', subtitle: 'Network down' }));
  });

  it('opens the form when the chart has taken the new visit before the hook starts waiting', async () => {
    vi.mocked(saveVisit).mockImplementation((async () => {
      chart.setState({
        activeVisit: { ...newVisit, patient: { uuid: 'winnie' } },
        workspaceGroupVisitUuid: 'new-visit',
      });
      return { data: newVisit };
    }) as never);
    const { result } = renderHook(() => useOpenFormInVisit('winnie'));

    await act(() => result.current.open(bpgForm.uuid));

    expect(openedForms()).toHaveLength(1);
  });
});
