// The report a seed script ends with: plain text on standard output, not a log line, so the
// operator may send it to a file. It is flushed before the script returns, because medusa exec
// ends the process as soon as it does, and a pipe, such as a container's output or CI's log, would
// lose the rest.

/** Writes a script's report to standard output, and waits until it is written. */
export function printReport(text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    process.stdout.write(`${text}\n`, (error) => (error ? reject(error) : resolve()))
  })
}
