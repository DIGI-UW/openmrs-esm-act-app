import { useEffect, useRef, useState } from 'react';
import { useDebounce } from '@openmrs/esm-framework';

/** A screen's opening filters, or 'pending' while they are still being worked out. */
export type FilterDefaults<K extends string> = Partial<Record<K, string>> | 'pending';

function fromUrl<K extends string>(keys: ReadonlyArray<K>) {
  const params = new URLSearchParams(window.location.search);
  return Object.fromEntries(keys.map((key) => [key, params.get(key) ?? ''])) as Record<K, string>;
}

/** The keys' values in this query, absent ones as null so that a filter written empty differs from none. */
const keyValues = (keys: ReadonlyArray<string>, search: string) => {
  const params = new URLSearchParams(search);
  return JSON.stringify(keys.map((key) => params.get(key)));
};

const urlHasNone = (keys: ReadonlyArray<string>) => {
  const params = new URLSearchParams(window.location.search);
  return keys.every((key) => !params.has(key));
};

/** The page's URL with these filters, a defaulted one set to All written empty so a reload keeps All. */
export function urlWithFilters<K extends string>(
  keys: ReadonlyArray<K>,
  filters: Record<K, string>,
  defaultedKeys: ReadonlyArray<K>,
) {
  const params = new URLSearchParams(window.location.search);
  keys.forEach((key) => {
    if (filters[key]) {
      params.set(key, filters[key]);
    } else if (defaultedKeys.includes(key)) {
      params.set(key, '');
    } else {
      params.delete(key);
    }
  });
  return `${window.location.pathname}${params.size ? `?${params}` : ''}`;
}

/**
 * A screen's filters, one per key, kept in the page's URL so a view can be bookmarked. A URL with none of the
 * keys opens on the defaults; a defaulted filter set to All is written empty, so a reload keeps All.
 */
export function useUrlFilters<K extends string>(keys: ReadonlyArray<K>, defaults: FilterDefaults<K> = {}) {
  const ready = defaults !== 'pending';
  const withDefaults = (base: Record<K, string>) => (ready ? { ...base, ...defaults } : base);
  const [filters, setFilters] = useState(() => (urlHasNone(keys) ? withDefaults(fromUrl(keys)) : fromUrl(keys)));
  // A ref, not state: applying the defaults must not rerun the URL write.
  const awaitingDefaults = useRef(!ready && urlHasNone(keys));
  const defaultedKeys = ready ? (Object.keys(defaults) as Array<K>) : [];
  // The keys' values in the URL as this hook last read or wrote them.
  const synced = useRef(keyValues(keys, window.location.search));

  // The URL follows the filters a moment after typing stops, as each write reroutes every single-spa app.
  const settled = useDebounce(filters);
  // Declared before the defaults are applied, so the render that brings them still sees them awaited.
  useEffect(() => {
    // Until the defaults are applied, an empty filter cannot tell All from unset, so the URL waits.
    if (!ready || awaitingDefaults.current) {
      return;
    }
    const url = urlWithFilters(keys, settled, defaultedKeys);
    // Set before the write, so the popstate single-spa fires for it finds these keys already synced.
    synced.current = keyValues(keys, url.split('?')[1] ?? '');
    if (url !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(window.history.state, '', url);
    }
    // defaultedKeys is rebuilt each render; ready says when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled, keys, ready]);

  useEffect(() => {
    if (ready && awaitingDefaults.current) {
      awaitingDefaults.current = false;
      setFilters((current) => ({ ...current, ...defaults }));
    }
    // The defaults' contents, not their identity, decide; they settle once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // Following the screen's nav link again resets its URL, and with it the filters.
  useEffect(() => {
    // Writes by this hook or others leave these keys as synced; skipping them keeps an unwritten pick.
    const reread = () => {
      const values = keyValues(keys, window.location.search);
      if (values === synced.current) {
        return;
      }
      synced.current = values;
      setFilters((current) => {
        const next = urlHasNone(keys) ? withDefaults(fromUrl(keys)) : fromUrl(keys);
        return keys.every((key) => current[key] === next[key]) ? current : next;
      });
    };
    window.addEventListener('popstate', reread);
    return () => window.removeEventListener('popstate', reread);
    // withDefaults is rebuilt each render; ready says when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keys, ready]);

  const update = (change: Partial<Record<K, string>>) => setFilters((current) => ({ ...current, ...change }));
  // Pending tells a screen to wait, as a filter picked before the defaults arrive would be overwritten.
  return [filters, update, !ready] as const;
}
