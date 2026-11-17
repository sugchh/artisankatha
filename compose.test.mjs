import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { test } from "node:test"

/** The stack as Compose reads it, with every short form written out. */
function readStack() {
  const json = execFileSync("docker", ["compose", "config", "--format", "json"], {
    encoding: "utf8",
  })
  return JSON.parse(json)
}

test("the stack runs Postgres and Redis", () => {
  assert.deepEqual(Object.keys(readStack().services).sort(), ["postgres", "redis"])
})

test("every port is open to this machine only", () => {
  for (const [name, service] of Object.entries(readStack().services)) {
    for (const port of service.ports ?? []) {
      assert.equal(port.host_ip, "127.0.0.1", `${name} opens port ${port.published} to the network`)
    }
  }
})

test("every service says how to check its health", () => {
  for (const [name, service] of Object.entries(readStack().services)) {
    assert.ok(service.healthcheck, `${name} has no healthcheck`)
  }
})
