import { accessSync, constants } from "node:fs"
import { test } from "node:test"

// git runs a hook from .githooks only when the file may be executed (ADR 0012).
test("git can run each hook", () => {
  for (const hook of ["commit-msg", "pre-commit", "pre-push"]) {
    accessSync(new URL(`../.githooks/${hook}`, import.meta.url), constants.X_OK)
  }
})
