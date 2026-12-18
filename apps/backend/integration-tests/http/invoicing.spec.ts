import { randomUUID } from "node:crypto"

import { BUSINESS, toPaise, type GstRateClass } from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { seededRandom } from "../../src/lib/__tests__/seeded-random"
import { overrideClock } from "../../src/lib/clock"
import { RATE_LIMITS } from "../../src/lib/rate-limit"
import { INVOICING_MODULE } from "../../src/modules/invoicing"
import { printableInvoice, type TaxDocumentRow } from "../../src/modules/invoicing/document"
import { renderInvoicePdf } from "../../src/modules/invoicing/pdf"
import type InvoicingModuleService from "../../src/modules/invoicing/service"
import type { TaxDocumentSeries } from "../../src/modules/invoicing/numbering"
import type { InvoiceLine, TaxedLine } from "../../src/modules/invoicing/snapshot"
import { issuedLine, runIssueInvoice } from "../../src/scripts/issue-invoice"
import { runSetupStore } from "../../src/scripts/setup-store"
import { issueInvoiceWorkflow } from "../../src/workflows/invoicing/issue-invoice"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece, type CatalogFixture } from "../helpers/catalog"
import { orderPlacer, type DeliveryPin, type Line, type OrderPlacer } from "../helpers/orders"
import { standInRazorpay } from "../helpers/razorpay"
import { standInShiprocket } from "../helpers/shiprocket"
import { accountHolder } from "../helpers/shopper"

jest.setTimeout(600_000)

// An order's GST invoice (04 T8.1, C.4, C.8, D.2; 03 §2.8, §3.2.4): the
// booted backend issues invoices for orders placed through the store's own
// routes by the suite's account, by cash on delivery or paid at Razorpay's
// stand-in, with Shiprocket's stand-in behind the delivery check, the fake
// Cloudflare behind the security check, Medusa's locking module for the
// series locks and the checkout's injectable clock for the financial year.
// Numbers stay consecutive per series and year under concurrent issues,
// never two for one order, never one for a cancelled order, and a
// post-restore `skipped` floor row, written as runbook item 3.6 writes it,
// moves the next number past it; the invoice sum property runs over random
// carts with percentage and fixed promotions; and an issued invoice's PDF
// reads back its snapshot. The operator's script issues by the order's
// number (ADR 0140).

const KOLKATA = "700029"
const MUMBAI = "400001"
const START = new Date("2026-10-06T06:00:00.000Z")

// Every request to Razorpay goes to this stand-in, and an order asks Shiprocket's about its
// delivery PIN code. Shiprocket's passes every other request on to Razorpay's.
const razorpay = standInRazorpay()
standInShiprocket()

/** The lines of an invoice, shipping included, as the sums read them. */
const allLines = (row: TaxDocumentRow): TaxedLine[] => [
  ...(row.lines as unknown as InvoiceLine[]),
  ...(row.shipping ? [row.shipping as unknown as TaxedLine] : []),
]

/** Each page of an invoice's PDF as text, every run of whitespace one space. */
const pagesOf = async (row: TaxDocumentRow): Promise<string[]> => {
  const pdf = await renderInvoicePdf(printableInvoice(row))
  // unpdf ships ES modules only, which the CommonJS tests load with import().
  const { extractText } = await import("unpdf")
  const { text } = await extractText(new Uint8Array(pdf), { mergePages: false })
  return text.map((page) => page.replace(/\s+/g, " "))
}

medusaIntegrationTestRunner({
  moduleName: "invoicing",
  testSuite: ({ api, getContainer }) => {
    describe("issuing an order's GST invoice", () => {
      let container: MedusaContainer
      let invoicing: InvoicingModuleService
      let headers: Record<string, string>
      let admin: Record<string, string>
      let placedCod: OrderPlacer["placedCod"]
      let placedPrepaid: OrderPlacer["placedPrepaid"]
      let owner: Record<string, string>
      let regionId: string
      let fixture: CatalogFixture
      let current = START
      let restoreClock: () => void
      let pieces = 0

      /** A cash-on-delivery order of the suite's account, delivered in Kolkata; its id. */
      const cod = (lines: readonly Line[]) => placedCod(lines, KOLKATA, owner)
      /** An order of the suite's account paid at Razorpay's stand-in, with a promotion code when given. */
      const prepaid = (lines: readonly Line[], pin: DeliveryPin, code?: string) =>
        placedPrepaid(lines, pin, owner, code)

      /** The suite's nth SKU. */
      const skuOf = (n: number) => `KANTHA-SAR-${String(n).padStart(3, "0")}`

      const piece = async (price: number, gst_rate_class: GstRateClass = "apparel_threshold") => {
        pieces += 1
        const title = `Kantha saree ${pieces}`
        const sku = skuOf(pieces)
        const created = await createPiece(container, fixture, {
          handle: `invoice-piece-${pieces}`,
          title,
          sku,
          price,
          stocked: 30,
          details: { gst_rate_class },
        })
        return { ...created, title, sku }
      }

      const issue = async (orderId: string) =>
        (await issueInvoiceWorkflow(container).run({ input: { order_id: orderId } })).result

      /** The highest sequence of a series and year, every status counted; 0 before the first. */
      const highestSeq = async (series: TaxDocumentSeries, financialYear: string) =>
        (
          await invoicing.listTaxDocuments(
            { series, financial_year: financialYear },
            { order: { seq: "DESC" }, take: 1, withDeleted: true }
          )
        )[0]?.seq ?? 0

      const orderOf = async (orderId: string) =>
        (
          await container.resolve(ContainerRegistrationKeys.QUERY).graph({
            entity: "order",
            fields: [
              "id",
              "display_id",
              "total",
              "summary",
              "payment_collections.payments.amount",
              "payment_collections.payments.captured_at",
            ],
            filters: { id: orderId },
          })
        ).data[0]!

      /** An order the operator drafts in Admin for an account's customer, which is no sale yet. */
      const draftFor = async (account: Record<string, string>) => {
        const { data } = await api.get("/store/customers/me", {
          headers: { ...headers, ...account },
        })
        const orders = container.resolve(Modules.ORDER)
        const { id } = await orders.createOrders({
          customer_id: data.customer.id,
          email: data.customer.email,
          region_id: regionId,
          currency_code: "inr",
        })
        // Medusa's order module marks a draft on an update alone.
        return orders.updateOrders(id, { is_draft_order: true })
      }

      /** The account's download of an order's invoice, its answer handed back whatever it is. */
      const download = (account: Record<string, string> | null, orderId: string) =>
        api.get(`/store/customers/me/orders/${orderId}/invoice`, {
          headers: { ...headers, ...account },
          validateStatus: () => true,
        })

      /** A promotion code the operator could create in Admin, including taxes as the store's prices do (ADR-117). */
      async function promotion(method: "percentage" | "fixed", value: number) {
        const code = `INVOICE-${randomUUID().slice(0, 8).toUpperCase()}`
        const created = await api.post(
          "/admin/promotions",
          {
            code,
            type: "standard",
            status: "active",
            is_automatic: false,
            is_tax_inclusive: true,
            application_method: {
              type: method,
              target_type: "items",
              allocation: "across",
              value,
              ...(method === "fixed" ? { currency_code: "inr" } : {}),
            },
          },
          { headers: admin, validateStatus: () => true }
        )
        expect(created.status).toBe(200)
        return code
      }

      beforeAll(async () => {
        container = getContainer()
        invoicing = container.resolve<InvoicingModuleService>(INVOICING_MODULE)
        restoreClock = overrideClock(() => current)
        const { publishableKey } = await runSetupStore(container, { appEnv: "test", check: false })
        headers = { "x-publishable-api-key": String(publishableKey) }
        admin = await signInOperator(container, api)
        const { data: regions } = await container
          .resolve(ContainerRegistrationKeys.QUERY)
          .graph({ entity: "region", fields: ["id"] })
        regionId = regions[0]!.id
        ;({ placedCod, placedPrepaid } = orderPlacer({ api, headers, regionId, razorpay }))
        owner = await accountHolder(api, headers)
        fixture = await catalogFixture(container)
      })

      afterAll(() => {
        restoreClock()
      })

      afterEach(() => {
        current = START
      })

      it("numbers concurrent issues consecutively in the series and financial year, one invoice per order, in 16 characters at most", async () => {
        const saree = await piece(999)
        const orders: string[] = []
        for (let index = 0; index < 6; index += 1) orders.push(await cod([{ piece: saree }]))
        const before = await highestSeq("AK", "26-27")

        // Every order issued twice at once: twelve issues racing for the lock.
        const results = await Promise.all(
          orders.flatMap((orderId) => [issue(orderId), issue(orderId)])
        )

        const issued = orders.map((_, index) => {
          const [first, repeat] = [results[2 * index]!, results[2 * index + 1]!]
          expect(repeat.id).toBe(first.id)
          return first
        })
        expect(issued.map((row) => row.seq).sort((a, b) => a - b)).toEqual(
          [1, 2, 3, 4, 5, 6].map((step) => before + step)
        )
        for (const row of issued) {
          expect(row).toMatchObject({
            kind: "invoice",
            series: "AK",
            financial_year: "26-27",
            status: "issued",
            number: `AK/26-27/${String(row.seq).padStart(6, "0")}`,
          })
          expect(row.number.length).toBeLessThanOrEqual(16)
        }
        expect(await invoicing.listTaxDocuments({ order_id: orders })).toHaveLength(6)
        // A resume after the issue finds the invoice and takes no new number.
        expect((await issue(orders[0]!)).id).toBe(issued[0]!.id)
        expect(await highestSeq("AK", "26-27")).toBe(before + 6)
      })

      it("starts each financial year from one, turning at 00:00 IST on 1 April", async () => {
        const saree = await piece(999)
        const march = await cod([{ piece: saree }])
        const april = await cod([{ piece: saree }])

        current = new Date("2027-03-31T18:29:59.000Z")
        const last = await issue(march)
        current = new Date("2027-03-31T18:30:00.000Z")
        const first = await issue(april)

        expect(last.financial_year).toBe("26-27")
        expect(first).toMatchObject({ financial_year: "27-28", seq: 1, number: "AK/27-28/000001" })
        expect(new Date(first.issued_at).toISOString()).toBe("2027-03-31T18:30:00.000Z")
      })

      it("numbers past a skipped floor row written as the runbook writes it after a restore", async () => {
        const saree = await piece(999)
        const order = await cod([{ piece: saree }])
        // Runbook item 3.6, step 2: one `skipped` row per series, 100 past
        // the highest number that may have left the building.
        await container.resolve(ContainerRegistrationKeys.PG_CONNECTION).raw(`
          insert into tax_document (id, kind, series, financial_year, seq, number, status, issued_at)
          values
            ('tax_skipped_AK_28-29_100', 'invoice', 'AK', '28-29', 100, 'AK/28-29/000100', 'skipped', now()),
            ('tax_skipped_AKCN_28-29_100', 'credit_note', 'AKCN', '28-29', 100, 'AKCN/28-29/00100', 'skipped', now())
        `)

        current = new Date("2028-06-01T06:00:00.000Z")
        const invoice = await issue(order)

        expect(invoice).toMatchObject({ seq: 101, number: "AK/28-29/000101", status: "issued" })
      })

      it("refuses to invoice a cancelled order, and takes no number", async () => {
        const saree = await piece(999)
        const order = await cod([{ piece: saree }])
        const cancelled = await api.post(
          `/admin/orders/${order}/cancel`,
          {},
          {
            headers: admin,
            validateStatus: () => true,
          }
        )
        expect(cancelled.status).toBe(200)
        const before = await highestSeq("AK", "26-27")
        // The workflow engine hands the step's error back as a plain object,
        // so the assertion reads its message rather than its class.
        await expect(issue(order)).rejects.toMatchObject({
          message: expect.stringMatching(/is cancelled, and a cancelled order is never invoiced/),
        })

        expect(await invoicing.listTaxDocuments({ order_id: order })).toEqual([])
        expect(await highestSeq("AK", "26-27")).toBe(before)
      })

      it("snapshots the order across a state line, and its PDF reads the snapshot back with the declaration on the second page", async () => {
        const saree = await piece(2951)
        const hanging = await piece(399, "flat_18")
        const { order_id } = await prepaid(
          [{ piece: saree }, { piece: hanging, quantity: 2 }],
          MUMBAI
        )

        const row = await issue(order_id)

        const order = await orderOf(order_id)
        expect(row).toMatchObject({
          order_id,
          order_display_id: Number(order.display_id),
          payment_method: "razorpay",
          place_of_supply_code: "27",
          supply_type: "inter_state",
          reverse_charge: false,
          delivery_address: null,
          seller: expect.objectContaining({
            legal_name: BUSINESS.legal_name,
            gstin: BUSINESS.gstin,
            state_code: "19",
          }),
          buyer: expect.objectContaining({
            name: "Asha Sen",
            state_name: "Maharashtra",
            state_code: "27",
          }),
        })
        // Query hands the order's items in no set order; each is found by its SKU.
        const lines = row.lines as unknown as InvoiceLine[]
        expect(lines).toHaveLength(2)
        expect(lines.find((line) => line.sku === saree.sku)).toEqual(
          expect.objectContaining({
            description: saree.title,
            hsn: "5208",
            generic_name: "Saree",
            net_quantity: "5.5 m",
            sku: saree.sku,
            included: ["One saree. Blouse piece not included."],
            quantity: 1,
            mrp_paise: 295100,
            // ₹2,951 is ₹2,810.48 before 5%, past the ₹2,500 line (04 C.4).
            rate_bp: 1800,
            cgst_paise: 0,
            sgst_paise: 0,
          })
        )
        expect(lines.find((line) => line.sku === hanging.sku)).toEqual(
          expect.objectContaining({ quantity: 2, mrp_paise: 39900, rate_bp: 1800 })
        )
        // Over the free-delivery threshold: no shipping line.
        expect(row.shipping).toBeNull()

        const pages = await pagesOf(row)
        expect(pages[0]).toContain(row.number)
        expect(pages[0]).toContain("IGST")
        expect(pages[0]).toContain("Place of supply Maharashtra (27)")
        expect(pages[0]).toContain("Reverse charge No")
        expect(pages[0]).toMatch(/₹[\d,]+\.\d{2}/)
        expect(pages[1]).toContain("Declaration")
        expect(pages[1]).toContain("MRP ₹2,951.00 inclusive of all taxes")
      })

      it("describes a piece of two variants by its title and its chosen option, as the order view names it", async () => {
        const saree = await createPiece(container, fixture, {
          handle: "invoice-blouse",
          title: "Kantha saree with blouse",
          price: 1899,
          stocked: 30,
          option: {
            title: "Blouse piece",
            variants: [
              { value: "Not included", sku: skuOf((pieces += 1)) },
              { value: "Included", sku: skuOf((pieces += 1)) },
            ],
          },
        })
        const { order_id } = await prepaid(
          [{ piece: { ...saree, variant_id: saree.variant_ids[1]! } }],
          KOLKATA
        )

        const row = await issue(order_id)

        expect(row.lines).toEqual([
          expect.objectContaining({
            description: "Kantha saree with blouse, Blouse piece: Included",
          }),
        ])
      })

      it("sums a ₹1,499 piece at 5% under a 12.5% promotion to the paise charged, end to end", async () => {
        const saree = await piece(1499)
        const code = await promotion("percentage", 12.5)

        const placed = await prepaid([{ piece: saree }], KOLKATA, code)
        const row = await issue(placed.order_id)

        expect(placed).toMatchObject({ shown: 141_063, held: 141_063, charged: 141_063 })
        expect(row.lines).toEqual([
          expect.objectContaining({
            line_total_paise: 131_163,
            taxable_paise: 124_917,
            rate_bp: 500,
            cgst_paise: 3_123,
            sgst_paise: 3_123,
            igst_paise: 0,
          }),
        ])
        expect(row.shipping).toMatchObject({
          line_total_paise: 9_900,
          taxable_paise: 9_429,
          cgst_paise: 235,
          sgst_paise: 236,
        })
        expect(row.totals).toMatchObject({ total_paise: 141_063 })
      })

      it("invoices a ₹1,299 imitation-jewellery set (HSN 7117) at 1.5% CGST and 1.5% SGST, or 3% IGST, and its delivery with it", async () => {
        const set = await createPiece(container, fixture, {
          handle: "invoice-jewellery-set",
          title: "Black Bead Round Pendant Jewellery Set",
          sku: "DOKRA-JWL-001",
          hs_code: "7117",
          price: 1299,
          stocked: 30,
          details: { gst_rate_class: "flat_3" },
        })

        // ₹1,299 is ₹1,261.17 before 3%; delivery, ₹99, follows the one piece it carries.
        const inBengal = await prepaid([{ piece: set }], KOLKATA)
        const intra = await issue(inBengal.order_id)
        expect(inBengal).toMatchObject({ shown: 139_800, held: 139_800, charged: 139_800 })
        expect(intra.lines).toEqual([
          expect.objectContaining({
            hsn: "7117",
            line_total_paise: 129_900,
            taxable_paise: 126_117,
            rate_bp: 300,
            cgst_paise: 1_891,
            sgst_paise: 1_892,
            igst_paise: 0,
          }),
        ])
        expect(intra.shipping).toMatchObject({
          hsn: "7117",
          line_total_paise: 9_900,
          taxable_paise: 9_612,
          rate_bp: 300,
          cgst_paise: 144,
          sgst_paise: 144,
          igst_paise: 0,
        })
        expect((await pagesOf(intra))[0]).toContain("1.5% ₹18.91 1.5% ₹18.92")

        const toMumbai = await prepaid([{ piece: set }], MUMBAI)
        const inter = await issue(toMumbai.order_id)
        expect(inter).toMatchObject({ supply_type: "inter_state", place_of_supply_code: "27" })
        expect(inter.lines).toEqual([
          expect.objectContaining({
            taxable_paise: 126_117,
            rate_bp: 300,
            cgst_paise: 0,
            sgst_paise: 0,
            igst_paise: 3_783,
          }),
        ])
        expect(inter.shipping).toMatchObject({
          taxable_paise: 9_612,
          rate_bp: 300,
          igst_paise: 288,
        })
        expect((await pagesOf(inter))[0]).toContain("3% ₹37.83")
      })

      it("adds the invoice lines up to what was shown, held and charged, on random carts with percentage and fixed promotions", async () => {
        const pool = [
          await piece(999),
          await piece(2624),
          await piece(2951),
          await piece(12990),
          await piece(399, "flat_18"),
          await piece(5190, "flat_5"),
        ]

        for (let seed = 1; seed <= 8; seed += 1) {
          const { int, pick } = seededRandom(seed)
          // A seeded shuffle of the pool, then its first one to three pieces.
          const shuffled = [...pool]
          for (let index = shuffled.length - 1; index > 0; index -= 1) {
            const other = int(0, index)
            ;[shuffled[index], shuffled[other]] = [shuffled[other]!, shuffled[index]!]
          }
          const lines = shuffled
            .slice(0, int(1, 3))
            .map((piece) => ({ piece, quantity: int(1, 2) }))
          const pin = pick([KOLKATA, MUMBAI] as const)
          const offer = pick(["none", "percentage", "fixed"] as const)
          const code =
            offer === "percentage"
              ? await promotion("percentage", pick([5, 10, 12.5, 15, 33.3]))
              : offer === "fixed"
                ? await promotion("fixed", int(50, 350))
                : undefined

          const placed = await prepaid(lines, pin, code)
          const row = await issue(placed.order_id)

          const context = `seed ${seed}`
          const all = allLines(row)
          const sum = all.reduce((total, line) => total + line.line_total_paise, 0)
          expect([context, sum, placed.held, placed.charged]).toEqual([
            context,
            placed.shown,
            placed.shown,
            placed.shown,
          ])
          expect([context, (row.totals as { total_paise: number }).total_paise]).toEqual([
            context,
            placed.shown,
          ])
          const interState = pin === MUMBAI
          expect([context, row.supply_type]).toEqual([
            context,
            interState ? "inter_state" : "intra_state",
          ])
          for (const line of all) {
            const tax = line.cgst_paise + line.sgst_paise + line.igst_paise
            expect([context, line.taxable_paise + tax]).toEqual([context, line.line_total_paise])
            expect([
              context,
              interState ? line.cgst_paise + line.sgst_paise : line.igst_paise,
            ]).toEqual([context, 0])
          }
          // The order ends captured, the whole total in one payment, with
          // nothing outstanding and nothing refunded, so its refundable
          // amount is the paise charged (04 C.8).
          const order = await orderOf(placed.order_id)
          // Query's answer is typed only where Medusa generated its types; the check has none.
          const collections = (order.payment_collections ?? []) as unknown as readonly ({
            payments?: readonly ({ captured_at?: unknown; amount?: unknown } | null)[] | null
          } | null)[]
          const captured = collections
            .flatMap((collection) => collection?.payments ?? [])
            .flatMap((payment) => (payment?.captured_at ? [Number(payment.amount)] : []))
          expect([
            context,
            captured,
            toPaise(Number(order.total)),
            Number(order.summary?.paid_total ?? NaN),
            Number(order.summary?.refunded_total ?? NaN),
            Number(order.summary?.pending_difference ?? NaN),
          ]).toEqual([context, [Number(order.total)], placed.shown, Number(order.total), 0, 0])
        }
      })

      it("issues by the order's number from the operator's script, answers the same invoice again, and refuses a cancelled order in the step's words", async () => {
        const saree = await piece(999)
        const order = await orderOf(await cod([{ piece: saree }]))
        const cancelled = await orderOf(await cod([{ piece: saree }]))
        const cancel = await api.post(
          `/admin/orders/${cancelled.id}/cancel`,
          {},
          { headers: admin, validateStatus: () => true }
        )
        expect(cancel.status).toBe(200)

        const issued = await runIssueInvoice(container, Number(order.display_id))
        const again = await runIssueInvoice(container, Number(order.display_id))

        expect(issued).toMatchObject({ order_id: order.id, kind: "invoice", status: "issued" })
        expect(again.id).toBe(issued.id)
        expect(issuedLine(Number(order.display_id), issued)).toMatch(
          new RegExp(
            `^issue-invoice #${order.display_id}: AK/\\d{2}-\\d{2}/\\d{6}, issued on \\d{1,2}\\s[A-Z][a-z]+\\s\\d{4}$`
          )
        )
        // The workflow engine hands the step's error back as a plain object, as above.
        await expect(
          runIssueInvoice(container, Number(cancelled.display_id))
        ).rejects.toMatchObject({
          message: `Order #${cancelled.display_id} is cancelled, and a cancelled order is never invoiced`,
        })
        await expect(runIssueInvoice(container, 999_999)).rejects.toThrow("No order #999999")
      })

      it("hands the account its invoice as a download named after the number, never stored", async () => {
        const saree = await piece(999)
        const order = await cod([{ piece: saree }])
        const invoice = await issue(order)

        const answer = await api.get(`/store/customers/me/orders/${order}/invoice`, {
          headers: { ...headers, ...owner },
          responseType: "arraybuffer",
        })

        expect(answer.status).toBe(200)
        expect(answer.headers).toMatchObject({
          "content-type": "application/pdf",
          "content-disposition": `attachment; filename="${invoice.number.replaceAll("/", "-")}.pdf"`,
          "cache-control": "private, no-store",
        })
        expect(Buffer.from(answer.data).subarray(0, 5).toString()).toBe("%PDF-")
      })

      it("refuses a piece whose HSN code was taken off after the order, naming the piece, and takes no number", async () => {
        const saree = await piece(999)
        const order = await cod([{ piece: saree }])
        await container.resolve(Modules.PRODUCT).updateProducts(saree.product_id, { hs_code: null })
        const before = await highestSeq("AK", "26-27")

        await expect(issue(order)).rejects.toMatchObject({
          message: `${saree.title} in order ${order} has no HSN code, item type or listing details to invoice; complete it in Admin first`,
        })

        expect(await invoicing.listTaxDocuments({ order_id: order })).toEqual([])
        expect(await highestSeq("AK", "26-27")).toBe(before)
      })

      it("refuses to invoice a draft order, and takes no number", async () => {
        const draft = await draftFor(owner)
        const before = await highestSeq("AK", "26-27")

        await expect(issue(draft.id)).rejects.toMatchObject({
          message: `Order #${draft.display_id} is a draft, and a draft order is never invoiced`,
        })

        expect(await invoicing.listTaxDocuments({ order_id: draft.id })).toEqual([])
        expect(await highestSeq("AK", "26-27")).toBe(before)
      })

      it("answers 404 alike for another account's order, the account's order with no invoice and its draft with an invoice row, and 401 without a token", async () => {
        const saree = await piece(999)
        const asha = await accountHolder(api, headers)
        const ravi = await accountHolder(api, headers)
        const invoiced = await placedCod([{ piece: saree }], KOLKATA, asha)
        const uninvoiced = await placedCod([{ piece: saree }], KOLKATA, asha)
        await issue(invoiced)
        // A draft of Asha's with an invoice row of its own, written as no step would, so the draft
        // rule refuses it rather than a missing invoice. Its year is one no other case numbers in.
        const draft = await draftFor(asha)
        await invoicing.createTaxDocuments({
          kind: "invoice",
          series: "AK",
          financial_year: "29-30",
          seq: 1,
          number: "AK/29-30/000001",
          order_id: draft.id,
          status: "issued",
          issued_at: new Date(),
        })

        const others = await download(ravi, invoiced)
        const none = await download(asha, uninvoiced)
        const drafted = await download(asha, draft.id)

        expect([others.status, none.status, drafted.status]).toEqual([404, 404, 404])
        expect(none.data).toEqual(others.data)
        expect(drafted.data).toEqual(others.data)
        expect((await download(null, invoiced)).status).toBe(401)
        expect((await download(asha, invoiced)).status).toBe(200)
      })

      it("refuses an account's 21st download in ten minutes with 429 and the seconds to wait", async () => {
        const saree = await piece(999)
        const meera = await accountHolder(api, headers)
        const order = await placedCod([{ piece: saree }], KOLKATA, meera)
        await issue(order)
        const { limit } = RATE_LIMITS["invoice_download:customer"]

        for (let time = 0; time < limit; time += 1) {
          expect((await download(meera, order)).status).toBe(200)
        }
        const refused = await download(meera, order)

        expect(refused.status).toBe(429)
        expect(Number(refused.headers["retry-after"])).toBeGreaterThan(0)
        expect((await download(owner, order)).status).toBe(404)
      })
    })
  },
})
