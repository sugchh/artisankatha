import { Modules } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
  transform,
} from "@medusajs/framework/workflows-sdk"
import { setAuthAppMetadataStep } from "@medusajs/medusa/core-flows"

import { sendTransactionalEmail } from "../../lib/send-email"

// A Google sign-in whose verified email is a password account's (ADR 0134): the Google sign-in
// joins that account, so either way in reaches the same customer, and the account is told by
// email, once. Medusa's own step names the customer in the sign-in, and refuses a sign-in that
// names one already. If the email can't go, Medusa undoes that step, so the join and its notice go
// together, and the shopper's next try joins again.

export type JoinGoogleInput = Readonly<{
  auth_identity_id: string
  customer_id: string
  /** The account's email, which Google verified. */
  email: string
}>

const sendJoinedNoticeStep = createStep(
  "send-google-joined-notice",
  async (input: JoinGoogleInput, { container }) => {
    const { first_name } = await container
      .resolve(Modules.CUSTOMER)
      .retrieveCustomer(input.customer_id, { select: ["first_name"] })
    await sendTransactionalEmail(container, {
      template: "google-joined",
      to: input.email,
      data: { first_name: first_name ?? "" },
      idempotencyKey: `google-joined:${input.auth_identity_id}`,
      resource: { type: "customer", id: input.customer_id },
    })
    return new StepResponse(undefined)
  }
)

export const joinGoogleWorkflow = createWorkflow("join-google", function (input: JoinGoogleInput) {
  setAuthAppMetadataStep({
    authIdentityId: input.auth_identity_id,
    actorType: "customer",
    value: input.customer_id,
  })
  sendJoinedNoticeStep(input)
  return new WorkflowResponse(transform({ input }, ({ input }) => ({ id: input.customer_id })))
})
