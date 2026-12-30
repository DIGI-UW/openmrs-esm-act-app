/**
 * SWR options for a request that leaves its end to the server's today: asked again when the page is shown again, at
 * most every five minutes, so a page left open past the server's midnight moves to the new day. The framework turns
 * this off for every request.
 */
export const followServerToday = { revalidateOnFocus: true, focusThrottleInterval: 5 * 60 * 1000 };
