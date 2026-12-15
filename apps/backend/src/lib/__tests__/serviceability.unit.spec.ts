import { BUSINESS, type Business } from "@artisankatha/shared"
import { MedusaError } from "@medusajs/framework/utils"

import {
  ShiprocketError,
  type PostcodeDetails,
  type Serviceability,
  type ServiceabilityQuery,
  type ShiprocketLookups,
} from "../../modules/shiprocket/client"
import {
  DEFAULT_WEIGHT_SLAB_KG,
  READY_TO_SHIP_DISPATCH_DAYS_MAX,
  dispatchDaysMaxOf,
  lookupPincode,
  readDispatchContext,
  type PincodeLookupInput,
} from "../serviceability"

// The old store's lookup.unit.spec.ts whole, but for its warehouse: this store's warehouse is its
// first stock location (ADR 0114), where the old store took the store's default location and
// refused to guess between two. The seam is the Shiprocket client: a scripted one answers or
// fails, and the lookup turns that into the one answer of GET /store/pincodes/:pincode. The cases
// of a bag while the courier can't be asked, and of a refused API user, are the store's own.

type Answer<T> = T | ShiprocketError

class ScriptedClient implements ShiprocketLookups {
  readonly serviceabilityQueries: ServiceabilityQuery[] = []
  readonly postcodePins: string[] = []

  constructor(
    private readonly postcodeAnswer: Answer<PostcodeDetails | null>,
    private readonly serviceabilityAnswer: Answer<Serviceability>
  ) {}

  async postcode(pin: string) {
    this.postcodePins.push(pin)
    if (this.postcodeAnswer instanceof ShiprocketError) throw this.postcodeAnswer
    return this.postcodeAnswer
  }

  async serviceability(query: ServiceabilityQuery) {
    this.serviceabilityQueries.push(query)
    if (this.serviceabilityAnswer instanceof ShiprocketError) throw this.serviceabilityAnswer
    return this.serviceabilityAnswer
  }
}

const kolkata: PostcodeDetails = { state: "West Bengal", district: "Kolkata" }
const served: Serviceability = {
  serviceable: true,
  codAvailable: true,
  etd: { minDays: 3, maxDays: 5 },
}
const outage = new ShiprocketError("unavailable", "the courier API answered 503")

// Thursday 1 October 2026, 10:00 IST. The business record dispatches nothing
// the same day (cut-off 0) and adds a two-day festive buffer.
const input: PincodeLookupInput = {
  pincode: "700029",
  mode: "prepaid",
  pickupPin: "723155",
  holidays: [],
  now: new Date("2026-10-01T04:30:00Z"),
  dispatchDaysMax: 2,
}

describe("lookupPincode", () => {
  it("answers the state, district, serviceability, COD and the promise for a served PIN", async () => {
    const client = new ScriptedClient(kolkata, served)

    expect(await lookupPincode(client, input)).toEqual({
      state_code: "in-wb",
      state_name: "West Bengal",
      district_suggestion: "Kolkata",
      serviceable: true,
      cod_available: true,
      cod_reason: null,
      promise: { dispatch_by: "2026-10-05", window_start: "2026-10-08", window_end: "2026-10-12" },
    })
    expect(client.postcodePins).toEqual(["700029"])
    expect(client.serviceabilityQueries).toEqual([
      { pickupPin: "723155", deliveryPin: "700029", weightKg: DEFAULT_WEIGHT_SLAB_KG },
    ])
  })

  it("asks the courier the same question in either mode, so served and COD are read from one answer", async () => {
    const prepaid = new ScriptedClient(kolkata, { ...served, codAvailable: false })
    const cod = new ScriptedClient(kolkata, { ...served, codAvailable: false })

    const asPrepaid = await lookupPincode(prepaid, input)
    const asCod = await lookupPincode(cod, { ...input, mode: "cod" })

    expect(prepaid.serviceabilityQueries).toEqual(cod.serviceabilityQueries)
    expect(asPrepaid).toEqual(asCod)
    expect(asCod).toMatchObject({ serviceable: true, cod_available: false })
    expect(asCod.promise).not.toBeNull()
  })

  it("reads the promise from the business record's cut-off and buffer, and the holidays it is given", async () => {
    const client = new ScriptedClient(kolkata, served)
    const business: Business = {
      ...BUSINESS,
      dispatch: { cutoff_hour_ist: 14, festive_buffer_days: 0 },
    }

    const answer = await lookupPincode(client, { ...input, holidays: ["2026-10-02"] }, business)

    expect(answer.promise).toEqual({
      dispatch_by: "2026-10-05",
      window_start: "2026-10-08",
      window_end: "2026-10-10",
    })
  })

  it("keeps COD off while the business record has it off, whatever the courier says", async () => {
    const client = new ScriptedClient(kolkata, served)
    const business: Business = { ...BUSINESS, cod: { ...BUSINESS.cod, enabled: false } }

    expect((await lookupPincode(client, input, business)).cod_available).toBe(false)
  })

  it("gives the state name without a code when the directory's spelling is not in the state table", async () => {
    const client = new ScriptedClient({ state: "Xanadu", district: "Shangdu" }, served)

    expect(await lookupPincode(client, input)).toMatchObject({
      state_code: null,
      state_name: "Xanadu",
      district_suggestion: "Shangdu",
    })
  })

  it("answers an unknown PIN with nothing known and no service", async () => {
    const client = new ScriptedClient(null, { serviceable: false })

    expect(await lookupPincode(client, input)).toEqual({
      state_code: null,
      state_name: null,
      district_suggestion: null,
      serviceable: false,
      cod_available: false,
      cod_reason: null,
      promise: null,
    })
  })

  it("answers a known but unserved PIN with its state and no promise", async () => {
    const client = new ScriptedClient(
      { state: "Meghalaya", district: "Tura" },
      { serviceable: false }
    )

    expect(await lookupPincode(client, { ...input, pincode: "794001" })).toEqual({
      state_code: "in-ml",
      state_name: "Meghalaya",
      district_suggestion: "Tura",
      serviceable: false,
      cod_available: false,
      cod_reason: null,
      promise: null,
    })
  })

  it("gives no promise when the courier states no estimate", async () => {
    const client = new ScriptedClient(kolkata, { ...served, etd: null })

    expect(await lookupPincode(client, input)).toMatchObject({ serviceable: true, promise: null })
  })

  it("fails open for prepaid when the courier cannot be reached: served, no COD, no dates", async () => {
    const client = new ScriptedClient(outage, outage)

    expect(await lookupPincode(client, input)).toEqual({
      state_code: null,
      state_name: null,
      district_suggestion: null,
      serviceable: true,
      cod_available: false,
      cod_reason: "serviceability_unavailable",
      promise: null,
    })
  })

  it("fails closed for COD when the courier cannot be reached", async () => {
    const client = new ScriptedClient(kolkata, outage)

    expect(await lookupPincode(client, { ...input, mode: "cod" })).toEqual({
      state_code: "in-wb",
      state_name: "West Bengal",
      district_suggestion: "Kolkata",
      serviceable: false,
      cod_available: false,
      cod_reason: "serviceability_unavailable",
      promise: null,
    })
  })

  it("names the rule that keeps cash on delivery off a PIN the courier serves prepaid only, and the record's switch", async () => {
    const prepaidOnly = new ScriptedClient(kolkata, { ...served, codAvailable: false })
    expect(await lookupPincode(prepaidOnly, input)).toMatchObject({
      cod_available: false,
      cod_reason: "cod_unavailable_at_pincode",
    })

    const switchedOff = new ScriptedClient(kolkata, served)
    const business: Business = { ...BUSINESS, cod: { ...BUSINESS.cod, enabled: false } }
    expect(await lookupPincode(switchedOff, input, business)).toMatchObject({
      cod_available: false,
      cod_reason: "cod_disabled",
    })
  })

  it("judges a bag's cash on delivery by the COD offer, naming the first rule that fails (04 F.2)", async () => {
    // The phone is not asked: the lookup runs while the shopper types it.
    const eligible = { pieces: [{ cod_eligible: true }], amount_paise: 149_900 }
    expect(
      await lookupPincode(new ScriptedClient(kolkata, served), { ...input, cod: eligible })
    ).toMatchObject({ cod_available: true, cod_reason: null })
    expect(
      await lookupPincode(new ScriptedClient(kolkata, served), {
        ...input,
        cod: { ...eligible, amount_paise: BUSINESS.cod.max_order_paise + 100 },
      })
    ).toMatchObject({ cod_available: false, cod_reason: "order_over_limit" })
    expect(
      await lookupPincode(new ScriptedClient(kolkata, served), {
        ...input,
        cod: { ...eligible, pieces: [{ cod_eligible: true }, { cod_eligible: false }] },
      })
    ).toMatchObject({ cod_available: false, cod_reason: "piece_not_eligible" })
    // The courier's own word still counts: prepaid only at this PIN.
    expect(
      await lookupPincode(new ScriptedClient(kolkata, { ...served, codAvailable: false }), {
        ...input,
        cod: eligible,
      })
    ).toMatchObject({ cod_available: false, cod_reason: "cod_unavailable_at_pincode" })
  })

  it("judges a bag by its own cash rules first while the courier can't be asked", async () => {
    const bag = { pieces: [{ cod_eligible: false }], amount_paise: 149_900 }

    expect(
      await lookupPincode(new ScriptedClient(kolkata, outage), { ...input, mode: "cod", cod: bag })
    ).toMatchObject({
      serviceable: false,
      cod_available: false,
      cod_reason: "piece_not_eligible",
      promise: null,
    })
  })

  it("takes Shiprocket's refusal of the store's API user for a setup error, not an outage", async () => {
    const refused = new ShiprocketError(
      "unauthenticated",
      "the courier API refused the credentials"
    )

    await expect(lookupPincode(new ScriptedClient(refused, refused), input)).rejects.toMatchObject({
      type: MedusaError.Types.UNEXPECTED_STATE,
      message: expect.stringContaining("SHIPROCKET_PASSWORD"),
    })
  })

  it("lets any other error through", async () => {
    const client = new ScriptedClient(kolkata, served)
    client.serviceability = async () => {
      throw new TypeError("a bug")
    }

    await expect(lookupPincode(client, input)).rejects.toThrow("a bug")
  })
})

describe("READY_TO_SHIP_DISPATCH_DAYS_MAX", () => {
  it("is the ready-to-ship lead time the promise uses when no piece is asked about", () => {
    expect(READY_TO_SHIP_DISPATCH_DAYS_MAX).toBe(2)
  })
})

describe("dispatchDaysMaxOf", () => {
  it("is the longest dispatch lead time among the pieces asked about", () => {
    expect(
      dispatchDaysMaxOf([
        { dispatch_days_max: 2 },
        { dispatch_days_max: 28 },
        { dispatch_days_max: 5 },
      ])
    ).toBe(28)
  })

  it("is the ready-to-ship default with no piece, or with pieces that state no lead time", () => {
    expect(dispatchDaysMaxOf([])).toBe(READY_TO_SHIP_DISPATCH_DAYS_MAX)
    expect(dispatchDaysMaxOf([{ dispatch_days_max: null }])).toBe(READY_TO_SHIP_DISPATCH_DAYS_MAX)
  })

  it("never shortens the default: a piece dispatched sooner keeps the ready-to-ship lead time", () => {
    expect(dispatchDaysMaxOf([{ dispatch_days_max: 1 }])).toBe(READY_TO_SHIP_DISPATCH_DAYS_MAX)
  })
})

// The seam is query.graph: a fake answers the store and the stock locations
// the way the warehouse reader asks for them.
type Row = Record<string, unknown>

function fakeQuery(store: Row | undefined, locations: Row[]) {
  const graph = jest.fn(async ({ entity }: { entity: string }) => {
    if (entity === "store") return { data: store ? [store] : [] }
    if (entity === "stock_location") return { data: locations }
    throw new Error(`unexpected entity ${entity}`)
  })
  return { graph, query: { graph } as unknown as Parameters<typeof readDispatchContext>[0] }
}

describe("readDispatchContext", () => {
  const purulia = { id: "sloc_1", name: "Studio", address: { postal_code: "723155" } }
  const kolkataLocation = { id: "sloc_2", name: "City", address: { postal_code: "700029" } }

  it("takes the warehouse, the first location made, and the store's holidays", async () => {
    const { query } = fakeQuery(
      {
        default_location_id: "sloc_2",
        metadata: { v: 3, ordering_paused: false, dispatch_holidays: "2026-10-02" },
      },
      [purulia, kolkataLocation]
    )

    expect(await readDispatchContext(query)).toEqual({
      warehouseId: "sloc_1",
      pickupPin: "723155",
      holidays: ["2026-10-02"],
    })
  })

  it("takes the only location when the store names no default, with no holidays by default", async () => {
    const { query } = fakeQuery({ default_location_id: null, metadata: null }, [purulia])

    expect(await readDispatchContext(query)).toEqual({
      warehouseId: "sloc_1",
      pickupPin: "723155",
      holidays: [],
    })
  })

  it("reads no holidays from malformed store metadata", async () => {
    // The holiday is a date, but switches with no `ordering_paused` cannot be read.
    const { query } = fakeQuery(
      { default_location_id: null, metadata: { v: 3, dispatch_holidays: "2026-10-02" } },
      [purulia]
    )

    expect((await readDispatchContext(query)).holidays).toEqual([])
  })

  it("takes the first of two locations, the warehouse reader's rule", async () => {
    const two = fakeQuery({ default_location_id: null, metadata: null }, [purulia, kolkataLocation])
    expect(await readDispatchContext(two.query)).toMatchObject({ warehouseId: "sloc_1" })
  })

  it("refuses to run without a warehouse or without its PIN", async () => {
    const none = fakeQuery({ default_location_id: null, metadata: null }, [])
    await expect(readDispatchContext(none.query)).rejects.toMatchObject({
      type: MedusaError.Types.UNEXPECTED_STATE,
    })

    const noPin = fakeQuery({ default_location_id: null, metadata: null }, [
      { id: "sloc_3", name: "Bare", address: { postal_code: null } },
    ])
    await expect(readDispatchContext(noPin.query)).rejects.toMatchObject({
      type: MedusaError.Types.UNEXPECTED_STATE,
    })
  })
})
