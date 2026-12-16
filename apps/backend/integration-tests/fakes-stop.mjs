// Stops the fake services that fakes-start.mjs started, once every test file has run.
export default async function stopTheFakes() {
  await new Promise((resolve) => globalThis.fakes.close(resolve))
}
