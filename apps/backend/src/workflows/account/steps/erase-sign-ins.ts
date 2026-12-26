import { normalizeEmail } from "@artisankatha/shared"
import type { AuthIdentityDTO, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { StepResponse, createStep } from "@medusajs/framework/workflows-sdk"

import { readClosing } from "../../../lib/closing"
import type { CloseAccountInput } from "../close-account"

/**
 * Erases every way that the account signs in, its password and its Google sign-in, and with each its emailed
 * codes and its password links (ADR 0215). A registration of the same email that nobody finished goes too.
 * From then on every session of the account is refused (`refuseEndedSessions`). A sign-in that an Admin user
 * has as well stays theirs.
 */
export const eraseSignInsStep = createStep(
  "erase-sign-ins",
  async ({ customer_id }: CloseAccountInput, { container }) => {
    const closing = await readClosing(container, customer_id)
    if (!closing) return new StepResponse(undefined)
    const auth = container.resolve(Modules.AUTH)
    const signIns = await readSignIns(container, closing.records, closing.email)
    const isAdmins = ({ app_metadata }: AuthIdentityDTO) => Boolean(app_metadata?.user_id)
    const gone = signIns.filter((one) => !isAdmins(one)).map(({ id }) => id)
    if (gone.length > 0) await auth.deleteAuthIdentities(gone)
    for (const { id, app_metadata } of signIns.filter(isAdmins)) {
      await auth.updateAuthIdentities({ id, app_metadata: { ...app_metadata, customer_id: null } })
    }
    return new StepResponse(undefined)
  }
)

/** The sign-ins that name one of these customers, or that hold the email and name nobody. */
async function readSignIns(
  container: MedusaContainer,
  customerIds: readonly string[],
  email: string | null
): Promise<AuthIdentityDTO[]> {
  const auth = container.resolve(Modules.AUTH)
  const named = await Promise.all(
    customerIds.map((customer_id) => auth.listAuthIdentities({ app_metadata: { customer_id } }))
  )
  if (!email) return named.flat()
  // Google's own spelling of an email can have capitals, which the pattern finds. An email's `_` and `%` are
  // no signs of a pattern here, and the sign-ins that it finds are compared once more, whole.
  const spelled = { $ilike: email.replace(/[\\%_]/g, "\\$&") }
  const [passwords, googles] = await Promise.all([
    auth.listProviderIdentities({ provider: "emailpass", entity_id: email }),
    auth.listProviderIdentities({ provider: "google", user_metadata: { email: spelled } }),
  ])
  const same = googles.filter(({ user_metadata }) => {
    return normalizeEmail(String(user_metadata?.email)) === normalizeEmail(email)
  })
  const ids = [...passwords, ...same].flatMap(({ auth_identity_id }) => auth_identity_id ?? [])
  const holding = ids.length > 0 ? await auth.listAuthIdentities({ id: ids }) : []
  const nobodys = holding.filter(
    ({ app_metadata }) => !app_metadata?.customer_id && !app_metadata?.user_id
  )
  return [...named.flat(), ...nobodys]
}
