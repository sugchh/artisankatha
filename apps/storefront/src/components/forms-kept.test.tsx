// @vitest-environment happy-dom
import { Activity, act, type ComponentProps, type ReactElement, type ReactNode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import ConfirmEmail from "@/app/register/confirm/page"
import RegisterPage from "@/app/register/page"
import { AddressForm } from "@/components/account/address-form"
import { PasswordField } from "@/components/auth/password-field"
import { SignInForm } from "@/components/auth/sign-in-form"
import { ForgotPasswordForm } from "@/components/auth/forgot-password-page"
import { AddToBag } from "@/components/commerce/add-to-bag"
import { BagForms, BagLineForm } from "@/components/commerce/bag-line-forms"
import { CheckoutForm } from "@/components/commerce/checkout-form"
import { ThisVisit } from "@/components/feedback/this-visit"
import { lookupAddressPin, saveAddress } from "@/lib/actions/addresses"
import { addToBag, changeBagLine } from "@/lib/actions/bag"
import { lookupDeliveryPin, startPayment } from "@/lib/actions/checkout"
import { signIn } from "@/lib/actions/password"
import { EMPTY_ADDRESS_VALUES, addressValuesOf } from "@/lib/addresses"
import { readRegistration, readTypedEmail } from "@/lib/medusa/cookies"

// A form on a page that the shopper left and came back to, the store's own cases. Next.js keeps such a
// page in the document, hidden, inside React's <Activity>, and shows it again with its state: these cases
// hide a form and show it as Next.js does. It holds what was typed, and says nothing of a refusal that was
// given before. The forms run their actions as React does, and each case answers them as the store would.
// form.spec.ts, and in account/ addresses.spec.ts, details.spec.ts, register.spec.ts and sign-in.spec.ts,
// have the pages in a browser, and who gets to see them.

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return {
    ArrowLeftIcon: icon,
    CheckIcon: icon,
    ChevronDownIcon: icon,
    CircleAlertIcon: icon,
    ClockIcon: icon,
    EyeIcon: icon,
    EyeOffIcon: icon,
    InfoIcon: icon,
    LockIcon: icon,
    MailCheckIcon: icon,
    MinusIcon: icon,
    PauseIcon: icon,
    PlusIcon: icon,
    ShoppingBagIcon: icon,
    TrashIcon: icon,
    TriangleAlertIcon: icon,
    TruckIcon: icon,
    XIcon: icon,
  }
})
const router = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => router,
}))
vi.mock("next/link", () => ({ default: (props: ComponentProps<"a">) => <a {...props} /> }))
vi.mock("@/lib/actions/addresses", () => ({ lookupAddressPin: vi.fn(), saveAddress: vi.fn() }))
vi.mock("@/lib/actions/bag", () => ({
  addToBag: vi.fn(),
  changeBagLine: vi.fn(),
  updateBag: vi.fn(),
}))
vi.mock("@/lib/actions/checkout", () => ({ lookupDeliveryPin: vi.fn(), startPayment: vi.fn() }))
vi.mock("@/lib/actions/password", () => ({ requestReset: vi.fn(), signIn: vi.fn() }))
vi.mock("@/lib/actions/register", () => ({
  confirmCode: vi.fn(),
  register: vi.fn(),
  resendCode: vi.fn(),
}))
// What a page drawn on the server reads of a request: nobody is signed in.
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("@/lib/data/account", () => ({ isSignedIn: vi.fn(async () => false) }))
vi.mock("@/lib/env", () => ({ env: () => ({ public: {} }) }))
vi.mock("@/lib/medusa/cookies", () => ({ readRegistration: vi.fn(), readTypedEmail: vi.fn() }))
vi.mock("@/components/commerce/razorpay-window", () => ({
  openRazorpay: vi.fn(),
  loadRazorpay: vi.fn(async () => true),
}))

globalThis.IS_REACT_ACT_ENVIRONMENT = true

// A form's reset puts a select back to its option with the `selected` attribute, which a browser writes for
// React as `defaultSelected` (HTML Standard, the option element). happy-dom has no such property.
Object.defineProperty(HTMLOptionElement.prototype, "defaultSelected", {
  get(this: HTMLOptionElement) {
    return this.hasAttribute("selected")
  },
  set(this: HTMLOptionElement, on: boolean) {
    this.toggleAttribute("selected", on)
  },
})

let root: Root
let page: ReactNode

const show = (mode: "visible" | "hidden") =>
  act(async () => root.render(<Activity mode={mode}>{page}</Activity>))

/** Opens the page that holds the form. */
async function open(form: ReactNode) {
  page = form
  await show("visible")
}

/** The shopper goes to another page by a link, and comes back by Back. */
async function leaveAndComeBack() {
  await show("hidden")
  await show("visible")
}

const form = () => document.querySelector("form")!
type Field = HTMLInputElement | HTMLSelectElement
const field = (name: string) =>
  form().querySelector<Field>(`select[name="${name}"], input:not([type=radio])[name="${name}"]`)!

/** Changes fields as the browser does when the shopper types into them or chooses, so React hears it. */
async function fill(typed: Readonly<Record<string, string>>) {
  for (const [name, value] of Object.entries(typed)) {
    const isSelect = field(name) instanceof HTMLSelectElement
    const { prototype } = isSelect ? HTMLSelectElement : HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(field(name), value)
      field(name).dispatchEvent(new Event(isSelect ? "change" : "input", { bubbles: true }))
    })
  }
}

/** What the fields named hold. */
const held = (names: readonly string[]) =>
  Object.fromEntries(names.map((name) => [name, field(name).value]))

const press = () =>
  act(async () => form().querySelector<HTMLButtonElement>("button[type=submit]")!.click())

/** What a shopper typed: another city than the PIN code's own, and no house yet. */
const TYPED = {
  phone: "9876543210",
  first_name: "Asha",
  last_name: "Sen",
  postal_code: "700029",
  city: "Ballygunge",
  province: "in-od",
  address_1: "Flat 4B",
  address_2: "12 Lake Road",
  landmark: "Opposite the lake",
}
const names = Object.keys(TYPED)
const STATES = [
  { code: "in-wb", name: "West Bengal" },
  { code: "in-od", name: "Odisha" },
]

beforeEach(() => {
  const container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  router.refresh.mockReset()
  await act(async () => root.unmount())
  document.body.replaceChildren()
})

describe("the checkout, left and shown again", () => {
  /** The checkout of a bag with no address, as the server draws it. */
  const checkout = (over: Partial<ComponentProps<typeof CheckoutForm>> = {}) => (
    <CheckoutForm
      defaults={{ ...EMPTY_ADDRESS_VALUES, first_name: "Test", last_name: "Shopper" }}
      finished={{ contact: null, address: null }}
      initialLookup={null}
      states={STATES}
      account={{ name: "Test Shopper", email: "asha@example.com", saved: [], chosen: null }}
      labels={{ pay: "Pay ₹1,199", place: "Place order" }}
      delivery={{ name: "Standard delivery", fee: "₹99" }}
      choices={{
        online: "A secure payment window opens over this page.",
        cod: "Pay ₹1,199 in cash when the parcel comes.",
        codFee: "No extra fee",
      }}
      codBeforePin="Enter your PIN code to see if cash on delivery is available."
      pauseNotice={null}
      agreement={null}
      turnstile={null}
      {...over}
    />
  )
  const REFUSAL = "Your total is now ₹1,199. Check it, then press Pay again."

  beforeEach(() => {
    vi.mocked(lookupDeliveryPin).mockImplementation(async (_previous, data) => ({
      ok: true,
      pincode: String(data.get("postal_code")),
      ...{ state_code: "in-wb", district: "Kolkata", serviceable: true },
      delivery: { tone: "success", text: "We deliver there.", note: "We deliver there." },
      cod: { offered: true, reason: null },
    }))
    vi.mocked(startPayment).mockImplementation(async (_previous, data) => ({
      ok: false,
      code: "total_changed",
      message: REFUSAL,
      fields: addressValuesOf(data),
    }))
  })

  it("holds every field as it was typed after a refused Pay, and says nothing of the refusal", async () => {
    await open(checkout())
    await fill(TYPED)
    await press()
    expect(form().textContent).toContain(REFUSAL)

    await leaveAndComeBack()

    expect(held(names)).toEqual(TYPED)
    expect(form().textContent).not.toContain(REFUSAL)
  })

  it("holds what was typed without a press, and what was typed after the refusal, a field left empty too", async () => {
    await open(checkout())
    await fill({ ...TYPED, city: "" })
    await leaveAndComeBack()
    expect(held(names)).toEqual({ ...TYPED, city: "" })

    await press()
    const after = { phone: "9830012345", province: "", address_1: "House 22" }
    await fill(after)
    await leaveAndComeBack()
    expect(held(names)).toEqual({ ...TYPED, city: "", ...after })
  })

  /** Whether a phone hides a field, inside a section that it shows as a card (the class of it). */
  const isFolded = (name: string) => field(name).closest(".max-md\\:hidden") !== null
  /** The checkout of a bag that holds an address, which a phone folds. */
  const checkoutOfHeldAddress = () =>
    checkout({
      defaults: TYPED,
      finished: { contact: ["asha@example.com", TYPED.phone], address: "Asha Sen, Flat 4B" },
      initialLookup: {
        ok: true,
        pincode: TYPED.postal_code,
        ...{ state_code: "in-wb", district: "Kolkata", serviceable: true },
        delivery: { tone: "success", text: "We deliver there.", note: "We deliver there." },
        cod: { offered: true, reason: null },
      },
    })
  const change = (what: string) =>
    act(async () =>
      [...form().querySelectorAll("button")]
        .find((button) => button.textContent === `Change ${what}`)!
        .click()
    )

  it("keeps an address open on a phone that was opened with Change, so its card never says another than Pay sends", async () => {
    await open(checkoutOfHeldAddress())
    expect(isFolded("address_1")).toBe(true)
    await change("delivery address")
    await press()
    await fill({ address_1: "House 22" })
    await press()

    await leaveAndComeBack()

    expect(isFolded("address_1")).toBe(false)
    expect(isFolded("phone")).toBe(true)
    expect(field("address_1").value).toBe("House 22")
  })

  it("keeps an address open on a phone that the refusal opened", async () => {
    vi.mocked(startPayment).mockImplementation(async (_previous, data) => ({
      ok: false,
      code: "unserviceable_pincode",
      message: "We can't deliver to this PIN code if you pay this way.",
      fields: addressValuesOf(data),
    }))
    await open(checkoutOfHeldAddress())
    await press()
    await fill({ address_1: "House 22" })

    await leaveAndComeBack()

    expect(isFolded("address_1")).toBe(false)
    expect(isFolded("phone")).toBe(true)
  })

  describe("after an accepted Pay, whose window was closed", () => {
    const CONTACT = ["asha@example.com", "+91 98765 43210"]
    /** The page as the store draws it for the bag by now, which the return asks for (ADR 0196). */
    const drawnAgain = (over: Partial<ComponentProps<typeof CheckoutForm>>) =>
      router.refresh.mockImplementation(() => {
        page = checkout(over)
        root.render(<Activity mode="visible">{page}</Activity>)
      })

    beforeEach(async () => {
      vi.mocked(startPayment).mockImplementation(async (_previous, data) => ({
        ok: true,
        fields: addressValuesOf(data),
        attempt: {
          ...{ id: "pa_1", seconds_left: 582 },
          hold: "We're holding your pieces until 2:32 pm.",
        },
        handoff: {
          ...{ key: "rzp_test_1", order_id: "order_1", amount: 119900, currency: "INR" },
          prefill: { name: "Asha Sen", email: "asha@example.com", contact: "+919876543210" },
        },
      }))
      await open(checkout())
      await fill(TYPED)
      await press()
      // The answer's own redraw: the bag holds the address, and a phone folds it.
      await open(checkout({ finished: { contact: CONTACT, address: "Asha Sen, Flat 4B" } }))
      expect([isFolded("phone"), isFolded("address_1")]).toEqual([true, true])
    })

    it("holds what was typed, also once the store has drawn the page again with that address among the saved ones", async () => {
      const kept = { id: "caddr_1", name: "Asha Sen", line: "Flat 4B", pincode: TYPED.postal_code }
      drawnAgain({
        finished: { contact: CONTACT, address: "Asha Sen, Flat 4B" },
        account: { name: "Asha Sen", email: "asha@example.com", saved: [kept], chosen: kept.id },
      })

      await leaveAndComeBack()

      expect(router.refresh).toHaveBeenCalledOnce()
      expect(held(names)).toEqual(TYPED)
      expect([isFolded("phone"), isFolded("address_1")]).toEqual([true, true])
    })

    it("opens both on a phone once another tab has sent the bag elsewhere, so a card never says another address than Pay sends", async () => {
      drawnAgain({
        defaults: { ...TYPED, address_1: "House 22" },
        finished: { contact: CONTACT, address: "Asha Sen, House 22" },
      })

      await leaveAndComeBack()
      expect([isFolded("phone"), isFolded("address_1")]).toEqual([false, false])
      expect(held(names)).toEqual(TYPED)

      await leaveAndComeBack()
      expect([isFolded("phone"), isFolded("address_1")]).toEqual([false, false])
    })
  })
})

describe("an address's form, left and shown again", () => {
  const MISSING = "Enter your house, flat or building."
  const box = () => form().querySelector<HTMLInputElement>("[name=make_default]")!

  beforeEach(async () => {
    vi.mocked(lookupAddressPin).mockImplementation(async (_previous, data) => ({
      ok: true,
      pincode: String(data.get("postal_code")),
      ...{ state_code: "in-wb", district: "Kolkata", serviceable: true },
      delivery: { tone: "success", text: "We deliver there.", note: "We deliver there." },
      cod: { offered: true, reason: null },
    }))
    vi.mocked(saveAddress).mockImplementation(async (_previous, data) => ({
      ok: false,
      code: "invalid_address",
      message: "Fix 1 thing to continue",
      errors: { address_1: MISSING },
      fields: { ...addressValuesOf(data), make_default: String(data.get("make_default") ?? "") },
    }))
    await open(
      <AddressForm
        labelledBy="address-heading"
        addressId={null}
        defaults={EMPTY_ADDRESS_VALUES}
        initialLookup={null}
        states={STATES}
        defaultNote={null}
        cancelHref="/account/addresses"
      />
    )
  })

  it("holds every field and the default box as they were left after a refused save, and says nothing of the refusal", async () => {
    await fill({ ...TYPED, address_1: "" })
    await act(async () => box().click())
    await press()
    expect(form().textContent).toContain("Fix 1 thing to continue")
    expect(form().textContent).toContain(MISSING)

    await leaveAndComeBack()

    expect(held(names)).toEqual({ ...TYPED, address_1: "" })
    expect(box().checked).toBe(true)
    expect(form().textContent).not.toContain("Fix 1 thing to continue")
    expect(form().textContent).not.toContain(MISSING)
  })

  it("holds what was typed without a press, and what was changed after the refusal, the box too", async () => {
    await fill(TYPED)
    await act(async () => box().click())
    await leaveAndComeBack()
    expect(held(names)).toEqual(TYPED)
    expect(box().checked).toBe(true)

    await press()
    await fill({ address_1: "House 22", city: "" })
    await act(async () => box().click())
    await leaveAndComeBack()
    expect(held(names)).toEqual({ ...TYPED, address_1: "House 22", city: "" })
    expect(box().checked).toBe(false)
  })
})

describe("Sign in, left and shown again", () => {
  const NO_ANSWER = "We didn't hear back from the stall"
  const NO_MATCH = "That email and password don't match. Try again, or set a new password."
  /** Sign in's form, as the server draws it: on a visit that no refusal opened, or after one. */
  const signInForm = (over: Partial<ComponentProps<typeof SignInForm>> = {}) => (
    <SignInForm next="/account" email="" refusal={null} focusPassword={false} {...over} />
  )

  it("holds the email that was typed, and never the password", async () => {
    await open(signInForm())
    await fill({ email: "asha@example.com", password: "quiet lantern river" })

    await leaveAndComeBack()

    expect(held(["email", "password"])).toEqual({ email: "asha@example.com", password: "" })
  })

  it("holds the email after a press that got no answer, and says nothing of that press", async () => {
    vi.mocked(signIn).mockRejectedValue(new TypeError("Failed to fetch"))
    await open(signInForm())
    await fill({ email: "asha@example.com", password: "quiet lantern river" })
    await press()
    expect(form().textContent).toContain(NO_ANSWER)

    await leaveAndComeBack()

    expect(held(["email", "password"])).toEqual({ email: "asha@example.com", password: "" })
    expect(form().textContent).not.toContain(NO_ANSWER)
  })

  it("says nothing of a refusal that the page opened with, and holds its email", async () => {
    await open(signInForm({ email: "asha@example.com", refusal: { password: NO_MATCH } }))
    expect(form().textContent).toContain(NO_MATCH)
    expect(field("password").getAttribute("aria-invalid")).toBe("true")

    await leaveAndComeBack()

    expect(field("email").value).toBe("asha@example.com")
    expect(form().textContent).not.toContain(NO_MATCH)
    expect(field("password").hasAttribute("aria-invalid")).toBe(false)
    expect(field("password").hasAttribute("aria-describedby")).toBe(false)
  })

  it("says nothing of it either once the store has drawn the page again, with that refusal in its address", async () => {
    const refused = () => (
      <>
        <ThisVisit of="google">
          <p>We couldn&apos;t sign you in with Google.</p>
        </ThisVisit>
        {signInForm({ email: "asha@example.com", refusal: { password: NO_MATCH } })}
      </>
    )
    await open(refused())
    expect(document.body.textContent).toContain("We couldn't sign you in with Google.")

    await show("hidden")
    await open(refused())

    expect(document.body.textContent).not.toContain("We couldn't sign you in with Google.")
    expect(document.body.textContent).not.toContain(NO_MATCH)
  })

  it("doesn't bring that refusal back either, once a later press got no answer", async () => {
    vi.mocked(signIn).mockRejectedValue(new TypeError("Failed to fetch"))
    await open(signInForm({ email: "asha@example.com", refusal: { password: NO_MATCH } }))
    await fill({ password: "quiet lantern river" })
    await press()
    expect(form().textContent).not.toContain(NO_MATCH)

    await leaveAndComeBack()

    expect(form().textContent).not.toContain(NO_MATCH)
  })
})

describe("the forms that the server draws for nobody signed in, left and shown again", () => {
  type Page = (props: { searchParams: Promise<Record<string, string>> }) => Promise<ReactElement>
  const drawn = (page: Page) => page({ searchParams: Promise.resolve({}) })
  const registration = (email: string) => ({
    ...{ first_name: "Asha", last_name: "Sen", email, next: "/account", token: "a.b.c" },
  })
  const typed = { first_name: "Ashalata", last_name: "Sengupta", email: "a.sen@example.com" }

  it("Register holds the names and the email as they were typed, and nothing of them once it is drawn without them", async () => {
    vi.mocked(readRegistration).mockResolvedValue(registration("asha@example.com"))
    await open(await drawn(RegisterPage))
    await fill({ ...typed, password: "quiet lantern river" })
    await leaveAndComeBack()
    expect(held([...Object.keys(typed), "password"])).toEqual({ ...typed, password: "" })

    vi.mocked(readRegistration).mockResolvedValue(null)
    await open(await drawn(RegisterPage))
    expect(held(Object.keys(typed))).toEqual({ first_name: "", last_name: "", email: "" })
  })

  it("the code's page holds no code that was typed for another email", async () => {
    vi.mocked(readRegistration).mockResolvedValue(registration("asha@example.com"))
    await open(await drawn(ConfirmEmail))
    await fill({ code: "123456" })
    await leaveAndComeBack()
    expect(field("code").value).toBe("123456")

    vi.mocked(readRegistration).mockResolvedValue(registration("priya@example.com"))
    await open(await drawn(ConfirmEmail))
    expect(field("code").value).toBe("")
  })

  it("Forgot holds the email as it was typed, and nothing of it once it is drawn without one", async () => {
    vi.mocked(readTypedEmail).mockResolvedValue("asha@example.com")
    await open(await drawn(ForgotPasswordForm))
    await fill({ email: typed.email })
    await leaveAndComeBack()
    expect(field("email").value).toBe(typed.email)

    vi.mocked(readTypedEmail).mockResolvedValue(undefined)
    await open(await drawn(ForgotPasswordForm))
    expect(field("email").value).toBe("")
  })

  it("a new password is never held, shown or not", async () => {
    await open(
      <form>
        <PasswordField
          id="reset-password"
          autoComplete="new-password"
          maxLength={128}
          describedBy={undefined}
          invalid={false}
        />
      </form>
    )
    await fill({ password: "quiet lantern river" })
    await leaveAndComeBack()
    expect(field("password").value).toBe("")

    await act(async () => form().querySelector("button")!.click())
    expect(field("password").getAttribute("type")).toBe("text")
    await fill({ password: "quiet lantern river" })
    await leaveAndComeBack()
    expect(field("password").value).toBe("")
  })
})

// They hold nothing that was typed, and the bag has changed by the time that the shopper comes back.
describe("the bag's own presses, left and shown again", () => {
  const SOLD = "This piece has just sold."
  const refusal = { ok: false, code: "insufficient_inventory", message: SOLD } as const

  it("forgets what Add to bag answered", async () => {
    vi.mocked(addToBag).mockResolvedValue(refusal)
    await open(
      <AddToBag
        handle="sky-blue-floral-diary"
        variantId="variant_1"
        price="₹750"
        holdsAll={false}
        choice={null}
        barLine={null}
        terms={{ text: "You can't return this piece.", tone: "muted" }}
        oneAtATime={false}
        pauseNotice={null}
      />
    )
    await press()
    expect(document.body.textContent).toContain(SOLD)

    await leaveAndComeBack()

    expect(document.body.textContent).not.toContain(SOLD)
  })

  it("forgets what a line of the bag answered", async () => {
    vi.mocked(changeBagLine).mockResolvedValue({ ...refusal, line: "line_1" })
    const line = { id: "line_1", variant: "variant_1", title: "Sky blue floral diary" }
    await open(
      <BagForms lineIds={["line_1"]}>
        <BagLineForm
          line={{ ...line, quantity: 1, stepper: null, noticeId: null }}
          className="flex"
        />
      </BagForms>
    )
    await press()
    expect(document.body.textContent).toContain(SOLD)

    await leaveAndComeBack()

    expect(document.body.textContent).not.toContain(SOLD)
  })
})
