import dayjs from 'dayjs';
import { useState } from 'react';
import useSWR from 'swr';
import { fhirBaseUrl, openmrsFetch } from '@openmrs/esm-framework';

const fetchServerNow = (url: string) =>
  openmrsFetch<{ meta: { lastUpdated: string } }>(url).then((response) => response.data.meta.lastUpdated);

/**
 * The server's present moment, read with a search for the patient, and a way to read it again, which fails when the
 * server cannot be read. The moment is in the server's own zone, the clinic's, which the dates it stores are in, so its
 * first ten characters are the clinic's today whatever the browser's zone or clock. Nothing is read without a patient.
 */
export function useServerNow(patientUuid: string | null) {
  const url = patientUuid ? `${fhirBaseUrl}/Patient?_id=${patientUuid}&_summary=count` : null;
  const { data, error, isLoading, mutate } = useSWR<string, Error>(url, fetchServerNow);
  return {
    now: data,
    readNow: () => mutate(fetchServerNow(url!), { revalidate: false }),
    isLoading,
    error,
  };
}

/**
 * The server's present moment and its today, YYYY-MM-DD, for a page with or without a patient: read with a count of
 * the locations, which every signed-in user may read. Until the server's is read, or if it cannot be, the browser's
 * own; a request dated by it waits for `isLoading` to clear. A failed read is not tried again, so that wait is short.
 */
export function useServerToday() {
  const { data, isLoading } = useSWR<string, Error>(`${fhirBaseUrl}/Location?_summary=count`, fetchServerNow, {
    shouldRetryOnError: false,
  });
  const [browserNow] = useState(() => dayjs().format());
  const now = data ?? browserNow;
  return { now, today: now.slice(0, 10), isLoading };
}
