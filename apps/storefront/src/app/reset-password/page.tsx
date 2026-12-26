import type { Metadata } from "next"

import {
  LINK_HEADINGS,
  ResetPasswordForm,
  readOpenedLink,
} from "@/components/auth/reset-password-page"
import { pageContainer } from "@/lib/layout"

/**
 * Reset is for one person, so a search engine is asked to leave this page out. Its title is its
 * heading, which says what became of the link.
 */
export async function generateMetadata(): Promise<Metadata> {
  return {
    title: LINK_HEADINGS[(await readOpenedLink()).state],
    robots: { index: false, follow: false },
  }
}

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>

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
