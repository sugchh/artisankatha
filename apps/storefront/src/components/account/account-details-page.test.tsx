import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { LOADER, onceReady, whileItWaits } from "@/components/feedback/page-loader.fixtures"
import { readAccount, readForAccount, readSignInMethods, type Account } from "@/lib/data/account"

import { AccountDetails, AccountDetailsPage, SignedInAs } from "./account-details-page"

// Details (04 TMA.5, E.4.9; ADR-226), rendered as the server renders its
// request-time section with the account's readers stubbed: the name and the
// mobile number in the form, the email read-only with its line, Google
// connected or Connect Google with its answers (ADR-325), a Password row
// only for an account with a password, Change password's confirm step with
// the security check and its answers, the save's answers, every section's
// heading an h2, and the page ending with Sign out, naming the account's
// email (ADR-324).
//
// The old file comes whole (ADR 0136), its site key read through a stub the store's own cases can
// empty. They show no security check where the store has no site key (ADR 0135), and a name with a
// hidden character refused in the shared rule's words.

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return {
    CheckIcon: icon,
    CircleAlertIcon: icon,
    LockIcon: icon,
    LogOutIcon: icon,
    MailCheckIcon: icon,
    MapPinIcon: icon,
    ShieldCheckIcon: icon,
    ShoppingBagIcon: icon,
    UserRoundIcon: icon,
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
vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
const site = vi.hoisted(() => ({
  turnstileSiteKey: "1x00000000000000000000AA" as string | undefined,
}))
vi.mock("@/lib/env", () => ({ env: () => ({ public: site }) }))
vi.mock("@/lib/data/account", () => ({
  readAccount: vi.fn(),
  readSignInMethods: vi.fn(),
  readForAccount: vi.fn(async (_here: string, read: (session: unknown) => unknown) =>
    read({ token: "jwt", customerId: "cus_1" })
  ),
}))
vi.mock("@/lib/actions/account", () => ({ saveDetails: "/save-details", signOut: "/sign-out" }))
vi.mock("@/lib/actions/password", () => ({ changePassword: "/change-password" }))

const priya: Account = {
  email: "priya.sen@example.com",
  first_name: "Priya",
  last_name: "Sen",
  name: "Priya Sen",
  phone: "+919830012345",
  addresses: [],
}

const render = async (query: Record<string, string> = {}) =>
  renderToStaticMarkup(await AccountDetails({ searchParams: Promise.resolve(query) }))

const page = <AccountDetailsPage searchParams={Promise.resolve({})} />

/** The h2 headings in the order a screen reader meets them. */
const headings = (markup: string) =>
  [...markup.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map(([, heading]) => heading)

/** The words as a reader reads them, without the markup. */
const words = (markup: string) => markup.replace(/<[^>]+>/g, "").replaceAll("&#x27;", "'")

beforeEach(() => {
  vi.clearAllMocks()
  site.turnstileSiteKey = "1x00000000000000000000AA"
  vi.mocked(readAccount).mockResolvedValue(priya)
  vi.mocked(readSignInMethods).mockResolvedValue({ google: true, password: true })
})

describe("AccountDetailsPage", () => {
  // The store's own: the old file read the static shell here, over its skeletons (ADR 0159).
  it("shows the loader alone until the account is read", () => {
    expect(whileItWaits(page)).toBe(LOADER)
  })

  it("names the page in the account nav and says how to close the account", async () => {
    const markup = await onceReady(page)

    expect(markup).toMatch(/<a href="\/account\/details" aria-current="page"[^>]*>.*Your details/)
    expect(markup).toContain("Your data")
    expect(markup).toContain(
      'To close your account, or for a copy of what we hold about you, <a href="/help">write to us</a>.'
    )
  })

  it("ends with Sign out after Your data, posting the sign-out action", async () => {
    const markup = await onceReady(page)
    const end = markup.slice(markup.indexOf("Your data"))

    expect(end).toMatch(
      /<h2[^>]*>Sign out<\/h2>.*<form action="\/sign-out"><button type="submit"[^>]*>Sign out<\/button><\/form>/
    )
  })

  it("keeps every section's heading an h2 for a screen reader", async () => {
    expect(headings(await render())).toEqual(["Name and phone", "Email", "How you sign in"])
    expect(headings(await onceReady(page))).toEqual([
      "Name and phone",
      "Email",
      "How you sign in",
      "Your data",
      "Sign out",
    ])
  })
})

describe("SignedInAs", () => {
  it("names the account's email as the one signed in in this browser", async () => {
    const markup = renderToStaticMarkup(await SignedInAs())

    expect(words(markup)).toBe("You're signed in as priya.sen@example.com in this browser.")
    expect(readForAccount).toHaveBeenCalledWith("/account/details", expect.any(Function))
  })
})

describe("AccountDetails", () => {
  it("holds the name and the mobile number in the form, and the email read-only with its line", async () => {
    const markup = await render()

    expect(markup).toMatch(/<input[^>]*name="first_name"[^>]*value="Priya"/)
    expect(markup).toMatch(/<input[^>]*name="last_name"[^>]*value="Sen"/)
    expect(markup).toMatch(/<input[^>]*name="phone"[^>]*value="9830012345"/)
    expect(markup).toMatch(/<input[^>]*required=""[^>]*name="first_name"/)
    // A Google account may have no last name, and the number is optional.
    expect(markup).not.toMatch(/<input[^>]*required=""[^>]*name="last_name"/)
    expect(markup).not.toMatch(/<input[^>]*required=""[^>]*name="phone"/)
    expect(markup).toContain("Save changes")
    // The email is shown as text, which wraps, and is no field anything can be typed into.
    expect(markup).toMatch(
      /<dt[^>]*>Email on the account<\/dt><dd[^>]*wrap-anywhere[^>]*>priya.sen@example.com<\/dd>/
    )
    expect(markup).not.toMatch(/<input[^>]*value="priya.sen@example.com"/)
    expect(markup).toContain(
      "Order emails and password links go here. You can&#x27;t change this email.</p>"
    )
  })

  it("shows Google connected, and a Password row with Change password for an account that has one", async () => {
    const markup = await render()

    expect(markup).toContain("Signs you in as priya.sen@example.com.")
    expect(markup).toContain("Connected")
    expect(markup).not.toContain("Connect Google")
    expect(markup).toContain("Password")
    expect(markup).toContain('href="/account/details?password=change"')
    expect(markup).not.toContain("Running a quick security check")
  })

  it("shows no Password row for an account that signs in with Google alone", async () => {
    vi.mocked(readSignInMethods).mockResolvedValue({ google: true, password: false })

    const markup = await render()

    expect(markup).not.toContain("Change password")
    expect(markup).not.toContain("choose a new one")
  })

  it("offers Connect Google to a password account that has not used it, its words naming the account's email", async () => {
    vi.mocked(readSignInMethods).mockResolvedValue({ google: false, password: true })

    const markup = await render()

    expect(markup).not.toContain("Connected")
    // A plain link to the connect run, described by the line that names the email.
    expect(markup).toMatch(
      /<a href="\/login\/google\?intent=connect" aria-describedby="details-google"[^>]*>Connect Google<\/a>/
    )
    expect(markup).toMatch(
      /<p id="details-google"[^>]*>Not used yet\. Connect the Google account for priya\.sen@example\.com\.<\/p>/
    )
    expect(markup).not.toContain("autofocus")
    expect(markup).not.toContain('role="alert"')
  })

  it("says which Google account to use after a connect run with another email, the focus on Connect Google", async () => {
    vi.mocked(readSignInMethods).mockResolvedValue({ google: false, password: true })

    const markup = await render({ google: "other_email" })

    expect(markup).toContain('role="alert"')
    expect(words(markup)).toContain(
      "That Google account has another email. Connect the Google account for priya.sen@example.com."
    )
    expect(markup).toMatch(
      /<a href="\/login\/google\?intent=connect" aria-describedby="details-google details-google-answer" autofocus=""[^>]*>Connect Google<\/a>/
    )
  })

  it("says a connect run that did not finish can be tried again", async () => {
    vi.mocked(readSignInMethods).mockResolvedValue({ google: false, password: true })

    const markup = await render({ google: "failed" })

    expect(markup).toContain('role="alert"')
    expect(words(markup)).toContain("We couldn't connect Google. Please try again.")
    expect(markup).toContain("Connect Google</a>")
  })

  it("shows no connect line once Google is connected", async () => {
    const markup = await render({ google: "other_email" })

    expect(markup).toContain("Connected")
    expect(markup).not.toContain("That Google account")
    expect(markup).not.toContain('role="alert"')
  })

  it("asks before it sends the link: the security check and Send the link, posting Change password", async () => {
    const markup = await render({ password: "change" })

    expect(markup).toContain('action="/change-password"')
    expect(markup).toContain('name="turnstile_token"')
    expect(markup).toContain("Send the link")
    expect(markup).toContain('href="/account/details"')
  })

  it("says the link went, to the account's email, and says why a request was refused", async () => {
    expect(await render({ password: "sent" })).toContain(
      "A link to choose a new password is on its way to"
    )

    const refused = await render({ password: "rate_limited" })
    expect(refused).toContain('role="alert"')
    expect(refused).toContain("Send the link")
  })

  it("says the details saved, and puts a refused field's sentence under it", async () => {
    expect(await render({ details: "saved" })).toContain("Your details are saved.")

    const refused = await render({ details: "phone" })
    expect(refused).toMatch(/<input[^>]*aria-invalid="true"[^>]*name="phone"/)
    expect(refused).toContain("Enter a 10-digit mobile number.")
  })
})

describe("AccountDetails, the store's own", () => {
  it("asks before it sends the link with no security check where the store has no site key", async () => {
    site.turnstileSiteKey = undefined

    const markup = await render({ password: "change" })

    expect(markup).toContain('action="/change-password"')
    expect(markup).not.toContain('name="turnstile_token"')
    expect(markup).toContain("Send the link")
  })

  it("puts the focus on the answer to a save or a sent link as the page lands", async () => {
    // The form that posted may be gone, so the answer takes the focus (ADR 0136).
    const focused = /role="status"[^>]*tabindex="-1" autofocus=""[^>]*>/

    expect(await render({ details: "saved" })).toMatch(
      new RegExp(`${focused.source}.*?Your details are saved\\.`)
    )
    expect(await render({ password: "sent" })).toMatch(
      new RegExp(`${focused.source}.*?A link to choose a new password is on its way to`)
    )
  })

  it("puts a name's hidden character under that name", async () => {
    const refused = await render({ details: "last_name_hidden" })

    expect(refused).toMatch(/<input[^>]*aria-invalid="true"[^>]*name="last_name"/)
    expect(refused).toContain("Take out the hidden character, such as a tab.")
  })
})
