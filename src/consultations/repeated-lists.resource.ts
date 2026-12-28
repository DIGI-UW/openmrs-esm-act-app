import { parseDate } from '@openmrs/esm-framework';
import { type Config } from '../config-schema';
import { answersIn, answerText, type ChartEncounter, clinicianDate, newestFirst } from './consultations.resource';

type Concepts = Config['consultations']['concepts'];

const answerUuid = (value: unknown) =>
  typeof value === 'object' && value !== null ? String((value as { uuid?: string }).uuid ?? '') : '';

const time = (date: string) => parseDate(date).getTime();

export interface ListedItem {
  key: string;
  name: string;
  added: string;
  /** The latest consultation that records the item, which Edit reopens. */
  encounterUuid: string;
  /** That consultation's date, which Edit names, as only that consultation changes. */
  encounterDate: string;
}

/**
 * One of the consultation's repeated lists, each item once, newest first.
 * An item's date is the earliest Date Added recorded, else the first consultation that recorded it.
 */
export function toListedItems(encounters: Array<ChartEncounter>, concepts: Concepts, list: string): Array<ListedItem> {
  const byKey = new Map<string, { name: string; recorded: string; consulted: string; latest: ChartEncounter }>();
  const newer = newestFirst(concepts.date);
  for (const encounter of encounters) {
    for (const group of answersIn(encounter.obs, list)) {
      const [name] = answersIn(group.groupMembers, list);
      if (!name) {
        continue;
      }
      const key = answerUuid(name.value) || answerText(name.value);
      const [dateAdded] = answersIn(group.groupMembers, concepts.dateAdded);
      const added = dateAdded ? String(dateAdded.value) : '';
      const seen = byKey.get(key) ?? {
        name: answerText(name.value),
        recorded: '',
        consulted: clinicianDate(encounter, concepts.date),
        latest: encounter,
      };
      if (added && (!seen.recorded || time(added) < time(seen.recorded))) {
        seen.recorded = added;
      }
      // Dated by the Date of Consultation Visit, not the day the consultation was saved (AR-273).
      if (time(clinicianDate(encounter, concepts.date)) < time(seen.consulted)) {
        seen.consulted = clinicianDate(encounter, concepts.date);
      }
      // The latest by Date of Consultation Visit, not the last one saved (AR-272).
      if (newer(encounter, seen.latest) < 0) {
        seen.latest = encounter;
      }
      byKey.set(key, seen);
    }
  }
  return [...byKey.entries()]
    .map(([key, one]) => ({
      key,
      name: one.name,
      added: one.recorded || one.consulted,
      encounterUuid: one.latest.uuid,
      encounterDate: clinicianDate(one.latest, concepts.date),
    }))
    .sort((a, b) => time(b.added) - time(a.added));
}
