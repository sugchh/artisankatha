import { execFileSync } from "node:child_process"

// The server's address, for the live check (deploy/live.mjs), which tries the server's own ports
// there. In a file of its own, so its test can ask it without reading the live store.

/**
 * SERVER_ADDRESS when it is given one, as the release's run on GitHub is, and otherwise the address
 * ssh reaches artisankatha at from your ~/.ssh/config, or undefined where neither names one.
 */
export function serverAddress() {
  if (process.env.SERVER_ADDRESS) return process.env.SERVER_ADDRESS
  try {
    const config = execFileSync("ssh", ["-G", "artisankatha"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
    const [, address] = config.match(/^hostname (.+)$/m) ?? []
    return address === "artisankatha" ? undefined : address
  } catch {
    return undefined
  }
}
