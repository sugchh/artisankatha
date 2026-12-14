// The four arrival batches: Medusa collections whose metadata says the day their pieces arrived,
// counted back from the day of the run that makes them, so the "Arrived" badge and the home's
// newest batch always have pieces in development. Their titles name the craft alone. The seed makes
// each one once, by its handle, and a later run keeps the day the first one wrote.
export const ARRIVAL_BATCHES = [
  { handle: "arrived-kantha", title: "Kantha", days_before_run: 3 },
  { handle: "arrived-sabai", title: "Sabai", days_before_run: 12 },
  { handle: "arrived-dokra", title: "Dokra", days_before_run: 26 },
  { handle: "arrived-pattachitra", title: "Pattachitra", days_before_run: 50 },
] as const

export type ArrivalBatchHandle = (typeof ARRIVAL_BATCHES)[number]["handle"]

/** Every batch's handle, as catalogue.json's schema takes them. */
export const ARRIVAL_BATCH_HANDLES = ARRIVAL_BATCHES.map((batch) => batch.handle) as [
  ArrivalBatchHandle,
  ...ArrivalBatchHandle[],
]
