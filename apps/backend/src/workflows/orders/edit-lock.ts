/** How long an edit waits for a change to the same order, and how long a dead one's lock lasts, in seconds. */
export const EDIT_LOCK = { timeout: 5, ttl: 30 } as const
