/**
 * One page of rows as the REST module serves it: the rows from the request's startIndex, and while rows remain a
 * next link on the backend's own origin under /openmrs, which openmrsFetchAll follows.
 */
export function pagedResponse<T>(url: string, rows: Array<T>, size: number) {
  const next = new URL(url.startsWith('/openmrs/') ? url : `/openmrs${url}`, 'http://backend:8080');
  const start = Number(next.searchParams.get('startIndex') ?? 0);
  next.searchParams.set('startIndex', String(start + size));
  return {
    results: rows.slice(start, start + size),
    ...(start + size < rows.length ? { links: [{ rel: 'next', uri: next.toString() }] } : {}),
  };
}
