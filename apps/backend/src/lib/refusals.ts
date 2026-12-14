import { MedusaError } from "@medusajs/framework/utils"

import { demoDataRefusal, scriptArguments } from "../config/env"

// A state only the operator can mend, refused with what to mend. The seed refuses its folder here,
// before it writes anything (src/seed/), and the seed and its preview refuse any argument.

/**
 * Stops a script that writes demo data anywhere but development and test, whatever its command
 * line: the env module refuses it as it loads, from the command line, and this is the script's own
 * second check, from the environment alone.
 */
export function refuseOutsideDevelopment(script: string): void {
  const refusal = demoDataRefusal(process.env, script)
  if (refusal) throw new MedusaError(MedusaError.Types.NOT_ALLOWED, refusal)
}

/**
 * Stops a script that takes no arguments when it is given any, by medusa exec or after `--`,
 * saying what the script does instead.
 */
export function refuseArguments(script: string, does: string, args: readonly string[]): void {
  const given = [...args, ...scriptArguments(process.argv)]
  if (given.length === 0) return
  throw new MedusaError(
    MedusaError.Types.INVALID_DATA,
    `${script} takes no arguments (given: ${given.join(" ")}): ${does}`
  )
}

/** Why the seed refuses its folder before writing anything. */
export type SeedRefusalCode = "seed_catalogue_invalid" | "seed_photo_mismatch"

/** Stops the seed with its code first, so the operator can search for it, and every problem listed. */
export function refuseSeed(code: SeedRefusalCode, problems: readonly string[]): never {
  throw new MedusaError(
    MedusaError.Types.INVALID_DATA,
    [`${code}: ${problems.length} problem(s)`, ...problems.map((line) => `- ${line}`)].join("\n")
  )
}
