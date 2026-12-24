import { readdir } from "node:fs/promises"
import path from "node:path"

import {
  ABOUT_RELEASE_WORDS,
  type About,
  type AboutVersionDTO,
  type AboutVersionsDTO,
  type AboutWords,
} from "@artisankatha/shared"
import type { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { createStep, createWorkflow } from "@medusajs/framework/workflows-sdk"
import { medusaIntegrationTestRunner } from "@medusajs/test-utils"

import { config } from "../../src/config/env"
import { png } from "../../src/lib/__tests__/photos"
import { PAGES_MODULE } from "../../src/modules/pages"
import type PagesModuleService from "../../src/modules/pages/service"
import { setupStore } from "../../src/scripts/setup-store"
import { saveAboutWorkflow } from "../../src/workflows/pages/save-about"
import { signInOperator } from "../helpers/admin"
import { catalogFixture, createPiece } from "../helpers/catalog"
import { accountHolder } from "../helpers/shopper"

jest.setTimeout(180_000)

// About's saved versions (ADR 0175), through the route the About editor calls and the one the
// storefront reads. The app runs in this process, so a spy on `fetch` answers for the storefront at
// STOREFRONT_INTERNAL_URL, as in storefront-revalidate.spec.ts. Each case starts from setup-store's
// store with no saved version.

/** How long no post to the storefront means that every earlier change has told it. */
const QUIET_MS = 1_500

const ADMIN = "/admin/pages/about"
const STORE = "/store/pages/about"

type Caller = { headers: Record<string, string> }

medusaIntegrationTestRunner({
  moduleName: "about",
  testSuite: ({ api, getContainer }) => {
    describe("About's saved versions", () => {
      if (config.phase !== "run") throw new Error("the integration tier boots a run")
      const storefront = config.storefrontInternalUrl

      let container: MedusaContainer
      let operator: Caller
      let shopper: Caller
      /** Six photographs whose addresses are the store's own. */
      let six: About["photographs"]
      let told: unknown[]
      let storefrontIsDown: boolean
      let spy: jest.SpyInstance

      const any = { validateStatus: () => true }
      const upload = async (name: string) => {
        const form = new FormData()
        form.append("files", new Blob([Uint8Array.from(await png())], { type: "image/png" }), name)
        const { data } = await api.post("/admin/uploads", form, operator)
        return (data as { files: { id: string; url: string }[] }).files[0]!
      }
      /** The release's words under this greeting, with the six photographs. */
      const page = (greeting: string, words: Partial<AboutWords> = {}): About => ({
        words: { ...ABOUT_RELEASE_WORDS, greeting, ...words },
        photographs: six,
      })
      const save = (body: unknown, caller: Caller = operator) =>
        api.post(ADMIN, body, { ...caller, ...any })
      const saved = async (greeting: string): Promise<AboutVersionDTO> => {
        const { status, data } = await save(page(greeting))
        if (status !== 200) throw new Error(`the save answered ${status}: ${JSON.stringify(data)}`)
        return data.version
      }
      const versions = async () =>
        ((await api.get(ADMIN, operator)) as { data: AboutVersionsDTO }).data.versions
      const greetings = async () => (await versions()).map(({ content }) => content.words.greeting)
      const live = async () => (await api.get(STORE, shopper)).data.about as About | null

      /** Keeps a version from another release, whose About had no lead. It answers the version's id. */
      const savedInAnotherShape = async () => {
        const { lead: _, ...words } = ABOUT_RELEASE_WORDS
        const content = { ...page("Vanakkam!"), words } as About
        const { id } = await container
          .resolve<PagesModuleService>(PAGES_MODULE)
          .createSavedVersions({ page: "about", content, saved_at: new Date() })
        return id
      }
      /** The lines the backend logs from here on that name a version. */
      const linesNaming = (id: string) => {
        const { mock } = jest.spyOn(container.resolve(ContainerRegistrationKeys.LOGGER), "warn")
        const from = mock.calls.length
        return () =>
          mock.calls
            .slice(from)
            .map(([line]) => String(line))
            .filter((line) => line.includes(id))
      }

      /** Waits until the storefront hears nothing more, and answers what it heard. */
      const heard = async () => {
        let seen = -1
        while (seen !== told.length) {
          seen = told.length
          await new Promise((resolve) => setTimeout(resolve, QUIET_MS))
        }
        return told
      }
      /** The same, forgotten: setup-store's own changes reach the storefront after it has run. */
      const quiet = async () => {
        await heard()
        told = []
      }

      beforeEach(async () => {
        told = []
        storefrontIsDown = false
        const passThrough = globalThis.fetch
        spy = jest
          .spyOn(globalThis, "fetch")
          .mockImplementation(async (input: string | URL | Request, init?: RequestInit) => {
            const url = input instanceof Request ? input.url : String(input)
            if (!url.startsWith(storefront)) return passThrough(input, init)
            told.push(JSON.parse(String(init?.body)))
            if (storefrontIsDown) throw new TypeError("fetch failed")
            return new Response(null, { status: 204 })
          })
        container = getContainer()
        const { publishableKey } = await setupStore(container)
        shopper = { headers: { "x-publishable-api-key": String(publishableKey) } }
        operator = { headers: await signInOperator(container, api) }
        const { url } = await upload("saree.png")
        six = [1, 2, 3, 4, 5, 6].map((n) => ({ url, alt: `The saree, view ${n}` }))
      })

      afterEach(() => {
        spy.mockRestore()
      })

      it("are none before the first save, for the operator and for the storefront", async () => {
        expect(await versions()).toEqual([])
        expect(await live()).toBeNull()
      })

      it("come with where the editor loads small copies from, which is nowhere on a store with no resizer", async () => {
        const { data } = await api.get(ADMIN, operator)
        expect(data).toEqual({ versions: [], small_copies_at: "" })
      })

      it("go live at the save, trimmed, and list newest first", async () => {
        const before = Date.now()
        const first = await saved(" Vanakkam! ")
        expect(first.content).toEqual(page("Vanakkam!"))
        expect(Date.parse(first.saved_at)).toBeGreaterThanOrEqual(before)
        expect(await live()).toEqual(page("Vanakkam!"))

        const second = await saved("Nomoshkar!")

        expect(await live()).toEqual(page("Nomoshkar!"))
        expect(await versions()).toEqual([second, first])
      })

      it("answer nobody but an Admin user, and take a save from nobody else", async () => {
        const stranger = { headers: {} }
        const customer = {
          headers: { ...shopper.headers, ...(await accountHolder(api, shopper.headers)) },
        }
        for (const caller of [stranger, shopper, customer]) {
          expect((await api.get(ADMIN, { ...caller, ...any })).status).toBe(401)
          expect((await save(page("Vanakkam!"), caller)).status).toBe(401)
        }
        expect(await versions()).toEqual([])
      })

      it("take only a whole page, and a refusal names the place", async () => {
        await saved("Vanakkam!")
        const { lead: _, ...noLead } = ABOUT_RELEASE_WORDS
        const noAlt = six.map((photograph, at) =>
          at === 4 ? { ...photograph, alt: " " } : photograph
        )
        const refusals: [object, string][] = [
          [page(" "), "Greeting is empty."],
          [page("Vanak\0kam!"), "Greeting holds a character the store can't keep."],
          [page("Vanakkam!", { last_button: "a".repeat(25) }), "Last button has 25 letters"],
          [{ ...page("Vanakkam!"), words: noLead }, "words, lead"],
          [{ ...page("Vanakkam!"), photographs: noAlt }, "Photograph 5's alt text is empty."],
          [{ ...page("Vanakkam!"), photographs: six.slice(1) }, "About shows 6 photographs"],
        ]
        for (const [body, message] of refusals) {
          const { status, data } = await save(body)
          expect([status, data.message]).toEqual([400, expect.stringContaining(message)])
        }
        expect(await greetings()).toEqual(["Vanakkam!"])
      })

      it("take a photograph's address only when the store's own storage gave it", async () => {
        const [{ url }] = six
        const { origin, host, hostname } = new URL(url)
        const others = [
          "https://example.com/static/saree.png",
          url.replace(host, `${host}@example.com`),
          url.replace(hostname, `${hostname}.example.com`),
          url.replace("/static/", "/static/../admin/"),
          `${origin}/app/logo.png`,
        ]
        for (const other of others) {
          const photographs = six.map((photograph, at) =>
            at === 1 ? { ...photograph, url: other } : photograph
          )
          const { status, data } = await save({ ...page("Vanakkam!"), photographs })
          expect([other, status, data.message]).toEqual([
            other,
            400,
            "Photograph 2 isn't one of the store's own. Choose a piece's photograph, or upload one.",
          ])
        }
        expect(await versions()).toEqual([])
      })

      it("are the last 10, so the 11th save removes the oldest", async () => {
        const numbers = Array.from({ length: 11 }, (_, at) => at + 1)
        for (const n of numbers) await saved(`Save ${n}`)

        expect(await greetings()).toEqual(
          numbers
            .slice(1)
            .reverse()
            .map((n) => `Save ${n}`)
        )
      })

      it("are all kept when two saves come at once", async () => {
        const both = await Promise.all([saved("Vanakkam!"), saved("Nomoshkar!")])

        expect((await greetings()).sort()).toEqual(["Nomoshkar!", "Vanakkam!"])
        const [newest] = await versions()
        expect(both).toContainEqual(newest)
        expect(await live()).toEqual(newest!.content)
      })

      it("stay as they were when a save fails on the way", async () => {
        for (let n = 1; n <= 10; n += 1) await saved(`Save ${n}`)
        const before = await versions()
        const fail = createStep("fail", async () => {
          throw new Error("a later step")
        })
        const undone = createWorkflow("undo-save-about", function (about: About) {
          saveAboutWorkflow.runAsStep({ input: about })
          fail()
        })

        await expect(undone(container).run({ input: page("Vanakkam!") })).rejects.toMatchObject({
          message: expect.stringContaining("a later step"),
        })

        expect(await versions()).toEqual(before)
        expect(await live()).toEqual(before[0]!.content)
        // The next save finds nothing in its way.
        await saved("Nomoshkar!")
        expect(await greetings()).toHaveLength(10)
      })

      it("leave out one whose shape the store no longer reads, and name it in the log", async () => {
        const first = await saved("Vanakkam!")
        const odd = await savedInAnotherShape()
        const named = linesNaming(odd)

        // It is the newest, so the one before it is live, in the editor and on the store.
        expect(await versions()).toEqual([first])
        expect(named()).toEqual([expect.stringMatching(/^about version left out: .*words\.lead/)])
        expect(await live()).toEqual(first.content)
        expect(named()).toHaveLength(2)

        const next = await saved("Nomoshkar!")
        expect(await versions()).toEqual([next, first])
      })

      it("count one the store can't read among the last 10, so it goes as it gets old", async () => {
        const odd = await savedInAnotherShape()
        const named = linesNaming(odd)
        for (let n = 1; n <= 9; n += 1) await saved(`Save ${n}`)
        expect(await versions()).toHaveLength(9)
        expect(named()).toHaveLength(1)

        await saved("Save 10")

        expect(await versions()).toHaveLength(10)
        expect(named()).toHaveLength(1)
      })

      it("tell the storefront to drop About's tag alone, before the save answers", async () => {
        await quiet()

        await saved("Vanakkam!")

        expect(told).toEqual([{ tags: ["about"] }])
        expect(await heard()).toEqual([{ tags: ["about"] }])
      })

      it("tell the storefront nothing of a save that is refused", async () => {
        await quiet()

        expect((await save(page(""))).status).toBe(400)

        expect(await heard()).toEqual([])
      })

      it("keep a save when the storefront is down", async () => {
        await quiet()
        storefrontIsDown = true

        await saved("Vanakkam!")

        expect(told).toHaveLength(1)
        expect(await greetings()).toEqual(["Vanakkam!"])
        expect(await live()).toEqual(page("Vanakkam!"))
      })

      it("answer a save with whether the storefront was told of it", async () => {
        const { data: first } = await save(page("Vanakkam!"))
        storefrontIsDown = true
        const { data: second } = await save(page("Nomoshkar!"))

        expect(await versions()).toEqual([second.version, first.version])
        expect([first.storefront_told, second.storefront_told]).toEqual([true, false])
      })

      it("keep a piece's photograph after the piece is deleted, and its file with it", async () => {
        const piece = await createPiece(container, await catalogFixture(container), {
          handle: "kantha-saree",
          title: "Kantha saree",
          sku: "KANTHA-SAR-001",
          price: 3200,
        })
        const { id, url } = await upload("kantha-saree.png")
        await api.post(`/admin/products/${piece.product_id}`, { images: [{ url }] }, operator)
        const photographs = [{ url, alt: "The kantha saree" }, ...six.slice(1)]
        expect((await save({ ...page("Vanakkam!"), photographs })).status).toBe(200)

        await api.delete(`/admin/products/${piece.product_id}`, operator)

        const gone = await api.get(`/admin/products/${piece.product_id}`, { ...operator, ...any })
        expect(gone.status).toBe(404)
        expect((await live())?.photographs).toEqual(photographs)
        expect(await readdir(path.join(process.cwd(), "static"))).toContain(id)
      })
    })
  },
})
