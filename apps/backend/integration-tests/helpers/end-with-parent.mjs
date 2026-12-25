// Loaded before Medusa in a second backend that a test starts (backend.ts). The test ends that
// backend itself, but a Jest worker that is killed outright can't, and a backend left behind would
// run the events of every later test on this worker's Redis database. So it ends once its standard
// input does, which the worker alone holds open.
import { isMainThread } from "node:worker_threads"

if (isMainThread) {
  process.stdin.on("end", () => process.kill(process.pid, "SIGKILL")).resume()
}
