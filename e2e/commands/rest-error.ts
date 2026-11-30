import { type APIResponse } from '@playwright/test';

/** A failed response's status and message, without the server's stack trace. */
export async function describeResponse(res: APIResponse): Promise<string> {
  const text = await res.text();
  try {
    return `${res.status()} ${JSON.parse(text).error?.message ?? text.slice(0, 300)}`;
  } catch {
    return `${res.status()} ${text.slice(0, 300)}`;
  }
}
