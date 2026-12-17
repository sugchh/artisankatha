import { EMAIL_CODE } from "@artisankatha/shared"
import type { ComponentProps, ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { isSignedIn } from "@/lib/data/account"
import { readRegistration } from "@/lib/medusa/cookies"

import ConfirmEmail from "./confirm/page"
import RegisterForm from "./page"

// Register as the server draws it, with the registration cookie and the action stubbed (ADR 0088).
// The old register-page.test.tsx comes whole. It drew the old page's request-time section,
// RegisterForm, so its import names this page that: the page is that section here. Two of its cases
// run: an email that has an account answered under the email, filled in again and never the
// password, and the focus on the refused field. Since lesson 119 its cases of Continue with Google,
// the line inside Instagram's browser and Google's answer run (ADR 0134): their lines of the
// security check moved into the security check's cases, and the 18+ line is gone, the Terms of sale
// saying it. The security check's cases run since lesson 120 (ADR 0135), with a site key the
// settings stub holds. The code step's cases run since lesson 118 (ADR 0130): its
// page is ConfirmEmail. The store's own cases put the rule's words under the password, the names'
// under both names, and a failure above the form, and send a shopper Medusa names on, so that read
// is stubbed (ADR 0133).

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return {
    ArrowLeftIcon: icon,
    CircleAlertIcon: icon,
    EyeIcon: icon,
    EyeOffIcon: icon,
    InfoIcon: icon,
    MailCheckIcon: icon,
    MailIcon: icon,
    ShieldCheckIcon: icon,
    TriangleAlertIcon: icon,
  }
})
vi.mock("next/image", () => ({
  default: ({ alt }: { alt: string }) => (
    // eslint-disable-next-line @next/next/no-img-element -- a test double for next/image
    <img src="/g.svg" alt={alt} />
  ),
}))
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: ComponentProps<"a">) => (
    <a href={String(href)} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("next/navigation", () => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`REDIRECT ${path}`)
  }),
}))
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
const userAgent = vi.hoisted(() => ({ value: "Mozilla/5.0 Chrome/124" }))
vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers({ "user-agent": userAgent.value })),
}))
vi.mock("@/lib/env", () => ({
  env: () => ({ public: { turnstileSiteKey: "1x00000000000000000000AA" } }),
}))
vi.mock("@/lib/medusa/cookies", () => ({ readRegistration: vi.fn() }))
vi.mock("@/lib/data/account", () => ({ isSignedIn: vi.fn() }))
vi.mock("@/lib/actions/register", () => ({
  register: vi.fn(),
  confirmCode: vi.fn(),
  resendCode: vi.fn(),
}))

const NOW = new Date("2026-10-17T10:00:00Z")

const render = async (
  section: (props: { searchParams: Promise<Record<string, string>> }) => Promise<ReactElement>,
  query: Record<string, string> = {}
) => renderToStaticMarkup(await section({ searchParams: Promise.resolve(query) }))

/** The ids of the fields that take the focus as the page loads. */
const focused = (markup: string) =>
  [...markup.matchAll(/<input[^>]*>/g)]
    .filter(([tag]) => tag.includes('autofocus=""'))
    .map(([tag]) => tag.match(/id="([^"]+)"/)?.[1])

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ["Date"], now: NOW })
  userAgent.value = "Mozilla/5.0 Chrome/124"
  vi.mocked(readRegistration).mockResolvedValue(null)
  vi.mocked(isSignedIn).mockResolvedValue(false)
})

describe("RegisterForm", () => {
  it("offers Google, then the email form with the shared rule as the password's hint, and no 18+ line: the Terms of sale say it", async () => {
    const markup = await render(RegisterForm, { next: "/checkout" })

    expect(markup).toContain('href="/login/google?next=%2Fcheckout"')
    expect(markup).toContain(">or with your email<")
    for (const name of ["first_name", "last_name", "email", "password"]) {
      expect(markup).toContain(`name="${name}"`)
    }
    expect(markup).toContain('autoComplete="new-password"')
    expect(markup).toContain(">8 to 128 characters. Avoid common passwords and your email.<")
    expect(markup).toContain('aria-label="Show password" aria-pressed="false"')
    expect(markup).toContain(`>${EMAIL_CODE.digits}-digit</span> code to confirm the address.`)
    // ADR 0134: the owner keeps the age rule in the Terms of sale, so the form has no 18+ line,
    // where the old page had one beside Create account.
    expect(markup).not.toContain("18 or over")
    expect(markup).toContain('<input type="hidden" name="next" value="/checkout"/>')
    expect(markup).toContain('href="/login?next=%2Fcheckout"')
  })

  it("leaves the security check's row out until the shopper first touches the form (ADR-318)", async () => {
    const markup = await render(RegisterForm)

    // From the case that offers Google (ADR 0134).
    expect(markup).toContain('name="turnstile_token"')
    expect(markup).toContain('<input type="hidden" name="turnstile_token" value=""/>')
    expect(markup).not.toContain('role="status"')
    expect(markup).not.toContain("security check")
  })

  it("puts the line naming the app in Google's place inside Instagram's browser", async () => {
    userAgent.value = "Mozilla/5.0 (iPhone) Instagram 312.0"

    const markup = await render(RegisterForm)

    expect(markup).toContain("Google sign-in doesn&#x27;t work inside Instagram.")
    expect(markup).not.toContain("/login/google")
    expect(markup).not.toContain("or with your email")
  })

  it("answers an email that has an account under the email, filled in again, and never the password", async () => {
    vi.mocked(readRegistration).mockResolvedValue({
      first_name: "Asha",
      last_name: "Sen",
      email: "asha@example.com",
      next: "/account",
    })

    const markup = await render(RegisterForm, { error: "account_exists" })

    expect(markup).toMatch(
      /id="register-email"[^>]*aria-invalid="true"[^>]*aria-describedby="register-email-error"/
    )
    expect(markup).toContain(
      "There&#x27;s already an account with this email. Sign in, or set a new password."
    )
    expect(markup).toContain('value="Asha"')
    expect(markup).toContain('value="asha@example.com"')
    expect(markup).not.toMatch(/name="password"[^>]*value=/)
  })

  it("says an email signs in with Google, a password the rule refuses under the password, and a refused check above the form", async () => {
    expect(await render(RegisterForm, { error: "signs_in_with_google" })).toContain(
      "This email signs in with Google."
    )
    expect(await render(RegisterForm, { error: "password_common" })).toMatch(
      /id="register-password-error"[^>]*>.*That password is too common/
    )
    // A key the page does not know says nothing.
    expect(await render(RegisterForm, { error: "<script>" })).not.toContain('role="alert"')
  })

  it("puts a refused security check above the form", async () => {
    // From the case that says an email signs in with Google (ADR 0134).
    const refused = await render(RegisterForm, { error: "turnstile_failed" })
    expect(refused).toMatch(/role="alert".*couldn&#x27;t check that you&#x27;re a person/)
  })

  it("takes the focus to the refused field as the page comes back, the first name missing for the names, and nowhere without a refusal", async () => {
    expect(focused(await render(RegisterForm, { error: "account_exists" }))).toEqual([
      "register-email",
    ])
    expect(focused(await render(RegisterForm, { error: "password_common" }))).toEqual([
      "register-password",
    ])
    expect(focused(await render(RegisterForm, { error: "names_missing" }))).toEqual([
      "register-first-name",
    ])
    vi.mocked(readRegistration).mockResolvedValue({
      first_name: "Asha",
      last_name: "",
      email: "asha@example.com",
      next: "/account",
    })
    expect(focused(await render(RegisterForm, { error: "names_missing" }))).toEqual([
      "register-last-name",
    ])
    // ADR 0135: a refused security check is said above the form, so, as after any failure there,
    // the focus goes to the password, which comes back empty (ADR 0088). The old page focused none.
    expect(focused(await render(RegisterForm, { error: "turnstile_failed" }))).toEqual([
      "register-password",
    ])
    expect(focused(await render(RegisterForm))).toEqual([])
  })
})

describe("Register's refusals by field", () => {
  const typed = {
    first_name: "Asha",
    last_name: "Sen",
    email: "asha@example.com",
    next: "/account",
  }

  it("puts a password the rule refuses under the password, after the rule as its hint", async () => {
    vi.mocked(readRegistration).mockResolvedValue(typed)

    const markup = await render(RegisterForm, { error: "password_contains_email" })

    expect(markup).toMatch(
      /id="register-password"[^>]*aria-invalid="true" aria-describedby="register-password-hint register-password-error"/
    )
    expect(markup).toMatch(
      /id="register-password-hint"[^>]*>8 to 128 characters\. Avoid common passwords and your email\.</
    )
    expect(markup).toMatch(/id="register-password-error"[^>]*>.*doesn&#x27;t contain your email/)
    expect(markup).toContain('value="Sen"')
    expect(markup).not.toContain('role="alert"')
  })

  it("puts the names' refusal under both names, marked on the one left empty only", async () => {
    vi.mocked(readRegistration).mockResolvedValue({ ...typed, last_name: "" })

    const markup = await render(RegisterForm, { error: "names_missing" })

    expect(markup).toContain(">Enter your first and last name.</p>")
    expect(markup).toMatch(/id="register-last-name"[^>]*aria-describedby="register-names-error"/)
    expect(markup.match(/aria-describedby="register-names-error"/g)).toHaveLength(1)
    expect(markup).not.toMatch(/id="register-first-name"[^>]*aria-invalid="true"/)
    expect(markup).toMatch(/id="register-last-name"[^>]*aria-invalid="true"/)
  })

  it("says a failure above the form as an alert, with the focus in the empty password, and keeps a page to return to on this site only", async () => {
    const failed = await render(RegisterForm, { error: "failed", next: "/checkout" })

    expect(failed).toMatch(
      /role="alert"[^>]*id="register-failed">.*We couldn&#x27;t create your account just now/
    )
    expect(failed).not.toContain('aria-invalid="true"')
    expect(failed).toMatch(
      /id="register-password"[^>]*autofocus=""[^>]*aria-describedby="register-failed register-password-hint"/
    )
    expect(failed).toContain('<input type="hidden" name="next" value="/checkout"/>')
    const elsewhere = await render(RegisterForm, { next: "//evil.example/" })
    expect(elsewhere).toContain('<input type="hidden" name="next" value="/account"/>')
  })

  // The store's own case (ADR 0091): Register's limit on tries is said in the failure's place.
  it("says to wait up to an hour above the form when the limit refuses, with no field marked wrong", async () => {
    const wait = await render(RegisterForm, { error: "wait" })

    expect(wait).toMatch(
      /role="alert"[^>]*id="register-failed">.*That&#x27;s a lot of tries\. Wait up to an hour, then try again\./
    )
    expect(wait).not.toContain('aria-invalid="true"')
    expect(focused(wait)).toEqual(["register-password"])
  })
})

describe("Register for a shopper already signed in", () => {
  it("sends a shopper Medusa names on to the page asked for, or to the account, before any form", async () => {
    vi.mocked(isSignedIn).mockResolvedValue(true)
    await expect(render(RegisterForm)).rejects.toThrow("REDIRECT /account")
    await expect(render(RegisterForm, { next: "/checkout" })).rejects.toThrow("REDIRECT /checkout")
    await expect(render(RegisterForm, { next: "/login" })).rejects.toThrow("REDIRECT /account")
  })
})

describe("ConfirmEmail", () => {
  const kept = {
    first_name: "Asha",
    last_name: "Sen",
    email: "asha@example.com",
    next: "/account",
    token: "registration-token",
  }

  it("says where the code went, takes it in one field and counts down to a new one", async () => {
    vi.mocked(readRegistration).mockResolvedValue({ ...kept, sent_at: NOW.getTime() / 1000 - 18 })

    const markup = await render(ConfirmEmail)

    expect(markup).toContain("Check your email")
    expect(markup).toContain(`>${EMAIL_CODE.digits}-digit</span> code to`)
    expect(markup).toContain(">asha@example.com</span>")
    const field = markup.match(/<input id="register-code"[^>]*>/)?.[0] ?? ""
    for (const attribute of [
      'name="code"',
      'inputMode="numeric"',
      'autoComplete="one-time-code"',
      `maxLength="${EMAIL_CODE.digits}"`,
      `pattern="[0-9]{${EMAIL_CODE.digits}}"`,
    ]) {
      expect(field).toContain(attribute)
    }
    // ADR 0130: a still line, where the old page counted the seconds.
    expect(markup).toContain("You can ask for a new code in a minute.")
    expect(markup).not.toContain("Send a new code")
    expect(markup).toContain('href="/register"')
  })

  it("puts a wrong code's refusal under the field, and offers a new code once the minute is up", async () => {
    vi.mocked(readRegistration).mockResolvedValue({ ...kept, sent_at: NOW.getTime() / 1000 - 75 })

    const markup = await render(ConfirmEmail, { error: "code" })

    expect(markup).toMatch(/id="register-code"[^>]*aria-invalid="true"/)
    expect(focused(markup)).toEqual(["register-code"])
    expect(markup).toContain("That code is wrong or has expired.")
    expect(markup).toContain(">Send a new code<")
  })

  it("starts again on Register without a registration to confirm", async () => {
    vi.mocked(readRegistration).mockResolvedValue({ ...kept, token: undefined })

    await expect(render(ConfirmEmail)).rejects.toThrow("REDIRECT /register")
  })
})
