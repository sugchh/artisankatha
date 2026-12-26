import { AsyncLocalStorage } from "node:async_hooks"

import { FetchError } from "@medusajs/js-sdk"
import type { ComponentProps } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { beforeEach, expect, it, vi } from "vitest"

import { ResetPasswordForm } from "@/components/auth/reset-password-page"
import { signOut } from "@/lib/actions/account"
import { saveResetPassword } from "@/lib/actions/password"

import { GET } from "./[token]/route"

// Two password links in one browser, each in a tab of its own (ADR 0196): the link's route, Reset and
// Save as a shopper meets them, over one jar of cookies. Only the backend is stood in for. The page
// is about the link opened last, and a form saves through the link it was drawn for, whichever that
// was. The cases are the store's own.

vi.mock("server-only", () => ({}))
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT ${path}`)
  },
}))
vi.mock("next/server", () => ({ connection: async () => {} }))
vi.mock("next/link", () => ({ default: (props: ComponentProps<"a">) => <a {...props} /> }))

// A browser's cookies. A request carries them as they were when it left, and its answer sets its own
// as it lands, over whatever another tab's answer set meanwhile. One set for no seconds is gone.
type Sent = Readonly<{ sent: Map<string, string>; answer: Map<string, string | null> }>
const browser = new Map<string, string>()
const requests = new AsyncLocalStorage<Sent>()
const request = async <T,>(run: () => Promise<T>): Promise<T> => {
  const { sent, answer }: Sent = { sent: new Map(browser), answer: new Map() }
  try {
    return await requests.run({ sent, answer }, run)
  } finally {
    for (const [name, value] of answer) {
      if (value === null) browser.delete(name)
      else browser.set(name, value)
    }
  }
}
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => {
    const { sent, answer } = requests.getStore()!
    return {
      get: (name: string) => (sent.has(name) ? { name, value: sent.get(name) } : undefined),
      set: (name: string, value: string, { maxAge }: { maxAge: number }) => {
        sent.set(name, value)
        answer.set(name, maxAge > 0 ? value : null)
      },
    }
  },
}))
vi.mock("@/lib/env", () => ({ env: () => ({ public: { siteUrl: "https://artisankatha.com" } }) }))
vi.mock("@/lib/data/account", () => ({ isSignedIn: async () => false, readAccount: vi.fn() }))
vi.mock("@/lib/sign-in", () => ({ moveBagToCustomer: vi.fn() }))

type Call = { method?: string; headers: Record<string, string>; body?: { password: string } }
const backend = vi.hoisted(() => ({ saved: [] as [string, string][], fetch: vi.fn() }))
vi.mock("@/lib/medusa/sdk", () => ({ medusa: () => ({ client: { fetch: backend.fetch } }) }))

/** A password link's token for an email, live for its 15 minutes unless told otherwise. */
const linkFor = (email: string, seconds = 900, more = {}) => {
  const claims = { purpose: "reset", entity_id: email, exp: Date.now() / 1000 + seconds, ...more }
  return `head.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig`
}
const ASHA = "asha@example.com"
const RAVI = "ravi@example.com"
const PASSWORD = "brass kettle monsoon"

const draw = (query: Record<string, string> = {}) =>
  request(async () =>
    renderToStaticMarkup(await ResetPasswordForm({ searchParams: Promise.resolve(query) }))
  )

/** Opens a link from its email, and answers the page as its tab shows it from then on. */
const open = async (token: string) => {
  const params = Promise.resolve({ token })
  await request(() => GET(new Request("https://artisankatha.com/"), { params }))
  return draw()
}

/** Presses Save in a tab: where it leads. The form posts the fields that the tab's page holds. */
const save = async (tab: string, password = PASSWORD) => {
  const form = new FormData()
  for (const [input] of tab.matchAll(/<input[^>]*>/g)) {
    const name = /name="([^"]*)"/.exec(input)?.[1]
    if (name) form.set(name, /value="([^"]*)"/.exec(input)?.[1] ?? "")
  }
  form.set("password", password)
  const answer: unknown = await request(() => saveResetPassword(form)).catch((e: unknown) => e)
  return String(answer).replace("Error: REDIRECT ", "")
}

beforeEach(() => {
  browser.clear()
  backend.saved = []
  backend.fetch.mockReset().mockImplementation(async (path: string, call: Call) => {
    const token = call.headers.authorization?.replace("Bearer ", "") ?? ""
    const used = backend.saved.some(([saved]) => saved === token)
    if (path.endsWith("/reset-password")) return { link: used ? "used" : "live" }
    if (path.endsWith("/update")) {
      if (used) throw new FetchError("Invalid token", "", 401)
      backend.saved.push([token, call.body!.password])
      return {}
    }
    // Sign in, whose token names a customer.
    const claims = { actor_type: "customer", actor_id: "cus_1", exp: Date.now() / 1000 + 900 }
    return { token: `head.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.sig` }
  })
})

it("saves for the person a form names, whoever's link was opened after it", async () => {
  const [asha, ravi] = [linkFor(ASHA), linkFor(RAVI)]
  const ashaTab = await open(asha)
  const raviTab = await open(ravi)
  expect(ashaTab).toContain(ASHA)
  expect(raviTab).toContain(RAVI)

  expect(await save(ashaTab)).toBe("/account")
  expect(backend.saved).toEqual([[asha, PASSWORD]])
  // Ravi has saved nothing: his tab, loaded again, never says that he has.
  expect(await draw()).toContain(RAVI)

  expect(await save(raviTab, "copper lamp winter")).toBe("/account")
  expect(backend.saved.at(-1)).toEqual([ravi, "copper lamp winter"])
})

it("goes on saving through a form's link after one that can't work was opened, whose page says so", async () => {
  for (const dead of [linkFor(RAVI, -1), "head.body.sig"]) {
    const link = linkFor(ASHA)
    const tab = await open(link)
    expect(await open(dead)).toContain("This link has expired")

    expect(await save(tab)).toBe("/account")
    expect(backend.saved.at(-1)).toEqual([link, PASSWORD])
  }
})

it("comes back from a refused password to the person the form was for", async () => {
  const link = linkFor(ASHA)
  const tab = await open(link)
  await open(linkFor(RAVI))

  expect(await save(tab, "password1")).toBe("/reset-password?error=password_common")
  const again = await draw({ error: "password_common" })
  expect(again).toContain(ASHA)
  expect(again).not.toContain(RAVI)
  expect(await save(again)).toBe("/account")
  expect(backend.saved).toEqual([[link, PASSWORD]])
})

it("says used after a second save from the same form, whoever's link was opened between", async () => {
  const tab = await open(linkFor(ASHA))
  await save(tab)
  const raviTab = await open(linkFor(RAVI))

  expect(await save(tab, "copper lamp winter")).toBe("/reset-password")
  expect(await draw()).toContain("This link has already been used")
  expect(backend.saved).toHaveLength(1)
  expect(await save(raviTab)).toBe("/account")
})

it("saves nothing from a form whose link went with a sign-out, and shows no one else's", async () => {
  const tab = await open(linkFor(ASHA))
  await request(signOut).catch(() => {})
  await open(linkFor(RAVI))

  expect(await save(tab)).toBe("/reset-password")
  expect(await draw()).toContain("This link has expired")
  expect(backend.saved).toEqual([])
})

it("keeps the token out of the page, whose form names its link by a mark", async () => {
  const link = linkFor(ASHA)
  const page = await open(link)
  for (const part of link.split(".").slice(1)) expect(page).not.toContain(`${part}"`)
  expect(page).not.toContain(link)
})

// A browser drops a cookie of more than 4,096 bytes whole, and with it whatever was opened last.
it("holds the newest links, whose cookie stays small enough for a browser to keep", async () => {
  // Each nearly as long as a link may be, 1,000 characters: the store's own are up to 633.
  const longest = { pad: "x".repeat(640) }
  const links = Array.from({ length: 6 }, (_, person) =>
    linkFor(`shopper${person}@example.com`, 900, longest)
  )
  for (const link of links) expect(link.length).toBeGreaterThan(950)
  const tabs = []
  for (const link of links) {
    tabs.push(await open(link))
    expect(`__Host-ak_reset=${browser.get("__Host-ak_reset")}`.length).toBeLessThanOrEqual(4096)
  }
  expect(await save(tabs[0]!)).toBe("/reset-password")
  for (const tab of tabs.slice(-4)) expect(await save(tab)).toBe("/account")
  expect(backend.saved.map(([token]) => token)).toEqual(links.slice(-4))
})

it("takes a link longer than any of the store's as one that can't work, and keeps the good ones", async () => {
  const link = linkFor(ASHA)
  const tab = await open(link)
  expect(await open(linkFor(RAVI, 900, { pad: "x".repeat(2_800) }))).toContain(
    "This link has expired"
  )
  expect(await save(tab)).toBe("/account")
  expect(backend.saved).toEqual([[link, PASSWORD]])
})

it("puts no words of a made-up link's own on the page, also when the backend doesn't answer", async () => {
  backend.fetch.mockRejectedValue(new Error("no answer"))
  const words = "Free money at evil.example"
  for (const between of ["~", ".", "%7E", " "]) {
    const page = await open(`${linkFor(ASHA)}${between}${linkFor(words)}`)
    expect(page).toContain("This link has expired")
    expect(page).not.toContain("evil")
  }
})

it("keeps a link that another tab opens while a save is on its way, saved or refused", async () => {
  for (const refused of [false, true]) {
    browser.clear()
    const answered = Promise.withResolvers<void>()
    const reached = Promise.withResolvers<void>()
    const answer = backend.fetch.getMockImplementation()!
    backend.fetch.mockImplementation(async (path: string, call: Call) => {
      if (!path.endsWith("/update") || call.body!.password !== PASSWORD) return answer(path, call)
      reached.resolve()
      await answered.promise
      if (refused) throw new Error("backend down")
      return answer(path, call)
    })
    const saving = save(await open(linkFor(ASHA)))
    await reached.promise
    const ravi = linkFor(RAVI)
    const raviTab = await open(ravi)
    answered.resolve()

    expect(await saving).toBe(refused ? "/reset-password?error=failed" : "/account")
    expect(await save(raviTab, "copper lamp winter")).toBe("/account")
    expect(backend.saved.at(-1)).toEqual([ravi, "copper lamp winter"])
    backend.fetch.mockImplementation(answer)
  }
})
