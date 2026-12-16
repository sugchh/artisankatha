import { randomBytes, scrypt } from "node:crypto"
import { promisify } from "node:util"

// Each new password's scrypt hash: an OWASP line with the memory of Medusa's default, 32 MiB, and
// three times its work (ADR 0089). A hash keeps its own settings, so an older one still checks.
export const PASSWORD_HASH = { logN: 15, r: 8, p: 3 } as const

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  length: number,
  options: { N: number; r: number; p: number; maxmem: number }
) => Promise<Buffer>

/**
 * The work of checking a password against a hash of PASSWORD_HASH's settings, for an email that
 * has no sign-in: Sign in then takes as long for an unknown email as for a wrong password, so its
 * time doesn't say which (ADR 0131). Node's own scrypt does the work emailpass's check does.
 */
export async function checkAgainstNoHash(password: string): Promise<void> {
  const { logN, r, p } = PASSWORD_HASH
  await scryptAsync(password, randomBytes(32), 64, {
    N: 2 ** logN,
    r,
    p,
    // 128 × N × r bytes, and room beside it.
    maxmem: 256 * 2 ** logN * r,
  })
}
