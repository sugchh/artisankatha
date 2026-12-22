import { setTimeout as sleep } from "node:timers/promises"

import type { INotificationModuleService, MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { BUSINESS, EMAIL_MARK_PATH, formatIndianMobile } from "@artisankatha/shared"

import { config } from "../../src/config/env"
import { isUnderWay as isEmailUnderWay } from "../../src/lib/locks"
import { sendTransactionalEmail } from "../../src/lib/send-email"
import emailCheck from "../../src/scripts/email-check"
import { holdEmailsTo, inbox } from "../helpers/ses"

jest.setTimeout(180_000)

// Email on the booted backend: the send helper, Medusa's Notification module with its key for each
// email, the store's email provider, and its SES client, sending to the fake SES (ADR 0127). What
// the fake took is what was sent, as the old store's tests read Mailpit. The fake keeps every
// message until the run ends, so each recipient carries this run's stamp. The old store's suite
// sent a template of its own; this one sends the email check, the one template the store has yet.

medusaIntegrationTestRunner({
  moduleName: "email",
  testSuite: ({ getContainer }) => {
    describe("sending an email", () => {
      const run = Date.now()
      let container: MedusaContainer

      beforeAll(() => {
        container = getContainer()
      })

      /** Medusa's Notification module, whose type leaves out its own way to update a row. */
      const notifications = () =>
        container.resolve(Modules.NOTIFICATION) as INotificationModuleService & {
          updateNotifications: (row: { id: string; status: string }) => Promise<unknown>
        }

      const send = (to: string, idempotencyKey: string) =>
        sendTransactionalEmail(container, {
          template: "email-check",
          to,
          data: { app_env: "test" },
          idempotencyKey,
          resource: { type: "email_check", id: `check_${run}` },
        })

      it("renders the frame and sends it through SES, tagged with the template and the notification", async () => {
        const to = `layout-${run}@example.com`

        const notification = await send(to, `email-check:${run}`)

        expect(notification).toMatchObject({
          to,
          channel: "email",
          template: "email-check",
          status: "success",
          resource_type: "email_check",
          resource_id: `check_${run}`,
          external_id: expect.stringMatching(/^fake-/),
        })
        const messages = await inbox(to)
        expect(messages).toHaveLength(1)
        expect(messages[0]).toMatchObject({
          id: notification!.external_id,
          from: '"ArtisanKatha" <orders@artisankatha.test>',
          replyTo: [BUSINESS.support.email],
          subject: "ArtisanKatha's email works",
          tags: { template: "email-check", notification: notification!.id },
        })
        // The frame: the mark from the storefront's own address, which the provider takes from the
        // settings, and the footer's WhatsApp number from the business record.
        if (config.phase !== "run") throw new Error("the suite runs a booted backend")
        const mark = new URL(EMAIL_MARK_PATH, config.storefrontUrl).href
        expect(messages[0]!.html).toContain(`src="${mark}"`)
        expect(messages[0]!.text).toContain(
          `WhatsApp us on ${formatIndianMobile(BUSINESS.support.whatsapp)}`
        )
      })

      it("sends nothing the second time the same key is sent", async () => {
        const to = `twice-${run}@example.com`
        const key = `email-check:twice-${run}`

        const first = await send(to, key)
        const second = await send(to, key)

        expect(first?.status).toBe("success")
        expect(second).toBeUndefined()
        expect(await inbox(to)).toHaveLength(1)
        const rows = await container.resolve(Modules.NOTIFICATION).listNotifications({ to })
        expect(rows).toHaveLength(1)
      })

      // Medusa 2.23.1 sends a failed key again on the failed row itself, and answers with nothing
      // (ADR 0127). The old store's Medusa 2.21.1 made a row it never kept, which its helper worked
      // around. If an upgrade changes this, this test fails and the helper's words need a look.
      it("sends a failed email again once on its own row, then sends nothing", async () => {
        const notifications = container.resolve(Modules.NOTIFICATION)
        const to = `retry-${run}@example.com`
        const key = `email-check:retry-${run}`

        // The header guard fails the first send before anything goes out.
        const injected = `${to}\r\nBcc: eve@example.com`
        await expect(send(injected, key)).rejects.toThrow("code=header_injection")
        const [failed] = await notifications.listNotifications({ to: injected })
        expect(failed).toMatchObject({ status: "failure" })

        const resent = await send(to, key)
        const again = await send(to, key)

        expect(resent).toBeUndefined()
        expect(again).toBeUndefined()
        expect(await notifications.retrieveNotification(failed!.id)).toMatchObject({
          to,
          status: "success",
          external_id: expect.stringMatching(/^fake-/),
        })
        expect(await inbox(to)).toHaveLength(1)
      })

      // The store's own cases from here to the email check (ADR 0164): each email goes under a lock on
      // its key. Medusa alone sends a failed one twice when two runs reach it at once.
      it("sends an email once when two runs reach it at once, the second after the first", async () => {
        const to = `at-once-${run}@example.com`
        const key = `email-check:at-once-${run}`
        await expect(send(`${to}\r\nBcc: eve@example.com`, key)).rejects.toThrow("header_injection")

        const hold = await holdEmailsTo(to)
        const first = send(to, key)
        await hold.untilUnderWay(1)
        const second = send(to, key)
        // Time for the second to reach SES as well, if nothing stopped it.
        await sleep(500)
        expect(await hold.underWay()).toBe(1)
        await hold.end()
        await Promise.all([first, second])

        expect(await inbox(to)).toHaveLength(1)
      })

      it("leaves an email to the run that is still sending it 5 seconds on, and says so with no address", async () => {
        const to = `under-way-${run}@example.com`
        const key = `email-check:under-way-${run}`
        const hold = await holdEmailsTo(to)
        const first = send(to, key)
        await hold.untilUnderWay(1)

        const answer: unknown = await send(to, key).catch((error: unknown) => error)

        expect(isEmailUnderWay(answer)).toBe(true)
        expect((answer as Error).message).toBe(
          `email under way in another run template=email-check email_check=check_${run}`
        )
        expect(await hold.underWay()).toBe(1)
        await hold.end()
        expect(await first).toMatchObject({ status: "success" })
        expect(await inbox(to)).toHaveLength(1)
      })

      // A backend that dies as it sends leaves the row `pending`, and Medusa alone never sends that one
      // again. backend-killed.spec.ts kills a real one.
      it("sends again, once and on its own row, an email whose sender died, then sends nothing", async () => {
        const to = `left-pending-${run}@example.com`
        const key = `email-check:left-pending-${run}`
        const injected = `${to}\r\nBcc: eve@example.com`
        await expect(send(injected, key)).rejects.toThrow("header_injection")
        const [left] = await notifications().listNotifications({ to: injected })
        await notifications().updateNotifications({ id: left!.id, status: "pending" })

        await send(to, key)
        await send(to, key)

        expect(await notifications().retrieveNotification(left!.id)).toMatchObject({
          to,
          status: "success",
          external_id: expect.stringMatching(/^fake-/),
        })
        expect(await inbox(to)).toHaveLength(1)
      })

      it("sends the email check to the address SES sends from, as npm run email:check does", async () => {
        if (config.phase !== "run" || !config.email)
          throw new Error("the suite sets SES's settings")
        const before = (await inbox(config.email.senderEmail)).length

        await emailCheck({ container, args: [] })

        const messages = await inbox(config.email.senderEmail)
        expect(messages).toHaveLength(before + 1)
        expect(messages.at(-1)).toMatchObject({
          subject: "ArtisanKatha's email works",
          tags: { template: "email-check" },
        })
        expect(messages.at(-1)!.text).toContain(`The store's ${config.appEnv} backend sent this`)
      })

      it("fails a send that SES refuses, naming SES's code and never the address", async () => {
        const to = `unverified-${run}@example.com`

        const failure: unknown = await send(to, `email-check:unverified-${run}`).catch(
          (error: unknown) => error
        )

        expect(failure).toBeInstanceOf(Error)
        const { message } = failure as Error
        expect(message).toContain("email not sent code=MessageRejected template=email-check")
        expect(message).not.toContain(to)
        expect(await inbox(to)).toHaveLength(0)
      })
    })
  },
})
