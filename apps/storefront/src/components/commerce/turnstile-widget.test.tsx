// @vitest-environment happy-dom
import type { Window as HappyWindow } from "happy-dom"
import { act, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// The security check on Register and Forgot (ADR-226, ADR-318), rendered in
// a form in a browser's DOM: Cloudflare's script is asked for only once the
// shopper first touches the form. happy-dom answers that request with a
// stand-in that hands the page the fake below, so the test reads every
// request the page makes and plays Turnstile's callbacks.

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return { CircleAlertIcon: icon, ShieldCheckIcon: icon }
})

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
  interface Window {
    __fakeTurnstile?: unknown
  }
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const CLOUDFLARE = "https://challenges.cloudflare.com/"
const TOKEN = "XXXX.DUMMY.TOKEN.XXXX"

const happyDOM = () => (window as unknown as HappyWindow).happyDOM

let requests: string[]
let fake: { render: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> }
let root: Root | undefined

beforeEach(() => {
  requests = []
  fake = { render: vi.fn(() => "widget-1"), remove: vi.fn() }
  window.__fakeTurnstile = fake
  delete window.turnstile
  const settings = happyDOM().settings
  settings.enableJavaScriptEvaluation = true
  settings.fetch.interceptor = {
    async beforeAsyncRequest({ request, window }) {
      requests.push(request.url)
      if (!request.url.startsWith(CLOUDFLARE)) return
      return new window.Response("window.turnstile = window.__fakeTurnstile", {
        headers: { "content-type": "text/javascript" },
      })
    },
  }
  // A fresh module each time: it keeps the script it fetched for the page's life.
  vi.resetModules()
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.head.replaceChildren()
  document.body.replaceChildren()
})

type FormOptions = Readonly<{
  action?: (data: FormData) => void
  /** What the page filled in again, as Register does from its cookie after a refusal. */
  filledIn?: string
  /** What the shopper typed before the page's scripts ran and the island mounted. */
  typedBeforeScripts?: string
}>

/** Register's form, in short: a field, the check and the button. */
async function renderForm({ action = () => {}, filledIn, typedBeforeScripts }: FormOptions = {}) {
  const { TurnstileOnFirstTouch } = await import("./turnstile-widget")
  const container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  const form = (check: boolean) => (
    <form action={action}>
      <label>
        Email
        <input name="email" defaultValue={filledIn} />
      </label>
      {check ? (
        <TurnstileOnFirstTouch
          siteKey="1x00000000000000000000AA"
          action="register"
          unavailable="The security check couldn't load. Reload the page to try again."
        />
      ) : null}
      <button type="submit">Create account</button>
    </form>
  )
  const field = () => document.querySelector<HTMLInputElement>('input[name="email"]')!
  if (typedBeforeScripts !== undefined) {
    await act(async () => root!.render(form(false)))
    field().value = typedBeforeScripts
  }
  await act(async () => root!.render(form(true)))
  return {
    field: field(),
    button: document.querySelector<HTMLButtonElement>('button[type="submit"]')!,
  }
}

/** Lets the page's requests and scripts finish. */
const settle = () => act(() => happyDOM().waitUntilComplete())

const cloudflareRequests = () => requests.filter((url) => url.startsWith(CLOUDFLARE))

describe("TurnstileOnFirstTouch", () => {
  it("loads nothing from Cloudflare and shows no row before the first touch", async () => {
    await renderForm()
    await settle()

    expect(cloudflareRequests()).toEqual([])
    expect(fake.render).not.toHaveBeenCalled()
    expect(document.querySelector('[role="status"]')).toBeNull()
    expect(document.querySelector<HTMLInputElement>('input[name="turnstile_token"]')?.value).toBe(
      ""
    )
  })

  it("starts the check once, on the first focus in a field, however often the shopper touches it", async () => {
    const { field } = await renderForm()

    await act(async () => field.focus())
    await settle()
    await act(async () => {
      field.value = "asha@example.com"
      field.dispatchEvent(new Event("input", { bubbles: true }))
      field.blur()
      field.focus()
    })
    await settle()

    expect(cloudflareRequests()).toEqual([
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
    ])
    expect(fake.render).toHaveBeenCalledOnce()
    expect(fake.render).toHaveBeenCalledWith(
      document.querySelector('[role="group"][aria-label="Security check"]'),
      expect.objectContaining({
        sitekey: "1x00000000000000000000AA",
        action: "register",
        appearance: "interaction-only",
      })
    )
  })

  it("starts on a password manager's fill, which types without a focus", async () => {
    const { field } = await renderForm()

    await act(async () => {
      field.value = "asha@example.com"
      field.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await settle()

    expect(cloudflareRequests()).toHaveLength(1)
    expect(fake.render).toHaveBeenCalledOnce()
  })

  it("starts at once when the shopper typed in the form before the page's scripts ran", async () => {
    await renderForm({ typedBeforeScripts: "asha@example.com" })
    await settle()

    expect(cloudflareRequests()).toHaveLength(1)
    expect(fake.render).toHaveBeenCalledOnce()
  })

  it("takes what the page filled in again for no touch", async () => {
    await renderForm({ filledIn: "asha@example.com" })
    await settle()

    expect(cloudflareRequests()).toEqual([])
  })

  it("holds a press of the button until the token is in, then sends the form once", async () => {
    const action = vi.fn()
    const { field, button } = await renderForm({ action })
    field.value = "asha@example.com"

    // The button's own focus moves nothing: the row would push it from under the press.
    await act(async () => button.focus())
    await settle()
    expect(cloudflareRequests()).toEqual([])

    await act(async () => button.click())
    await settle()
    await act(async () => button.click())
    await settle()

    expect(action).not.toHaveBeenCalled()
    expect(fake.render).toHaveBeenCalledOnce()
    expect(document.querySelector('[role="status"]')?.textContent).toBe(
      "Running a quick security check"
    )

    await act(async () => tokenArrives())

    expect(action).toHaveBeenCalledOnce()
    const sent = action.mock.calls[0]![0] as FormData
    expect(sent.get("email")).toBe("asha@example.com")
    expect(sent.get("turnstile_token")).toBe(TOKEN)
  })

  it("shows its row with the check, running and then complete, with the token in the form", async () => {
    const { field } = await renderForm()

    await act(async () => field.focus())
    await settle()
    const row = () => document.querySelector('[role="status"]')?.textContent
    expect(row()).toBe("Running a quick security check")

    await act(async () => tokenArrives())

    expect(row()).toBe("Security check complete")
    expect(document.querySelector<HTMLInputElement>('input[name="turnstile_token"]')?.value).toBe(
      TOKEN
    )
  })

  it("says when the check cannot load, and a press then sends the form without a token for the backend to refuse", async () => {
    const action = vi.fn()
    const { field, button } = await renderForm({ action })

    await act(async () => field.focus())
    await settle()
    await act(async () => turnstileFails())

    expect(document.querySelector('[role="status"]')?.textContent).toBe(
      "The security check couldn't load. Reload the page to try again."
    )
    await act(async () => button.click())
    expect(action).toHaveBeenCalledOnce()
    expect((action.mock.calls[0]![0] as FormData).get("turnstile_token")).toBe("")
  })

  it("waits for the next touch again when the form comes back refused", async () => {
    const { field } = await renderForm()
    await act(async () => field.focus())
    await settle()
    await act(async () => root!.unmount())

    const again = await renderForm()
    await settle()
    expect(document.querySelector('[role="status"]')).toBeNull()
    expect(fake.render).toHaveBeenCalledOnce()

    await act(async () => again.field.focus())
    await settle()
    expect(fake.render).toHaveBeenCalledTimes(2)
    expect(cloudflareRequests()).toHaveLength(1)
  })
})

/** The callbacks the widget handed Turnstile's render. */
const callbacks = () =>
  (fake.render.mock.calls[0] as [HTMLElement, Record<string, (token?: string) => void>])[1]

/** Turnstile hands the widget its token. */
const tokenArrives = () => callbacks().callback!(TOKEN)

/** Turnstile's challenge cannot run, as when a blocker stops it. */
const turnstileFails = () => callbacks()["error-callback"]!()

// The store's own case (ADR 0135): cash on delivery's check holds a press, as Register's does.
describe("TurnstileWidget", () => {
  it("holds Place order until the token is in, then sends the form once", async () => {
    const { TurnstileWidget } = await import("./turnstile-widget")
    const action = vi.fn()
    const container = document.createElement("div")
    document.body.append(container)
    root = createRoot(container)
    await act(async () =>
      root!.render(
        <form action={action}>
          <TurnstileWidget
            siteKey="1x00000000000000000000AA"
            action="cod_placement"
            unavailable="The security check couldn't load. Reload the page to try again, or pay online."
          />
          <button type="submit">Place order</button>
        </form>
      )
    )
    await settle()

    await act(async () => document.querySelector<HTMLButtonElement>("button")!.click())
    expect(action).not.toHaveBeenCalled()

    await act(async () => tokenArrives())

    expect(action).toHaveBeenCalledOnce()
    expect((action.mock.calls[0]![0] as FormData).get("turnstile_token")).toBe(TOKEN)
  })
})
