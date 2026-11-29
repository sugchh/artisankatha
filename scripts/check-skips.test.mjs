import assert from "node:assert/strict"
import { test } from "node:test"
import { readSkips } from "./check-skips.mjs"

test("a skipped case that names its slice waits for it", () => {
  const file = 'it.skip("slice 63: sends the order email", () => {})'
  assert.deepEqual(readSkips(file), { bad: [], waiting: 1 })
})

test("a skipped case without a slice is reported with its line", () => {
  const file = 'it("adds", () => {})\nit.skip("adds twice", () => {})'
  assert.deepEqual(readSkips(file).bad, ['2: a skipped test must be named "slice NN: …"'])
})

test("a name on the next line still counts", () => {
  const file = 'describe.skip(\n  "slice 62: late payments",\n  () => {}\n)'
  assert.equal(readSkips(file).waiting, 1)
})

test("only is reported, because it stops every other test in the file", () => {
  assert.equal(readSkips('test.only("adds", () => {})').bad.length, 1)
})

test("a browser test's skip by the run's width is allowed, and no case waits", () => {
  const file = [
    'test("the lockup", async ({ isMobile }) => {',
    '  test.skip(isMobile, "the desktop run sets each width itself")',
    "})",
    'test("the sheets", async ({ isMobile }) => {',
    '  test.skip(!isMobile, "the sheets are a phone\'s")',
    "})",
  ].join("\n")
  assert.deepEqual(readSkips(file), { bad: [], waiting: 0 })
})

test("a skip on any other condition is reported", () => {
  assert.equal(readSkips('test.skip(true, "later")').bad.length, 1)
  assert.equal(readSkips('it.skip(isMobile, "later")').bad.length, 1)
})
