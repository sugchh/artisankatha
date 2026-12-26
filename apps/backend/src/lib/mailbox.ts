import { createHash } from "node:crypto"

import { normalizeEmail } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

import { googleHosts } from "./password-identity"

// The mailbox that an account's email reaches, which the payment limits count by (ADR 0210): one
// mailbox is one shopper. It is worked out each time from the account's own email and stored nowhere but on
// a closed account's row, as a keyed hash and for as long as a limit counts something of it (ADR 0215).
// Signing in, the emails and Admin go by the address as it is.

/**
 * The mailbox an email reaches, as one address: in lower case, without the part from the first `+` on,
 * and for Gmail, whose other name is googlemail.com, without its dots. A `+` that the name begins with
 * stays, since nothing would be left of the name.
 */
export function mailboxOf(email: string): string {
  const address = normalizeEmail(email)
  const at = address.lastIndexOf("@")
  const plus = address.slice(0, at).indexOf("+", 1)
  const name = address.slice(0, plus === -1 ? at : plus)
  if (googleHosts(address)) return `${name.replaceAll(".", "")}@gmail.com`
  return `${name}${address.slice(at)}`
}

/** An email's mailbox as the name of a lock has it: hashed, so no address stands in Redis (ADR 0167). */
export const mailboxKey = (email: string) =>
  createHash("sha256").update(mailboxOf(email)).digest("hex")

/**
 * The accounts whose own email reaches the mailbox of this one, the oldest first. The database finds the
 * ones that may, by a pattern, and `mailboxOf` says which of them do. An account's email is stored in lower
 * case (POST /store/customers), so the pattern is too.
 */
export async function accountsOfMailbox(
  container: MedusaContainer,
  email: string
): Promise<string[]> {
  const mailbox = mailboxOf(email)
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "customer",
    fields: ["id", "email"],
    filters: { has_account: true, email: { $like: patternOf(mailbox) } },
  })
  return data
    .flatMap((one) => (one.email && mailboxOf(one.email) === mailbox ? [one.id] : []))
    .sort()
}

/** A pattern of SQL's that every email of a mailbox fits, and few others. In it `_` is any one sign. */
function patternOf(mailbox: string): string {
  const signs = mailbox.replace(/[\\%]/g, "_")
  const at = signs.lastIndexOf("@")
  const name = signs.slice(0, at)
  return googleHosts(mailbox) ? `${[...name].join("%")}%@g%mail.com` : `${name}%${signs.slice(at)}`
}
