import { setTimeout as sleep } from "node:timers/promises"

import { Modules } from "@medusajs/framework/utils"

import { untilItsEnd } from "../lease"
import { labelsShipped, markParcel } from "../parcel-marks"

const mockSadd = jest.fn(async () => 1)
jest.mock("../redis", () => ({ redisClient: () => ({ sadd: mockSadd }) }))

// What Mark as shipped leaves on a parcel of the labels that Admin's form sends (ADR 0192): Medusa puts
// them in place of the parcel's own, and the form sends "#" for a link that nobody typed.

const own = {
  tracking_number: "321055706540",
  tracking_url: "https://shiprocket.co/tracking/321055706540",
  label_url: "http://127.0.0.1:4120/labels/1.pdf",
}
const none = { tracking_url: "#", label_url: "#" }

describe("labelsShipped", () => {
  it("keeps the parcel's own label when the form sends none, or its number without a link", () => {
    expect(labelsShipped([], [own])).toEqual([own])
    expect(labelsShipped([{ tracking_number: " 321055706540 ", ...none }], [own])).toEqual([own])
    expect(labelsShipped([], [])).toEqual([])
  })

  it("puts a label with a page first, since the form sends a typed number before the parcel's own", () => {
    const typed = { tracking_number: "DTDC 5512", ...none }
    const left = { tracking_number: "DTDC 5512", tracking_url: "", label_url: "" }
    expect(labelsShipped([typed, own], [own])).toEqual([own, left])
    const page = { ...typed, tracking_url: "https://www.dtdc.in/t/5512" }
    expect(labelsShipped([page, own], [own])).toEqual([{ ...page, label_url: "" }, own])
  })

  it("takes another number and another page as the operator typed them, and no link that opens nothing", () => {
    const other = { tracking_number: "DTDC 5512", tracking_url: "https://www.dtdc.in/t/5512" }
    expect(labelsShipped([{ ...other, label_url: "#" }], [own])).toEqual([
      { ...other, label_url: "" },
    ])
    const page = { ...own, tracking_url: "https://track.example.com/1" }
    expect(labelsShipped([page], [own])).toEqual([page])
    for (const tracking_url of ["#", "", "javascript:alert(1)", "shiprocket", "http://#"]) {
      expect(labelsShipped([{ ...other, tracking_url, label_url: "" }], [own])).toEqual([
        { ...other, tracking_url: "", label_url: "" },
      ])
    }
  })
})

it("says that a press which moves a parcel was given up when Medusa's route never ends, and has the job look at its order", async () => {
  const execute = (_key: string, job: () => Promise<unknown>) => untilItsEnd(job, { longestMs: 20 })
  const container = {
    resolve: (name: string) => (name === Modules.LOCKING ? { execute } : undefined),
  } as never
  await expect(markParcel(container, "order_1", () => new Promise(() => {}))).rejects.toMatchObject(
    { type: "not_allowed", message: expect.stringMatching(/so it was given up\. Reload the order/) }
  )
  // The refunds' lock is inside the parcel's, whose run ends first.
  await sleep(50)
  expect(mockSadd).toHaveBeenCalledWith("refunds-given-up", "order_1")
})
