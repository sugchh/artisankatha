import { TurnstileOnFirstTouch } from "@/components/commerce/turnstile-widget"
import { SECURITY_CHECK_UNAVAILABLE } from "@/lib/copy"
import { env } from "@/lib/env"

/**
 * Register's and Forgot's security check, loaded on the shopper's first touch of the form, where
 * the store has a site key. Without one, a development store shows no check (ADR 0135).
 */
export function FormSecurityCheck({ action }: Readonly<{ action: string }>) {
  const { turnstileSiteKey } = env().public
  return turnstileSiteKey ? (
    <TurnstileOnFirstTouch
      siteKey={turnstileSiteKey}
      action={action}
      unavailable={SECURITY_CHECK_UNAVAILABLE}
    />
  ) : null
}
