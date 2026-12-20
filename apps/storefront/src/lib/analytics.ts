// The visitor count (ADR 0151): Cloudflare Web Analytics, whose script counts a page's views, the
// site a visitor came from, and how fast the page was for them. It sets no cookie and keeps nothing
// in the browser.
//
// It never runs on the checkout, an order's page, the account or sign-in, whose addresses can name
// an order or a person. Cloudflare's script follows a shopper from page to page without a new load,
// and reports the address it finds at that moment, so the rule holds for a page load: this loader
// reads the address the load opened on, and adds the script only when it counts. So Checkout is a
// link of the browser's own (checkout-link.tsx): the checkout is a new load, and the script of the
// page before it stays behind. From a page that counts, the header's account link moves without a
// load, and that view is reported as /account.
//
// The root layout writes the loader at the foot of every page as plain text, so no page fetches a
// module for it, and Cloudflare's script comes after the page's own load.

const SCRIPT = "https://static.cloudflareinsights.com/beacon.min.js"

/** The pages that never count, each with every page under it. */
const UNCOUNTED = [
  "/checkout",
  "/order",
  "/account",
  "/login",
  "/register",
  "/forgot-password",
  "/reset-password",
]
const UNCOUNTED_PATH = new RegExp(`^(?:${UNCOUNTED.join("|")})(?:/|$)`)

/** The script that adds Cloudflare's, with the site's token, once a page load that counts is over. */
export function beaconLoader(token: string): string {
  const config = JSON.stringify(JSON.stringify({ token }))
  return (
    `if(!${UNCOUNTED_PATH}.test(location.pathname))addEventListener("load",()=>{` +
    `const beacon=document.createElement("script");beacon.src="${SCRIPT}";` +
    `beacon.dataset.cfBeacon=${config};document.body.append(beacon)},{once:true})`
  )
}
