import type {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
  MiddlewareRoute,
} from "@medusajs/framework/http"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, MedusaError } from "@medusajs/framework/utils"

import { isGone, untilAnswered } from "./answered"
import { isUnderWay } from "./locks"
import { underRefundLock } from "./order-refunds"
import { refuseClosed, refuseReceived } from "./received-returns"

// The routes of Medusa's own that open a change of an order: an edit, a return, a claim, an exchange, a
// transfer (ADR 0191). Medusa takes no second change while one is open, and a refund writes itself on
// the order as one. A Cancel order that met an edit opened in another tab had given everything back by
// then, and was refused, so the order stood with its money gone. So each of these waits for a refund or
// a cancellation of its order, whose lock it holds until Medusa has answered. Refund and Cancel order
// then find the change open, and refuse before any money goes. An edit's confirm waits the same way:
// Medusa closes the change first, and reserves its pieces and asks for its money after that, which a
// cancellation or a parcel in between would miss.
//
// A receive of a return that is in already is refused (received-returns.ts). A receive's confirm waits
// too, so that one begun beside it finds the return as the confirm leaves it. A piece typed into a
// receive waits as well (ADR 0197): a refund closes the receive that it finds with no piece in it.

const words = (wasnt: string) =>
  `A refund, a cancellation or a shipment of this order is under way, so ${wasnt}. Reload the order, and try again if it still stands.`

/** How long one waits, in seconds. Admin's page waits with it. */
const WAIT_S = 20

/** What a route has of its order: the order's id, or a return's. */
type Named = Readonly<{ order?: unknown; returned?: unknown }>

async function orderOf(container: MedusaContainer, { order, returned }: Named) {
  if (typeof order === "string") return order
  if (typeof returned !== "string") return null
  const { data } = await container.resolve(ContainerRegistrationKeys.QUERY).graph({
    entity: "return",
    fields: ["order_id"],
    filters: { id: returned },
  })
  return data[0]?.order_id ?? null
}

const waiting = (
  matcher: string,
  named: (req: MedusaRequest) => Named,
  wasnt = "nothing was opened",
  before?: (req: MedusaRequest) => Promise<void>
): MiddlewareRoute => ({
  matcher,
  method: ["POST"],
  middlewares: [
    async (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
      const orderId = await orderOf(req.scope, named(req))
      // Medusa says what a request without its order lacks.
      if (!orderId) return next()
      await underRefundLock(req.scope, orderId, { wait: WAIT_S }, async () => {
        // Its tab was closed while it waited. Nobody would see what it opened, and an open change
        // refuses every refund, so it opens nothing. An edit that isn't confirmed stays open in Admin.
        if (isGone(res)) return
        await before?.(req)
        const answered = untilAnswered(res)
        next()
        await answered
      }).catch((error: unknown) => {
        if (!isUnderWay(error)) throw error
        next(new MedusaError(MedusaError.Types.NOT_ALLOWED, words(wasnt)))
      })
    },
  ],
})

const inBody = ({ body }: MedusaRequest): Named => ({
  order: (body as Readonly<{ order_id?: unknown }> | null)?.order_id,
})

export const waitingForRefunds: MiddlewareRoute[] = [
  waiting("/admin/order-edits", inBody),
  waiting(
    "/admin/order-edits/:id/confirm",
    ({ params }) => ({ order: params["id"] }),
    "the edit wasn't confirmed"
  ),
  waiting("/admin/returns", inBody),
  waiting(
    "/admin/returns/:id/receive",
    ({ params }) => ({ returned: params["id"] }),
    undefined,
    ({ scope, params }) => refuseReceived(scope, params["id"]!)
  ),
  waiting(
    "/admin/returns/:id/receive/confirm",
    ({ params }) => ({ returned: params["id"] }),
    "nothing was received"
  ),
  waiting("/admin/claims", inBody),
  waiting("/admin/exchanges", inBody),
  waiting("/admin/orders/:id/transfer", ({ params }) => ({ order: params["id"] })),
]

/** Medusa's two routes that type pieces into a receive, whole ones and damaged ones. */
export const typedIntoReceives: MiddlewareRoute[] = ["receive-items", "dismiss-items"].map(
  (pieces) =>
    waiting(
      `/admin/returns/:id/${pieces}`,
      ({ params }) => ({ returned: params["id"] }),
      "nothing was typed into the receive",
      ({ scope, params }) => refuseClosed(scope, params["id"]!)
    )
)
