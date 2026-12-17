import { config } from "../../config/env"
import { accountOf, type RazorpayAccount } from "./service"

/**
 * The store's Razorpay account, the one reader of its keys outside the provider (ADR 0137): from
 * the settings medusa-config.ts gives the provider, through the same check. The checkout reads an
 * attempt's payments with it, which Medusa's payment module has no call for, checks the browser's
 * signature with its secret, and hands the browser its key's id. None while the backend has no
 * Razorpay keys. The client is made at each call, so it uses the fetch of the moment, which a test
 * may stand in for.
 */
export function razorpayAccount(): RazorpayAccount | undefined {
  if (config.phase !== "run" || !config.razorpay) return undefined
  return accountOf({ ...config.razorpay })
}
