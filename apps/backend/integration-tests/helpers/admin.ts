import { randomUUID } from "node:crypto"

import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { createUserAccountWorkflow } from "@medusajs/medusa/core-flows"

// The operator, signed in for an integration test: registered with the emailpass provider, made
// an Admin user through Medusa's own workflow, and signed in through the route Admin's sign-in
// page calls. A test then drives the Admin routes with the token that page gets. The address and
// password are new for each run and never leave the suite. Admin roles come with slice 76.

type Api = Readonly<{
  post: (path: string, body: unknown) => Promise<{ data: { token?: unknown } }>
}>

/** An operator: an Admin user with an emailpass sign-in, made through Medusa's own workflow. */
export async function createOperator(
  container: MedusaContainer,
  { email, password }: Readonly<{ email: string; password: string }>
): Promise<void> {
  const { authIdentity, error } = await container
    .resolve(Modules.AUTH)
    .register("emailpass", { body: { email, password } })
  if (!authIdentity) throw new Error(`the operator could not register: ${error}`)
  await createUserAccountWorkflow(container).run({
    input: { authIdentityId: authIdentity.id, userData: { email } },
  })
}

/** The headers of a signed-in operator, for the Admin routes. */
export async function signInOperator(
  container: MedusaContainer,
  api: Api
): Promise<Record<string, string>> {
  const email = `operator-${randomUUID()}@artisankatha.test`
  const password = randomUUID()
  await createOperator(container, { email, password })
  const { data } = await api.post("/auth/user/emailpass", { email, password })
  if (typeof data.token !== "string") throw new Error("the operator's sign-in returned no token")
  return { authorization: `Bearer ${data.token}` }
}
