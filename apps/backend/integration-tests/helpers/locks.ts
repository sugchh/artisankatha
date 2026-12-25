import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"

// A lock that another run holds, for a case that shows what the store does when it meets one.

/** Holds a lock, or several at once, until the returned function releases them. */
export async function holdLock(
  container: MedusaContainer,
  keys: string | string[]
): Promise<() => Promise<void>> {
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let acquired: () => void = () => {}
  const held = new Promise<void>((resolve) => {
    acquired = resolve
  })
  const holding = container.resolve(Modules.LOCKING).execute(
    keys,
    async () => {
      acquired()
      await gate
    },
    { timeout: 30, expire: 60 }
  )
  await Promise.race([held, holding])
  return async () => {
    release()
    await holding
  }
}
