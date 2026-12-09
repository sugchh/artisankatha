import { act, useState, type ComponentProps } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { AddressValues } from "@/lib/addresses"

// @ts-expect-error slice 40: the checkout looks up no PIN yet
import { AddressFields, PIN_PATTERN, type AddressFieldsProps } from "./address-fields"

// The address's fields in a browser's DOM, the checkout's and the Addresses
// page's alike, wired as both islands wire them: each whole PIN asks a
// stubbed lookup, and its answer, or its failure when it gets none, reaches
// the fields while the PIN typed is still that PIN. The shopper types PINs
// and changes the city and the state by hand, and the test reads what the
// fields hold.

vi.mock("lucide-react", () => {
  const icon = (props: ComponentProps<"svg">) => <svg {...props} />
  return { CheckIcon: icon, ChevronDownIcon: icon, CircleAlertIcon: icon }
})

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const EMPTY: AddressValues = {
  first_name: "",
  last_name: "",
  phone: "",
  address_1: "",
  address_2: "",
  landmark: "",
  city: "",
  province: "",
  postal_code: "",
}
const STATES = [
  { code: "in-as", name: "Assam" },
  { code: "in-ml", name: "Meghalaya" },
  { code: "in-wb", name: "West Bengal" },
]

// @ts-expect-error slice 40: the checkout looks up no PIN yet
type Lookup = NonNullable<AddressFieldsProps["lookup"]>

/** The PIN directory as the lookup answers it; a PIN it cannot place answers no state and no district. */
const DIRECTORY: Readonly<Record<string, Omit<Lookup & { ok: true }, "pincode">>> = {
  "781001": { ok: true, state_code: "in-as", district: "Guwahati" },
  "123456": { ok: true, state_code: null, district: null },
  "700029": { ok: true, state_code: "in-wb", district: "Kolkata" },
  "794001": { ok: true, state_code: "in-ml", district: "Tura" },
  "990503": { ok: true, state_code: null, district: null },
}
const lookUp = vi.fn(async (pincode: string): Promise<Lookup> => ({
  pincode,
  ...DIRECTORY[pincode]!,
}))

/** The next lookup gets no answer: the island's failure state for its PIN, by the failure's code. */
const noAnswerNext = (code: "connection_failed" | "rate_limited" | "lookup_failed") =>
  lookUp.mockImplementationOnce(async (pincode) => ({
    ok: false,
    code,
    message: "Check your connection, then try again.",
    pincode,
  }))

/** An island around the fields: the PIN typed, and the last lookup, shown while it is for that PIN. */
function Island() {
  const [pin, setPin] = useState("")
  const [answer, setAnswer] = useState<Lookup | null>(null)
  return (
    <form>
      <AddressFields
        id="address"
        values={EMPTY}
        errors={{}}
        states={STATES}
        // @ts-expect-error slice 40: the checkout looks up no PIN yet
        lookup={answer?.pincode === pin ? answer : null}
        pin={pin}
        onEdit={() => {}}
        // @ts-expect-error slice 40: the checkout looks up no PIN yet
        onPinChange={(value) => {
          setPin(value)
          if (PIN_PATTERN.test(value)) void lookUp(value).then(setAnswer)
        }}
      />
    </form>
  )
}

let root: Root | undefined

beforeEach(async () => {
  lookUp.mockClear()
  const container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root!.render(<Island />))
})

afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  document.body.replaceChildren()
})

const pinField = () => document.querySelector<HTMLInputElement>("#address-postal_code")!
const cityField = () => document.querySelector<HTMLInputElement>("#address-city")!
const stateField = () => document.querySelector<HTMLSelectElement>("#address-province")!
/** The state chosen, by the name the shopper reads. */
const stateChosen = () => stateField().selectedOptions[0]?.textContent
const filledLine = () =>
  Array.from(document.querySelectorAll("p")).find((p) =>
    p.textContent?.startsWith("City and state filled in from your PIN code.")
  )

/** Sets a field's value as the browser does when the shopper types, so React hears it. */
function setValue(field: HTMLInputElement | HTMLSelectElement, value: string) {
  const prototype = field instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement
  Object.getOwnPropertyDescriptor(prototype.prototype, "value")!.set!.call(field, value)
  field.dispatchEvent(
    new Event(field instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })
  )
}

/** Clears the field and types the text a character at a time, letting each answer land. */
async function type(field: HTMLInputElement, text: string) {
  await act(async () => setValue(field, ""))
  for (let end = 1; end <= text.length; end++) {
    await act(async () => setValue(field, text.slice(0, end)))
  }
}

describe.skip("slice 40: AddressFields: the city and the state a PIN filled in", () => {
  it("replaces an earlier PIN's city and state with the next PIN's after one it could not place", async () => {
    await type(pinField(), "781001")
    expect(cityField().value).toBe("Guwahati")
    expect(stateChosen()).toBe("Assam")

    await type(pinField(), "123456")
    await type(pinField(), "700029")

    expect(lookUp).toHaveBeenCalledTimes(3)
    expect(cityField().value).toBe("Kolkata")
    expect(stateChosen()).toBe("West Bengal")
    expect(filledLine()).toBeDefined()
  })

  it("clears the city and state an earlier PIN filled in when the new PIN can't be placed", async () => {
    await type(pinField(), "794001")
    expect(cityField().value).toBe("Tura")
    expect(stateChosen()).toBe("Meghalaya")

    await type(pinField(), "990503")

    expect(lookUp).toHaveBeenLastCalledWith("990503")
    expect(cityField().value).toBe("")
    expect(stateChosen()).toBe("Choose state")
    expect(filledLine()).toBeUndefined()
  })

  it("keeps a city the shopper typed by hand through a new PIN, and fills the state from it", async () => {
    await type(pinField(), "781001")
    await type(cityField(), "Dispur")

    await type(pinField(), "123456")
    expect(cityField().value).toBe("Dispur")
    expect(stateChosen()).toBe("Choose state")

    await type(pinField(), "700029")
    expect(cityField().value).toBe("Dispur")
    expect(stateChosen()).toBe("West Bengal")
  })

  it("keeps a state the shopper chose by hand through a new PIN", async () => {
    await type(pinField(), "781001")
    await act(async () => setValue(stateField(), "in-ml"))

    await type(pinField(), "700029")

    expect(cityField().value).toBe("Kolkata")
    expect(stateChosen()).toBe("Meghalaya")
  })
})

describe.skip("slice 40: AddressFields: a PIN whose lookup gets no answer", () => {
  it.each(["connection_failed", "rate_limited", "lookup_failed"] as const)(
    "clears the city and state an earlier PIN filled in (%s)",
    async (code) => {
      await type(pinField(), "781001")
      expect(cityField().value).toBe("Guwahati")
      expect(stateChosen()).toBe("Assam")

      noAnswerNext(code)
      await type(pinField(), "700029")

      expect(lookUp).toHaveBeenLastCalledWith("700029")
      expect(cityField().value).toBe("")
      expect(stateChosen()).toBe("Choose state")
      expect(filledLine()).toBeUndefined()
    }
  )

  it("keeps a city the shopper typed by hand, and clears the state the earlier PIN filled in", async () => {
    await type(pinField(), "781001")
    await type(cityField(), "Dispur")

    noAnswerNext("connection_failed")
    await type(pinField(), "700029")

    expect(cityField().value).toBe("Dispur")
    expect(stateChosen()).toBe("Choose state")
  })

  it("fills both from a later lookup of that PIN that answers", async () => {
    await type(pinField(), "781001")
    noAnswerNext("lookup_failed")
    await type(pinField(), "700029")
    expect(cityField().value).toBe("")

    // The PIN typed again asks again, and this time the lookup answers.
    await type(pinField(), "700029")

    expect(lookUp).toHaveBeenCalledTimes(3)
    expect(cityField().value).toBe("Kolkata")
    expect(stateChosen()).toBe("West Bengal")
    expect(filledLine()).toBeDefined()
  })

  it("keeps what the PIN's own answer filled in when it is asked again and gets no answer", async () => {
    await type(pinField(), "700029")
    noAnswerNext("rate_limited")
    await type(pinField(), "700029")

    expect(lookUp).toHaveBeenCalledTimes(2)
    expect(cityField().value).toBe("Kolkata")
    expect(stateChosen()).toBe("West Bengal")
    expect(filledLine()).toBeDefined()
  })
})
