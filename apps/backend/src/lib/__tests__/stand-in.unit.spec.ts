import { asValue } from "@medusajs/framework/awilix"
import { MedusaModuleType, createMedusaContainer } from "@medusajs/framework/utils"
import {
  StepResponse,
  WorkflowResponse,
  createStep,
  createWorkflow,
} from "@medusajs/framework/workflows-sdk"

import { standIn } from "../stand-in"

// A service that stands in for one of Medusa's modules while one of its workflows runs (ADRs 0192, 0194).

/** A module as Medusa builds one: its class says that it is, and where each method takes its context. */
class Shelf {
  static __type = MedusaModuleType
  readonly name = "the shelf"
  #pieces = 3
  readonly heard: unknown[] = []

  async take(pieces: number, context?: Readonly<{ eventGroupId?: string }>) {
    this.heard.push(context?.eventGroupId)
    this.#pieces -= pieces
    return this.#pieces
  }
  async count() {
    return this.#pieces
  }
}
Object.assign(Shelf.prototype, { MedusaContextIndex_: { take: 1 } })

it("replaces the methods that it is told to, and leaves the rest of the service its own", async () => {
  const shelf = new Shelf()
  const held = standIn(shelf, (key) => (key === "take" ? async () => "held" : null))
  expect(await held.take(2)).toBe("held")
  expect(await held.count()).toBe(3)
  expect(held.name).toBe("the shelf")
})

it("is still the module that it stands in for, so what a workflow's calls emit waits for the workflow's end", async () => {
  const shelf = new Shelf()
  const container = createMedusaContainer()
  container.register(
    "shelf",
    asValue(standIn(shelf, (key, own) => (key === "take" ? own.bind(shelf) : null)))
  )
  const takeStep = createStep("take-from-a-stand-in", async (pieces: number, { container }) => {
    return new StepResponse(await container.resolve<Shelf>("shelf").take(pieces))
  })
  const taking = createWorkflow("take-from-a-stand-in", (pieces: number) => {
    return new WorkflowResponse(takeStep(pieces))
  })
  expect((await taking(container).run({ input: 2 })).result).toBe(1)
  // Medusa's bus keeps an event under this id until the workflow ends. One without it goes at once.
  expect(shelf.heard).toEqual([expect.any(String)])
})
