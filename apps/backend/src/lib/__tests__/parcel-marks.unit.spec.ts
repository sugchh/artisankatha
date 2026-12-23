import { labelsShipped } from "../parcel-marks"

// What Mark as shipped leaves on a parcel of the labels that Admin's form sends (ADR 0171): Medusa puts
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
