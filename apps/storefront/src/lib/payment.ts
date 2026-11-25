/** Cash on delivery: Medusa's own payment provider, which moves no money. */
export const CASH_ON_DELIVERY = "pp_system_default"

/** A way to pay: Medusa's id for its provider, and the name that a shopper reads. */
export type Payment = Readonly<{ id: string; name: string }>

// The store names a provider before a shopper can choose it.
const NAMES: Readonly<Record<string, string>> = {
  [CASH_ON_DELIVERY]: "Cash on delivery",
}

/** The first way to pay that Medusa offers and the store has a name for, or null. */
export function toPayment(providers: readonly Readonly<{ id: string }>[]): Payment | null {
  const provider = providers.find(({ id }) => Object.hasOwn(NAMES, id))
  return provider ? { id: provider.id, name: NAMES[provider.id]! } : null
}
