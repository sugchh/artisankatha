import { execFile } from "node:child_process"
import { promisify } from "node:util"

import { MEDUSA, settingsBeside } from "./backend"

/** A script takes about 5 seconds here. A busy runner gets this long, and then it is ended. */
const SCRIPT_MS = 120_000

/**
 * Runs one of the store's scripts as the operator does, with `medusa exec` in a process of its own
 * on the suite's database, and waits until that process has ended. Throws if it ends in failure. A
 * test that calls the script's function itself can't see what its process loses as it exits.
 */
export async function runScript(
  databaseUrl: string,
  script: string,
  ...args: string[]
): Promise<void> {
  const command = [MEDUSA, "exec", `./src/scripts/${script}.ts`, ...args]
  const options = {
    env: settingsBeside(databaseUrl),
    timeout: SCRIPT_MS,
    killSignal: "SIGKILL",
  } as const
  await promisify(execFile)(process.execPath, command, options).catch(({ stdout, stderr }) => {
    throw new Error(`${script} failed. The end of its log:\n${`${stdout}${stderr}`.slice(-4_000)}`)
  })
}
