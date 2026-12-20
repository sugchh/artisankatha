---
status: accepted
---

# Cloudflare counts visitors, everywhere but on a shopper's own pages

Slice 79 in round 3: lesson 135. The store is live and nobody knows how many people open it, where they come from, or how fast it is on their phones. The old store answered with Cloudflare Web Analytics (its ADRs 0040 and 0179). This brings it, on the same site in Cloudflare's dashboard.

- Cloudflare's script counts page views, the site a visitor came from, their country and browser, and how fast the page was for them (LCP, INP and CLS). It sets no cookie and keeps nothing in the browser, so the store needs no consent banner for it. It weighed 10,260 bytes on 21 December 2026.
- **It never starts on a shopper's own pages**: a page load that opens on the checkout, an order, the account, Sign in, Register or a password page. Their addresses can name an order, or carry a link that opens one. Cloudflare's own rules could leave paths out, but not on the free plan, and not for a script that a site adds itself. So the store decides: the root layout writes a short loader at the foot of every page (`lib/analytics.ts`), which reads the address the page load opened on and adds Cloudflare's script only when it counts.
- **Checkout is the browser's own link.** Cloudflare's script follows a shopper from page to page without a new load, and reports the address it finds. A soft move from the bag to the checkout would have counted the checkout. Now the checkout is a page load of its own, and the script of the page before it stays behind. On a slowed phone (a quarter of the Mac's speed, slow 4G) the checkout's form shows 0.35 s after the press, where a move inside the page took 0.26 s.
- **The header's account link still moves without a load**, so a shopper who goes from the shop to their account or to Sign in is counted there, and an order they open then at its address, with the order's id in it. A piece opened in a new tab from an order's page names that page as where it came from. The id opens nothing without the shopper's session, and Cloudflare already carries every request to the store. Lesson 135's Issue holds a way to end both.
- The loader comes after the page's own load, so it holds nothing up. It is plain text in the page, with no module of its own: `next/script` would add a client module to every page.
- **The token** is public, as every page carries it. It is in `deploy/build/production.env`, and the settings take nothing but 32 characters of 0-9 and a-f, so the loader can carry nothing else. The site in Cloudflare is set to "Enable with JS Snippet installation", or Cloudflare would add a script of its own to every page, the checkout too. `deploy/live.mjs` fails if it does.
- The Mac's stores have no token and count nobody.
- The security policy names Cloudflare's two hosts, and is the old store's whole again (ADR 0105).

## Tests

- Brought from the old store: `analytics.test.ts`, with each address written out, and `analytics.spec.ts`, beside the browse journeys so it runs at both widths. The account and sign-in pages are read there too.
- `npm run test:e2e` and `npm run test:lhci` build the storefront with a token of zeros, so every page carries the loader as production's do. Their browsers find no address for Cloudflare's host, and no test reaches it (ADR 0118). The speed budget allows a page that counts that one failed request and nothing else from another site. A page that doesn't count asks nothing of anyone.
- `deploy/live.mjs` weighs Cloudflare's script on the live store, at most 12 KB. The old store's check fetched it on every pull request, so a change of Cloudflare's could have failed a pull request that changed nothing.

## Considered options

- Cloudflare adding the script by itself. Rejected: one rule for the whole site, the checkout and the orders with it.
- Google Analytics. Rejected: it sets cookies and follows a visitor across sites, for questions the owner doesn't ask.
- Counting in the store's own database. Rejected: a table, a page to read it and a way to tell robots apart, for what Cloudflare gives.
