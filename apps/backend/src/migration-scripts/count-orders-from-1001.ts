import type { ExecArgs } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

// Orders count from 1001 (ADR 0163). `medusa db:migrate` runs this once on each database and records
// it in script_migrations, so a deploy runs it before the new containers start. It moves the
// sequence that Postgres numbers orders from, and only ever forward: a store already past 1001
// stays where it is, and a run that was interrupted can run again.

/** The number before the first order's. */
const COUNTED_ALREADY = 1000

export default async function countOrdersFrom1001({ container }: ExecArgs): Promise<void> {
  // The sequence's last value is null until it has given a number, and greatest() passes over a null.
  await container.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(
    `select setval(counter, greatest(pg_sequence_last_value(counter), ?))
     from (select pg_get_serial_sequence('"order"', 'display_id')::regclass as counter) orders`,
    [COUNTED_ALREADY]
  )
}
