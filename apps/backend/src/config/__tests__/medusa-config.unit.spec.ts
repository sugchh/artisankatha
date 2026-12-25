// medusa-config.ts as a command of Medusa's CLI loads it: the phase comes from the command (ADR
// 0021), and only a run keeps its events, workflows and locks in Redis (ADR 0164).

/** The parts of the config that a command loads which name Redis, by the module's key. */
function modulesInRedis(command: string): string[] {
  const { argv } = process
  process.argv = ["node", "medusa", command]
  let modules: Record<string, unknown> = {}
  try {
    jest.isolateModules(() => {
      modules = require("../../../medusa-config").modules
    })
  } finally {
    process.argv = argv
  }
  return Object.entries(modules)
    .filter(([, module]) => JSON.stringify(module).includes("redis"))
    .map(([key]) => key)
    .sort()
}

describe("medusa-config", () => {
  it("keeps events, workflows and locks in Redis for a run, and names no Redis for medusa build", () => {
    expect(modulesInRedis("start")).toEqual(["event_bus", "locking", "workflows"])
    expect(modulesInRedis("build")).toEqual([])
  })
})
