import { TriangleAlertIcon } from "lucide-react"

import { GoogleG } from "@/components/auth/google-g"
import { rowButton } from "@/components/ui/button-variants"
import { Notice } from "@/components/ui/notice"
import { googleStartPath } from "@/lib/auth-return-path"
import { inAppBrowserLine, type InAppBrowser } from "@/lib/in-app-browser"
import { orRule } from "@/lib/layout"

// Continue with Google (ADR 0134), first on Sign in and Register, then the "or" before the email
// form. The button is a plain link to the /login/google route handler, never Next.js's Link, whose
// prefetch would start a sign-in on its own, and nofollow, so a crawler never starts one. Its words
// are in the store's sans beside Google's own G, with no script and no font of Google's, on the
// large outline button across the column. Inside Instagram's or Facebook's browser, where Google
// refuses to sign in, the line naming the app stands in its place, on the heads-up wash with its
// triangle, as DESIGN.md draws a warning, and no "or" follows. The forms carry no line about age:
// the Terms of sale say a shopper must be 18 or over to order, the owner's choice.

type Props = Readonly<{
  returnTo: string
  inAppBrowser: InAppBrowser | null
  /** The words between Google and the email form: "or", or Register's "or with your email". */
  or: string
  /** After a Google sign-in that didn't finish: the notice's id, and the button takes the focus. */
  refusalId?: string
}>

/** Continue with Google and the "or", or inside an app's browser the line alone. */
export function GoogleSignIn({ returnTo, inAppBrowser, or, refusalId }: Props) {
  if (inAppBrowser) return <InAppBrowserNotice app={inAppBrowser} />
  return (
    <>
      <a
        href={googleStartPath(returnTo)}
        rel="nofollow"
        aria-describedby={refusalId}
        autoFocus={refusalId !== undefined}
        className={rowButton("outline")}
      >
        <GoogleG />
        Continue with Google
      </a>
      <p className={orRule}>{or}</p>
    </>
  )
}

/** The line in Continue with Google's place inside Instagram's or Facebook's browser. */
function InAppBrowserNotice({ app }: { app: InAppBrowser }) {
  return (
    <Notice kind="warning">
      <TriangleAlertIcon aria-hidden="true" focusable="false" />
      <p>{inAppBrowserLine(app)}</p>
    </Notice>
  )
}
