import { WorkflowResponse, createWorkflow } from "@medusajs/framework/workflows-sdk"

import { eraseBagsStep } from "./steps/erase-bags"
import { eraseCustomerStep } from "./steps/erase-customer"
import { eraseSignInsStep } from "./steps/erase-sign-ins"
import { keepOrderEmailsStep } from "./steps/keep-order-emails"
import { markAccountClosedStep } from "./steps/mark-account-closed"

// Closes an account, or erases a guest's record (ADR 0217), under the lock of its email
// (lib/close-account.ts). No step is undone when a later one fails, since what is erased is meant to be.
// Each does nothing where its work is done, and each finds its work by the customer, which goes last. So a
// run that stopped is finished by the next.

export type CloseAccountInput = Readonly<{ customer_id: string }>

export const closeAccountWorkflow = createWorkflow(
  "close-account",
  function (input: CloseAccountInput) {
    markAccountClosedStep(input)
    eraseSignInsStep(input)
    keepOrderEmailsStep(input)
    eraseBagsStep(input)
    eraseCustomerStep(input)
    return new WorkflowResponse(input)
  }
)
