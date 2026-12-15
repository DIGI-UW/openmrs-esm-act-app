import React from 'react';
import dayjs from 'dayjs';
import { CalendarIcon, formatDate, LocationIcon, useSession } from '@openmrs/esm-framework';
import { useServerToday } from '../server-now';
import styles from './session-location-and-date.scss';

/** The session location and the server's today, on the right of every ACT page header. */
export function SessionLocationAndDate() {
  const { sessionLocation } = useSession();
  const { today } = useServerToday();
  return (
    <div className={styles.headerMeta}>
      {sessionLocation?.display && (
        <span className={styles.metaItem}>
          <LocationIcon size={16} />
          {sessionLocation.display}
        </span>
      )}
      <span className={styles.metaItem}>
        <CalendarIcon size={16} />
        {formatDate(dayjs(today).toDate(), { time: false, noToday: true })}
      </span>
    </div>
  );
}
