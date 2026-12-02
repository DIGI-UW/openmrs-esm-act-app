import { describe, expect, it } from 'vitest';
import routeFile from '../routes.json';

const routes = routeFile as unknown as {
  workspaceWindows2: Array<{ name: string; group: string }>;
  workspaces2: Array<{ name: string; component: string; window: string }>;
};

const windows: Array<[workspace: string, window: string, component: string]> = [
  ['act-inr-form-entry-workspace', 'act-inr-form-entry', '@openmrs/esm-patient-forms-app#patientFormEntryWorkspace'],
];

describe('the INR windows in routes.json', () => {
  it.each(windows)('opens %s in the window %s of the patient chart group, by %s', (workspace, window, component) => {
    const found = routes.workspaces2.find((candidate) => candidate.name === workspace);

    expect(found).toMatchObject({ window, component });
    expect(routes.workspaceWindows2.find((candidate) => candidate.name === window)?.group).toBe('patient-chart');
  });
});
