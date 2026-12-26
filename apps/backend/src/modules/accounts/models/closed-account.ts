import { model } from "@medusajs/framework/utils"

// An account that the operator closed (ADR 0215). Medusa's customer, its sign-ins and what its bags said of
// the shopper are gone, and this row names nobody. It says that the account of these orders was closed, so
// that their emails still go, and while the account holds something that the payment limits count, whose
// limits it counts for.
const ClosedAccount = model
  .define(
    { name: "ClosedAccount", tableName: "closed_account" },
    {
      id: model.id({ prefix: "clacc" }).primaryKey(),
      /** Medusa's id of the customer that was, which its orders and its bags keep. */
      customer_id: model.text().unique(),
      /** The account's mailbox under a keyed hash (`mailboxMark`), or null once nothing of it counts any more. */
      mailbox_mark: model.text().nullable(),
      closed_at: model.dateTime(),
    }
  )
  .indexes([{ on: ["mailbox_mark"], where: "mailbox_mark IS NOT NULL AND deleted_at IS NULL" }])

export default ClosedAccount
