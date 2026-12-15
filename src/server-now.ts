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
