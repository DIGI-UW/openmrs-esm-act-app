import React from 'react';
import { CalendarIcon, formatDate, LocationIcon, useSession } from '@openmrs/esm-framework';
import styles from './session-location-and-date.scss';

/** The session location and today's date, on the right of every ACT page header. */
export function SessionLocationAndDate() {
  const { sessionLocation } = useSession();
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
        {formatDate(new Date(), { time: false, noToday: true })}
      </span>
    </div>
  );
}
