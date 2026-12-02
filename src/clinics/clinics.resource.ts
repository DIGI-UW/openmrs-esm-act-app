import { useMemo } from 'react';
import { openmrsFetch, restBaseUrl, useOpenmrsFetchAll } from '@openmrs/esm-framework';
import { type Config } from '../config-schema';

interface Location {
  uuid: string;
  name: string;
  description: string | null;
  retired: boolean;
  tags: Array<{ uuid: string; display: string }>;
  parentLocation: { uuid: string; display: string } | null;
}

export interface Clinic extends Location {
  type: string;
  level: string;
}

export interface ClinicForm {
  name: string;
  type: string;
  level: string;
  parent: string;
  enabled: boolean;
}

type Levels = Config['clinics']['levels'];

// A tag search drops retired locations even with includeAll, so every location is read.
const locationsUrl = `${restBaseUrl}/location?includeAll=true&v=custom:(uuid,name,description,retired,tags:(uuid,display),parentLocation:(uuid,display))`;

/** A clinic's type is the first part of its description, as the distro seeds it and saveClinic writes it. */
export function useClinics(levels: Levels) {
  const { data, error, isLoading, mutate } = useOpenmrsFetchAll<Location>(locationsUrl);
  const clinics = useMemo(
    () =>
      (data ?? [])
        .map((location): Clinic | null => {
          const level = levels.find(({ tag }) => location.tags.some(({ display }) => display === tag))?.level;
          return level ? { ...location, level, type: location.description?.split(', ')[0] ?? '' } : null;
        })
        .filter(Boolean)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [data, levels],
  );
  return { clinics, error, isLoading, mutate };
}

/** Every location tag's uuid by its name, as a location is saved with its tags' uuids. */
export function useLocationTags() {
  const url = `${restBaseUrl}/locationtag?v=custom:(uuid,display)`;
  const { data, error } = useOpenmrsFetchAll<{ uuid: string; display: string }>(url);
  const tagUuids = useMemo(
    () => (data ? Object.fromEntries(data.map(({ uuid, display }) => [display, uuid])) : undefined),
    [data],
  );
  return { tagUuids, error };
}

/** Configured location tags the server does not have; OpenMRS answers a save naming one with a server error. */
export class MissingLocationTags extends Error {
  constructor(readonly tags: Array<string>) {
    super(`No location tag named ${tags.join(', ')}`);
  }
}

/**
 * Creates a clinic, or saves the one given: its level tag replaces the old one and its other tags are kept, a new
 * clinic getting the working tags; then enables or disables it if that changed.
 */
export async function saveClinic(
  form: ClinicForm,
  { levels, newClinicTags }: Config['clinics'],
  tagUuids: Record<string, string>,
  existing?: Clinic,
) {
  const levelTags = levels.map(({ tag }) => tag);
  const named = [levels.find(({ level }) => level === form.level).tag, ...(existing ? [] : newClinicTags)];
  const missing = named.filter((tag) => !tagUuids[tag]);
  if (missing.length) {
    throw new MissingLocationTags(missing);
  }
  const kept = (existing?.tags ?? []).filter(({ display }) => !levelTags.includes(display)).map(({ uuid }) => uuid);
  const url = `${restBaseUrl}/location${existing ? `/${existing.uuid}` : ''}`;
  const { data } = await openmrsFetch<{ uuid: string }>(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: {
      name: form.name.trim(),
      description: `${form.type}, ${form.level} level`,
      tags: [...named.map((tag) => tagUuids[tag]), ...kept],
      parentLocation: form.parent || null,
    },
  });
  const uuid = existing?.uuid ?? data.uuid;
  if (existing && existing.retired === form.enabled) {
    await openmrsFetch(
      form.enabled
        ? `${restBaseUrl}/location/${uuid}`
        : `${restBaseUrl}/location/${uuid}?reason=Disabled+on+ACT+Clinics`,
      form.enabled
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: { retired: false } }
        : { method: 'DELETE' },
    );
  }
  return uuid;
}
