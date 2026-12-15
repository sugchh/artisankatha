/**
 * The turn that a save of a piece's facts and every change of the listing values take, so none of
 * them crosses another (ADR 0122). Each waits 30 seconds for the one before it. The lock is in this
 * process's memory, as Medusa's is until round 4 gives the store a Redis one.
 */
export const CATALOG_WRITE_LOCK = { key: "catalog-write", timeout: 30, ttl: 120 } as const
