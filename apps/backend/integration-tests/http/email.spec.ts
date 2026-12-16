import type { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { BUSINESS, EMAIL_MARK_PATH, formatIndianMobile } from "@artisankatha/shared"

import { config } from "../../src/config/env"
import { sendTransactionalEmail } from "../../src/lib/send-email"
import emailCheck from "../../src/scripts/email-check"
import { inbox } from "../helpers/ses"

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
