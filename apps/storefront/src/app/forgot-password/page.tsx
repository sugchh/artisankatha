import type { Metadata } from "next"

import { ForgotPasswordForm } from "@/components/auth/forgot-password-page"
import { pageContainer } from "@/lib/layout"

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>

/**
 * Forgot is for one person, so a search engine is asked to leave this page out. Once the link is
 * asked for, the page's title says what to do next, as the page now does.
 */
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { sent, error } = await searchParams
  const asked = sent === "1" && error === undefined
  return {
    title: asked ? "Check your email" : "Forgot your password?",
    robots: { index: false, follow: false },
  }
}

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/** Forgot: Sign in's column, centred (components/auth/forgot-password-page.tsx). */
export default function ForgotPasswordPage({ searchParams }: Props) {
  return (
    <div className={`${pageContainer} py-12`}>
      <div className="mx-auto flex max-w-drawer flex-col gap-6">
        <ForgotPasswordForm searchParams={searchParams} />
      </div>
    </div>
  )
}
