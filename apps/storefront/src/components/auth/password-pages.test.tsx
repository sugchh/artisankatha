import { FetchError } from "@medusajs/js-sdk"
import type { ComponentProps, ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { generateMetadata } from "@/app/reset-password/page"
import { useGuardedActionState } from "@/lib/action-state"
import { isSignedIn } from "@/lib/data/account"
import { isLinkDone, readPayingAttempt, readResetToken, readTypedEmail } from "@/lib/medusa/cookies"
import { reportFailure } from "@/lib/report"

import { ForgotPasswordForm } from "./forgot-password-page"
import { ResetPasswordForm } from "./reset-password-page"
import { SignInChoice } from "./sign-in-page"

// Sign in's email form, Forgot and Reset (04 E.4.9, E.4.10, TMA.3; ADR-226,
// ADR-230), their request-time sections rendered as the server renders
// them, with the request, the cookies and the actions stubbed: the email
// form under Continue with Google, kept filled in after a refusal and never
// the password; one neutral line under the password; Forgot's form with its
// security check and its one answer naming the email typed; and Reset's
// form for the link's email, or the expired link offering a new one.
//
// The old file comes whole (ADR 0092). Since lesson 119 every Sign in case runs: the page with
// Google, whose email field says username rather than email (ADR 0134), and the line inside
// Instagram's browser. Since lesson 118 Forgot's and Reset's cases run (ADR 0131), and since lesson
// 120 the three of Forgot's that read the security check (ADR 0135). The store's own cases draw
// Forgot's link back to Sign in and the limit's words. The limit's words say how long, 15 minutes,
// in place of the old "a moment" (ADR 0093). Sign in asks Medusa whether the shopper is signed in,
// to send one who is on, so that read is stubbed and a redirect throws its path (ADR 0133). Reset
// asks the backend what became of the link, so the client's one call is stubbed too (ADR 0215).

// Reset reads the link's claims through lib/password, whose calls are server-only.
vi.mock("server-only", () => ({}))
vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return {
    ArrowLeftIcon: icon,
    CircleAlertIcon: icon,
    EyeIcon: icon,
    EyeOffIcon: icon,
    InfoIcon: icon,
    LockIcon: icon,
    MailCheckIcon: icon,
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
vi.mock("@/lib/medusa/cookies", () => ({
  readTypedEmail: vi.fn(),
  readResetToken: vi.fn(),
  readPayingAttempt: vi.fn(),
  isLinkDone: vi.fn(),
  linkMark: () => "its-mark",
}))
const backend = vi.hoisted(() => ({ answer: vi.fn() }))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: () => ({ client: { fetch: backend.answer } }) }))
vi.mock("@/lib/report", () => ({ reportFailure: vi.fn() }))
vi.mock("@/lib/data/account", () => ({ isSignedIn: vi.fn() }))
vi.mock("@/lib/actions/password", () => ({
  signIn: vi.fn(),
  requestReset: vi.fn(),
  saveResetPassword: vi.fn(),
}))
vi.mock("@/lib/action-state", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/action-state")>()),
  useGuardedActionState: vi.fn(),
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

/** A password link's token for an email, live for its 15 minutes from NOW unless told otherwise. */
const resetToken = (email: string, exp = NOW.getTime() / 1000 + 900) =>
  `header.${Buffer.from(JSON.stringify({ purpose: "reset", entity_id: email, exp })).toString("base64url")}.signature`

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ["Date"], now: NOW })
  userAgent.value = "Mozilla/5.0 Chrome/124"
  vi.mocked(readTypedEmail).mockResolvedValue(undefined)
  vi.mocked(readResetToken).mockResolvedValue(undefined)
  vi.mocked(readPayingAttempt).mockResolvedValue(undefined)
  vi.mocked(isLinkDone).mockResolvedValue(false)
  backend.answer.mockResolvedValue({ link: "live" })
  vi.mocked(isSignedIn).mockResolvedValue(false)
  // Sign in's form before any answer; the static renderer writes a path for its dispatcher.
  vi.mocked(useGuardedActionState).mockReturnValue([null, "/sign-in" as never, false])
})

describe("SignInChoice", () => {
  it("offers Google, then the email and the current password, Forgot your password and Sign in", async () => {
    const markup = await render(SignInChoice, { next: "/checkout" })

    expect(markup).toContain("Continue with Google")
    expect(markup).toContain(">or<")
    // The email field says username, as password managers read it (ADR 0092, ADR 0134).
    expect(markup).toMatch(
      /<input[^>]*name="email"[^>]*autoComplete="username"|<input[^>]*autoComplete="username"[^>]*name="email"/
    )
    expect(markup).toContain('autoComplete="current-password"')
    expect(markup).toContain('name="next" value="/checkout"')
    expect(markup).toContain('href="/forgot-password"')
    expect(markup).toContain(">Sign in</button>")
    expect(markup).not.toContain("turnstile")
  })

  it("heads the page for checking out when Check out sent the shopper here, with no way to buy without an account", async () => {
    const markup = await render(SignInChoice, { next: "/checkout" })
    expect(markup).toMatch(/<h1 class="[^"]*">Sign in to check out<\/h1>/)
    expect(markup).toContain("Your bag is still here.")
    expect(markup).not.toContain("See your orders")
    expect(markup).not.toContain("without an account")
  })

  it("heads the page Sign in, with what an account is for, from anywhere else", async () => {
    for (const query of [{}, { next: "/account/addresses" }] as Record<string, string>[]) {
      const markup = await render(SignInChoice, query)
      expect(markup).toMatch(/<h1 class="[^"]*">Sign in<\/h1>/)
      expect(markup).toContain("See your orders and their invoices in one place.")
      expect(markup).not.toContain("Your bag is still here.")
    }
  })

  it("puts the one neutral line under the password, with the email kept and the password never", async () => {
    vi.mocked(readTypedEmail).mockResolvedValue("asha@example.com")

    const markup = await render(SignInChoice, { error: "invalid_credentials" })

    expect(markup).toContain('value="asha@example.com"')
    expect(markup).toContain(
      "That email and password don&#x27;t match. Try again, or set a new password."
    )
    expect(markup).toMatch(/aria-invalid="true"[^>]*aria-describedby="sign-in-password-error"/)
  })

  it("takes the focus to the refused field, as the page comes back, and nowhere without a refusal", async () => {
    expect(focused(await render(SignInChoice, { error: "invalid_credentials" }))).toEqual([
      "sign-in-password",
    ])
    expect(focused(await render(SignInChoice, { error: "rate_limited" }))).toEqual([])
    expect(focused(await render(SignInChoice))).toEqual([])
  })

  it("says to wait above the form once the limit is spent, and says nothing for a key it does not know", async () => {
    expect(await render(SignInChoice, { error: "rate_limited" })).toContain(
      "That&#x27;s a lot of tries. Wait up to 15 minutes, then try again."
    )
    expect(await render(SignInChoice, { error: "<script>" })).not.toContain('role="alert"')
  })

  it("keeps the email typed and shows the connection notice over the fields when Sign in got no answer", async () => {
    vi.mocked(readTypedEmail).mockResolvedValue("asha@example.com")
    vi.mocked(useGuardedActionState).mockReturnValue([
      {
        ok: false,
        code: "connection_failed",
        message: "Check your connection, then try again.",
        email: "meera@example.com",
      },
      "/sign-in" as never,
      false,
    ])

    const markup = await render(SignInChoice)

    expect(markup).toMatch(
      /<form [^>]*action="\/sign-in"><div role="status" aria-atomic="true"[^>]*><div data-slot="notice" class="[^"]*\bbg-rani-soft\b[^"]*" tabindex="-1"><svg[^>]*><\/svg><p><span class="block font-bold">We didn(&#x27;|')t hear back from the stall<\/span> <span class="block text-small">Check your connection, then try again\.<\/span><\/p><\/div><\/div>/
    )
    // What was typed in this form, not the cookie's older address.
    expect(markup).toContain('value="meera@example.com"')
    expect(markup).not.toContain('value="asha@example.com"')
  })

  it("inside Instagram's browser keeps the email form under the line that names the app", async () => {
    userAgent.value = "Mozilla/5.0 Instagram 352.0.0.40.104 Android"

    const markup = await render(SignInChoice)

    expect(markup).toContain("Google sign-in doesn&#x27;t work inside Instagram.")
    expect(markup).not.toContain("Continue with Google")
    expect(markup).toContain('autoComplete="current-password"')
  })
})

describe("SignInChoice, the store's own", () => {
  it("after a Google sign-in that didn't finish, the notice describes Continue with Google, which takes the focus", async () => {
    const markup = await render(SignInChoice, { error: "google" })

    expect(markup).toContain(
      "We couldn&#x27;t sign you in with Google. Please try again, or use your email and password."
    )
    expect(markup).toMatch(/<a[^>]*aria-describedby="sign-in-refusal"[^>]*autofocus=""[^>]*>/i)
    expect(markup).not.toMatch(/name="password"[^>]*aria-describedby="sign-in-refusal"/)
  })

  it("answers the Admin's email under the email, kept and focused, and nothing under the password", async () => {
    vi.mocked(readTypedEmail).mockResolvedValue("owner@example.com")

    const markup = await render(SignInChoice, { error: "admin_email" })

    expect(markup).toContain('value="owner@example.com"')
    expect(markup).toMatch(/aria-invalid="true"[^>]*aria-describedby="sign-in-email-error"/)
    expect(markup).toContain("This email signs in to Admin. Use another email to shop.")
    expect(markup).not.toContain("sign-in-password-error")
    expect(focused(markup)).toEqual(["sign-in-email"])
  })

  it("says the session ended above the form once /login/ended dropped it", async () => {
    const markup = await render(SignInChoice, { session: "ended" })
    expect(markup).toContain("You&#x27;ve been signed out.")
    expect(markup).toContain("Sign in again to carry on.")
    expect(markup).not.toContain('role="alert"')
    expect(await render(SignInChoice)).not.toContain("Sign in again to carry on.")
    expect(await render(SignInChoice, { session: "ended", error: "rate_limited" })).not.toContain(
      "Sign in again to carry on."
    )
  })

  // The store's own (ADR 0204).
  it("says that the payment is being checked where signing in leads back to it, in place of the session's end, and never beside a refusal", async () => {
    const next = "/order/confirmed/pending?attempt=pa_1"
    const checking = "We&#x27;re checking your payment."
    vi.mocked(readPayingAttempt).mockResolvedValue("pa_1")

    for (const query of [{ next }, { next, session: "ended" }] as Record<string, string>[]) {
      const markup = await render(SignInChoice, query)
      expect(markup).toContain(checking)
      expect(markup).toContain("Sign in to see your order, and don&#x27;t pay again.")
      expect(markup).not.toContain('role="alert"')
      expect(markup).not.toContain("You&#x27;ve been signed out.")
    }
    for (const error of ["rate_limited", "invalid_credentials"]) {
      expect(await render(SignInChoice, { next, error })).not.toContain(checking)
    }
    // Any other way to Sign in: the store's own pages, and another payment's.
    for (const elsewhere of [
      {},
      { next: "/checkout" },
      { next: "/order/confirmed/pending" },
      { next: "/order/confirmed/pending?attempt=pa_2" },
    ] as Record<string, string>[]) {
      expect(await render(SignInChoice, elsewhere)).not.toContain(checking)
    }
    vi.mocked(readPayingAttempt).mockResolvedValue(undefined)
    const unmarked = await render(SignInChoice, { next, session: "ended" })
    expect(unmarked).not.toContain(checking)
    expect(unmarked).toContain("You&#x27;ve been signed out.")
  })

  it("sends a shopper Medusa names on to the page asked for, or to the account, before any form", async () => {
    vi.mocked(isSignedIn).mockResolvedValue(true)
    await expect(render(SignInChoice)).rejects.toThrow("REDIRECT /account")
    await expect(render(SignInChoice, { next: "/checkout" })).rejects.toThrow("REDIRECT /checkout")
    // Sign in's own path, or another site's, would start again: the account instead.
    await expect(render(SignInChoice, { next: "/register" })).rejects.toThrow("REDIRECT /account")
    await expect(render(SignInChoice, { next: "//elsewhere.example" })).rejects.toThrow(
      "REDIRECT /account"
    )
    // A link that says the session ended can't tell a signed-in shopper otherwise.
    await expect(render(SignInChoice, { session: "ended" })).rejects.toThrow("REDIRECT /account")
  })
})

describe("ForgotPasswordForm", () => {
  it("asks for the email, with the security check's field, and Send the link", async () => {
    vi.mocked(readTypedEmail).mockResolvedValue("asha@example.com")

    const markup = await render(ForgotPasswordForm)

    expect(markup).toContain('value="asha@example.com"')
    expect(markup).toContain('<input type="hidden" name="turnstile_token" value=""/>')
    expect(markup).toContain(">Send the link<")
  })

  it("leaves the security check's row out until the shopper first touches the form (ADR-318)", async () => {
    const markup = await render(ForgotPasswordForm)

    expect(markup).not.toContain('role="status"')
    expect(markup).not.toContain("security check")
  })

  it("gives the one answer, naming the email typed, whatever the outcome", async () => {
    vi.mocked(readTypedEmail).mockResolvedValue("asha@example.com")

    const markup = await render(ForgotPasswordForm, { sent: "1" })

    expect(markup).toContain('role="status"')
    expect(markup).toContain(
      'If there&#x27;s an account with <span class="font-bold wrap-anywhere">asha@example.com</span>, a link to choose a new password is on its way. It works for 15 minutes.'
    )
    expect(markup).not.toContain(">Send the link<")
    expect(markup).toContain('href="/forgot-password"')
  })

  it("puts a refusal under the email or above the form", async () => {
    expect(await render(ForgotPasswordForm, { error: "email_invalid" })).toMatch(
      /aria-invalid="true"[^>]*aria-describedby="forgot-email-error"/
    )
    expect(await render(ForgotPasswordForm, { error: "turnstile_failed" })).toContain(
      'role="alert"'
    )
  })

  it("takes the focus to a refused email, and nowhere without a refusal", async () => {
    expect(focused(await render(ForgotPasswordForm, { error: "email_invalid" }))).toEqual([
      "forgot-email",
    ])
    expect(focused(await render(ForgotPasswordForm))).toEqual([])
  })
})

// The store's own cases: the link back to Sign in, and the limit's words.
describe("ForgotPasswordForm, the store's own", () => {
  it("links back to Sign in, and says how long to wait once the limit is spent", async () => {
    expect(await render(ForgotPasswordForm)).toContain('href="/login"')
    const limited = await render(ForgotPasswordForm, { error: "rate_limited" })
    expect(limited).toContain('role="alert"')
    expect(limited).toContain("Wait up to an hour")
  })
})

describe("ResetPasswordForm", () => {
  it("asks for a new password for the link's email, with the shared rule and the note that it signs other devices out", async () => {
    vi.mocked(readResetToken).mockResolvedValue(resetToken("asha@example.com"))

    const markup = await render(ResetPasswordForm)

    expect(markup).toContain("Choose a new password")
    expect(markup).toContain("asha@example.com")
    expect(markup).toContain('autoComplete="new-password"')
    expect(markup).toContain("8 to 128 characters. Avoid common passwords and your email.")
    expect(markup).toContain("Saving it signs you out on every other phone and computer.")
    expect(markup).toContain(">Save password<")
  })

  it("puts the rule's refusal under the field", async () => {
    vi.mocked(readResetToken).mockResolvedValue(resetToken("asha@example.com"))

    const markup = await render(ResetPasswordForm, { error: "password_common" })

    expect(markup).toContain("That password is too common.")
    expect(markup).toMatch(/aria-invalid="true"[^>]*aria-describedby="[^"]*reset-password-error/)
    expect(focused(markup)).toEqual(["reset-password"])
  })

  it("takes the focus nowhere without a refusal", async () => {
    vi.mocked(readResetToken).mockResolvedValue(resetToken("asha@example.com"))

    expect(focused(await render(ResetPasswordForm))).toEqual([])
  })

  it("offers a new link for a link past its 15 minutes or none", async () => {
    vi.mocked(readResetToken).mockResolvedValueOnce(
      resetToken("asha@example.com", NOW.getTime() / 1000)
    )
    for (const markup of [await render(ResetPasswordForm), await render(ResetPasswordForm)]) {
      expect(markup).toContain("This link has expired")
      expect(markup).toContain('href="/forgot-password"')
      expect(markup).not.toContain(">Save password<")
    }
  })
})

// The store's own cases (ADR 0215): what Reset says of a link that can't save any more, as it opens.
describe("ResetPasswordForm, for a link that can't be used", () => {
  /** What a shopper reads, in order, and where each link goes. */
  const reads = (markup: string) => {
    const plain = (html: string) =>
      html
        .replace(/<[^>]*>/g, "\n")
        .replaceAll("&#x27;", "'")
        .replace(/ *\n[ \n]*/g, "\n")
        .trim()
    return {
      text: plain(markup).split("\n"),
      links: [...markup.matchAll(/<a href="([^"]*)"[^>]*>(.*?)<\/a>/g)].map(([, href, label]) => [
        plain(label!),
        href,
      ]),
    }
  }

  const opened = (answer: "used" | "replaced" | "refused") => {
    vi.mocked(readResetToken).mockResolvedValue(resetToken("asha@example.com"))
    if (answer === "refused") {
      backend.answer.mockRejectedValue(new FetchError("Invalid token", "", 401))
    } else backend.answer.mockResolvedValue({ link: answer })
  }

  it("says a used link is used, and that the new password signs in", async () => {
    opened("used")
    expect(reads(await render(ResetPasswordForm))).toEqual({
      text: [
        "This link has already been used",
        "A link works once. Your new password is already saved, so sign in with it.",
        "Sign in",
        "Forgot your new password?",
        "Send a new link",
      ],
      links: [
        ["Sign in", "/login"],
        ["Send a new link", "/forgot-password"],
      ],
    })
    expect((await generateMetadata()).title).toBe("This link has already been used")
  })

  it("sends a signed-in shopper with a used link to the account", async () => {
    opened("used")
    vi.mocked(isSignedIn).mockResolvedValue(true)
    expect(reads(await render(ResetPasswordForm))).toEqual({
      text: [
        "This link has already been used",
        "A link works once. Your new password is saved, and you're signed in.",
        "Go to your account",
        "Want to change it again?",
        "Send a new link",
      ],
      links: [
        ["Go to your account", "/account"],
        ["Send a new link", "/forgot-password"],
      ],
    })
  })

  it("points a replaced link at the latest email, signed in or not, with no main button to cancel it", async () => {
    opened("replaced")
    for (const signedIn of [false, true]) {
      vi.mocked(isSignedIn).mockResolvedValue(signedIn)
      expect(reads(await render(ResetPasswordForm))).toEqual({
        text: [
          "This link has been replaced",
          "We've sent you a newer one, and only that one works. Open our latest email to use it.",
          "Can't find it?",
          "Send a new link",
        ],
        links: [["Send a new link", "/forgot-password"]],
      })
    }
    expect((await generateMetadata()).title).toBe("This link has been replaced")
  })

  it("says a link the backend refuses has expired, as one past its time, with the way in that fits", async () => {
    opened("refused")
    const words = [
      "This link has expired",
      "A link works once, within 15 minutes. Ask for a new one and use it soon.",
      "Send a new link",
      "Saved your new password already?",
    ]
    expect(reads(await render(ResetPasswordForm))).toEqual({
      text: [...words, "Sign in"],
      links: [
        ["Send a new link", "/forgot-password"],
        ["Sign in", "/login"],
      ],
    })
    expect((await generateMetadata()).title).toBe("This link has expired")

    vi.mocked(isSignedIn).mockResolvedValue(true)
    vi.mocked(readResetToken).mockResolvedValue(undefined)
    expect(reads(await render(ResetPasswordForm))).toEqual({
      text: [...words, "Go to your account"],
      links: [
        ["Send a new link", "/forgot-password"],
        ["Go to your account", "/account"],
      ],
    })
  })

  it("asks nothing about a link past its 15 minutes: it has expired, used or not", async () => {
    opened("used")
    vi.mocked(readResetToken).mockResolvedValue(
      resetToken("asha@example.com", NOW.getTime() / 1000)
    )
    expect(await render(ResetPasswordForm)).toContain("This link has expired")
    expect(backend.answer).not.toHaveBeenCalled()
  })

  it("waits a second and a half at the most to hear who is signed in, and for a replaced link not at all", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout"], now: NOW })
    vi.mocked(isSignedIn).mockReturnValue(new Promise(() => {}))
    const drawn = async (ms: number) => {
      let markup = "waiting"
      void render(ResetPasswordForm).then((html) => (markup = html))
      await vi.advanceTimersByTimeAsync(ms)
      return markup
    }

    opened("used")
    expect(await drawn(1_499)).toBe("waiting")
    expect(await drawn(1_500)).toContain("so sign in with it.")
    opened("replaced")
    expect(await drawn(0)).toContain("This link has been replaced")
  })

  it("shows the form when the backend doesn't answer, for Save to decide, and reports it", async () => {
    const late = new DOMException("The operation was aborted due to timeout", "TimeoutError")
    vi.mocked(readResetToken).mockResolvedValue(resetToken("asha@example.com"))
    backend.answer.mockRejectedValue(late)

    expect(await render(ResetPasswordForm)).toContain(">Save password<")
    expect((await generateMetadata()).title).toBe("Choose a new password")
    expect(reportFailure).toHaveBeenCalledWith("password_link_check_failed", late)
  })

  it("never brings the form back for a link Save is done with, and gives its reason once it can", async () => {
    vi.mocked(readResetToken).mockResolvedValue(resetToken("asha@example.com"))
    vi.mocked(isLinkDone).mockResolvedValue(true)
    backend.answer.mockRejectedValueOnce(new FetchError("Bad Gateway", "", 502))
    expect(await render(ResetPasswordForm)).toContain("This link has expired")

    backend.answer.mockResolvedValueOnce({ link: "used" })
    expect(await render(ResetPasswordForm)).toContain("This link has already been used")
  })
})
