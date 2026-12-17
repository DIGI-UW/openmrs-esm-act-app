import { useCallback, useState } from 'react';
import dayjs, { type ManipulateType } from 'dayjs';

/**
 * A date column's value as reporting REST sends it: an ISO string, or a Java-style array with a 1-based
 * month. The date is read without its time or offset, so it shows the day the report recorded.
 */
export function parseReportDate(value: unknown): Date | null {
  if (Array.isArray(value) && value.length >= 3) {
    const [year, month, day] = value.map(Number);
    return new Date(year, month - 1, day);
  }
  const match = typeof value === 'string' ? value.match(/^(\d{4})-(\d{2})-(\d{2})/) : null;
  return match ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

/**
 * Turns a day into a report's date parameter. The browser's today, the default, means as of now, so it is sent as the
 * moment the component mounted with the browser's offset. Reporting REST reads that moment on the server's clock, so a
 * server already on another day counts to its own today. A span `back` from today is sent the same way. Any other day,
 * such as one picked in the past, is sent as YYYY-MM-DD.
 */
export function useReportDate() {
  const [now] = useState(() => dayjs());
  return useCallback(
    (day = now.format('YYYY-MM-DD'), back?: [number, ManipulateType]) => {
      if (day !== now.format('YYYY-MM-DD')) {
        return back
          ? dayjs(day)
              .subtract(...back)
              .format('YYYY-MM-DD')
          : day;
      }
      return (back ? now.subtract(...back) : now).format();
    },
    [now],
  );
}
