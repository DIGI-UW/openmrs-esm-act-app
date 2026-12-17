import dayjs from 'dayjs';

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

type Span = [number, 'day' | 'month'];

/**
 * A day as a report's date parameter. The browser's today, the default, means as of now: it is sent as `now`, or as
 * `now-<n>-<unit>` for a span `back` from now, which `resolveReportDate` turns into the moment of the request when the
 * report is fetched. The token keeps a report's cache key the same from one mount to the next. Any other day, such as
 * one picked in the past, is sent as YYYY-MM-DD.
 */
export function reportDateParam(day = dayjs().format('YYYY-MM-DD'), back?: Span) {
  if (day !== dayjs().format('YYYY-MM-DD')) {
    return back
      ? dayjs(day)
          .subtract(...back)
          .format('YYYY-MM-DD')
      : day;
  }
  return back ? `now-${back[0]}-${back[1]}` : 'now';
}

/**
 * A report date parameter as reporting REST is sent it: `now` and `now-<n>-<unit>` as the current moment, or that span
 * before it, with the browser's offset, and any other value as it is. Reporting REST reads the moment on the server's
 * clock, so a server already on another day counts to its own today.
 */
export function resolveReportDate(value: string) {
  const match = /^now(?:-(\d+)-(day|month))?$/.exec(value);
  if (!match) {
    return value;
  }
  const now = dayjs();
  return (match[1] ? now.subtract(Number(match[1]), match[2] as Span[1]) : now).format();
}
