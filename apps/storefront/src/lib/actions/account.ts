"use server"

import { AddressInput, HIDDEN_CHARACTER_ERROR, normalizeIndianMobile } from "@artisankatha/shared"
import { refresh } from "next/cache"
import { redirect } from "next/navigation"

import { field } from "@/lib/account"
import { readForAccount } from "@/lib/data/account"
import { bearer } from "@/lib/data/session"
import { DETAILS_PATH, detailsPath, type DetailsRefusal } from "@/lib/details-form"
import { clearSession } from "@/lib/medusa/cookies"
import { isUnauthorized } from "@/lib/medusa/request"
import { medusa } from "@/lib/medusa/sdk"
import { reportFailure } from "@/lib/report"

/** Sign out: the button on /account posts here. The session and the bag go together. */
export async function signOut(): Promise<void> {
  await clearSession()
  redirect("/")
}

/** The account's names, on the address's rule but for the last name, which Google may not give. */
const Names = AddressInput.pick({ first_name: true, last_name: true }).partial({ last_name: true })

/** Your details' key for a refused name: the first one refused, and how. */
function namesRefusal(
  issue: Readonly<{ code: string; message: string; path: readonly PropertyKey[] }>
): DetailsRefusal {
  const name = issue.path[0] === "last_name" ? "last_name" : "first_name"
  if (issue.message === HIDDEN_CHARACTER_ERROR) return `${name}_hidden`
  // An empty last name is none, so a last name is refused only for its length.
  if (name === "last_name") return "last_name_long"
  return issue.code === "too_big" ? "first_name_long" : "first_name"
}

// Save changes on Your details (ADR 0136): the names and the optional mobile number, read on the
// rules an address's are, through Medusa's own customer update. Its body names those three alone,
// so a field the form never had, such as metadata, can't reach the account. The last name is
// optional, since Google gives some accounts none; an empty number clears it, and the checkout
// fills an empty one again. Every answer goes back to Your details by its key, and an ended session
// goes to Sign in and back (readForAccount). A save refreshes the whole page before it goes back,
// so the header's initial follows a new first name: the redirect alone draws Your details again
// under the header the router keeps.
export async function saveDetails(formData: FormData): Promise<void> {
  const names = Names.safeParse({
    first_name: field(formData, "first_name"),
    last_name: field(formData, "last_name") || undefined,
  })
  if (!names.success) redirect(detailsPath(namesRefusal(names.error.issues[0]!)))
  const typed = field(formData, "phone")
  const phone = typed ? normalizeIndianMobile(typed) : null
  if (typed && !phone) redirect(detailsPath("phone"))

  const saved = await readForAccount(DETAILS_PATH, async (session) => {
    try {
      await medusa().store.customer.update(
        { first_name: names.data.first_name, last_name: names.data.last_name ?? null, phone },
        { fields: "id" },
        bearer(session)
      )
      return true
    } catch (error) {
      if (isUnauthorized(error)) throw error
      reportFailure("details_save_failed", error)
      return false
    }
  })
  if (saved) refresh()
  redirect(detailsPath(saved ? "saved" : "failed"))
}
