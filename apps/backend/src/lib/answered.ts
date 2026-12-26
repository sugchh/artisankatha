import type { ServerResponse } from "node:http"

import type { MedusaResponse } from "@medusajs/framework/http"

// When a request that holds a lock has its answer. A lock is renewed for as long as its work goes on
// (locks.ts), so a wait for an answer has to end by itself, whatever became of the browser.

/** The longest that anything waits for an answer. Medusa's own work on a press takes a second or two. */
const LONGEST_MS = 60_000

/** Whether nobody is there any more to read the answer. */
export const isGone = (res: ServerResponse): boolean => res.destroyed || res.closed

/**
 * Waits until whatever answers a request has done so, also when the browser went away meanwhile: its
 * work goes on. The response's own events don't tell. `finish` never comes to one that was closed, and
 * `close` came already.
 */
export function untilAnswered(res: MedusaResponse): Promise<void> {
  return within<void>(undefined, (done) => {
    const end = res.end.bind(res) as (...args: unknown[]) => MedusaResponse
    res.end = ((...args: unknown[]) => {
      done()
      return end(...args)
    }) as MedusaResponse["end"]
  })
}

/** Says whether an answer went out to a browser that was still there. Asked before the answer is given. */
export function goesOut(res: ServerResponse): Promise<boolean> {
  if (isGone(res)) return Promise.resolve(false)
  return within(false, (done) => {
    res.once("finish", () => done(true))
    res.once("close", () => done(false))
  })
}

function within<Answer>(
  tooLong: Answer,
  wait: (done: (answer: Answer) => void) => void
): Promise<Answer> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(tooLong), LONGEST_MS)
    timer.unref()
    wait((answer) => {
      clearTimeout(timer)
      resolve(answer)
    })
  })
}
