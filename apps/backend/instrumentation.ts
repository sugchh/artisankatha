import { keepJobsScheduled } from "./src/lib/job-schedules"
import { clearPrivateFiles } from "./src/lib/private-files"
import { startSentry } from "./src/lib/sentry"

// `medusa start` runs this before it loads the app (its log says "OTEL registered", whatever the
// file does), so Sentry is there from the first request (ADR 0150). A start that fails never reaches
// it: Medusa logs why and ends the process, and the deploy says which container isn't healthy.
// Without a DSN this does nothing. From here on the backend also looks after its jobs' schedules
// (ADR 0193), and deletes Admin's exports once their hour is over (ADR 0214).
export function register(): void {
  startSentry()
  keepJobsScheduled()
  clearPrivateFiles()
}
