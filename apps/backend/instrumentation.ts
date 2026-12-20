import { startSentry } from "./src/lib/sentry"

// `medusa start` runs this before it loads the app (its log says "OTEL registered", whatever the
// file does), so Sentry is there from the first request (ADR 0150). A start that fails never reaches
// it: Medusa logs why and ends the process, and the deploy says which container isn't healthy.
// Without a DSN this does nothing.
export function register(): void {
  startSentry()
}
