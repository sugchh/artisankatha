import type { Metadata } from "next"

import { SignInChoice } from "@/components/auth/sign-in-page"
import { pageContainer } from "@/lib/layout"

// Sign in is for a person, so a search engine is asked to leave this page out.
export const metadata: Metadata = { title: "Sign in", robots: { index: false, follow: false } }

type Props = Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

/** Sign in: the column the bag drawer's width, centred (components/auth/sign-in-page.tsx). */
export default function SignInPage({ searchParams }: Props) {
  return (
    <div className={`${pageContainer} py-12`}>
      <div className="mx-auto flex max-w-drawer flex-col gap-6">
        <SignInChoice searchParams={searchParams} />
      </div>
    </div>
  )
}
