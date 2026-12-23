import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"

import { PaymentSection } from "./checkout-sections"

// The Payment section while paying online is closed to the shopper (ADR 0174): its card stays, turned
// off, and says why, as cash on delivery's does.

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return { CircleAlertIcon: icon, InfoIcon: icon, TruckIcon: icon }
})
vi.mock("@/lib/actions/checkout", () => ({ lookupDeliveryPin: vi.fn(), startPayment: vi.fn() }))

const WHY = "We can hold pieces for you 6 times a day while you pay."

const sectionOf = (onlineClosed: string | null, way: "razorpay" | "cod") =>
  renderToStaticMarkup(
    <PaymentSection
      choices={{
        online: "A secure payment window opens over this page.",
        onlineClosed,
        cod: "Pay ₹1,349 in cash when the parcel comes.",
        codFee: "No extra fee",
      }}
      cod={{ offered: true, reason: null }}
      way={way}
      onChoose={() => {}}
    />
  )
const onlineRadio = (markup: string) => /<input[^>]*value="razorpay"[^>]*>/.exec(markup)?.[0] ?? ""

describe("PaymentSection", () => {
  it("turns paying online off with why, in place of what it opens, while it is closed", () => {
    const markup = sectionOf(WHY, "cod")

    expect(markup).toContain(WHY)
    expect(markup).not.toContain("A secure payment window")
    expect(onlineRadio(markup)).toContain('aria-disabled="true"')
    expect(onlineRadio(markup)).not.toContain('checked=""')
  })

  it("offers it as before while it is open", () => {
    const markup = sectionOf(null, "razorpay")

    expect(markup).toContain("A secure payment window opens over this page.")
    expect(onlineRadio(markup)).not.toContain('aria-disabled="true"')
    expect(onlineRadio(markup)).toContain('checked=""')
  })
})
