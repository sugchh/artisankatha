import type { Metadata } from "next"

import { ResetPasswordForm, liveLink } from "@/components/auth/reset-password-page"
import { pageContainer } from "@/lib/layout"

/**
 * Reset is for one person, so a search engine is asked to leave this page out. Its title says what
 * the page holds: the form while the link works, or the expired link.
 */
export async function generateMetadata(): Promise<Metadata> {
  return {
    title: (await liveLink()) ? "Choose a new password" : "This link has expired",
    robots: { index: false, follow: false },
  }
}

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/** Reset: Sign in's column, centred (components/auth/reset-password-page.tsx). */
export default function ResetPasswordPage({ searchParams }: Props) {
  return (
    <div className={`${pageContainer} py-12`}>
      <div className="mx-auto flex max-w-drawer flex-col gap-6">
        <ResetPasswordForm searchParams={searchParams} />
      </div>
    </div>
  )
}
