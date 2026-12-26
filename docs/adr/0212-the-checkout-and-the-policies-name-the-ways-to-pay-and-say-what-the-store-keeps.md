---
status: accepted
---

# The checkout and the policies name the ways to pay, and say what the store keeps

## Inside Instagram and Facebook the checkout says that paying online may not open

A link in a post opens in the app's own browser. [Razorpay's documents](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/troubleshooting-faqs/) say that its window "does not appear in certain browsers, for example, on Facebook and Instagram browsers", and that inside them it offers UPI and cards, but nothing that opens on a page of its own. On 25 December 2026 the owner decided that the checkout says so before the shopper tries.

- **The words name the app**: "Paying online may not open inside Instagram. Open this page in your browser, or choose cash on delivery."
- **They stand under "Payment", above the ways to pay**, in the warning notice that Sign in has there for Google (ADR 0134). A screen reader reads them with "Pay online".
- **Cash is named only where the bag can have it**, as in the checkout's other sentences (ADR 0204). So before the PIN code is answered, and where the courier takes none, the words end at "Open this page in your browser."
- **They aren't there while paying online is closed to the shopper** (ADR 0195) **or ordering is paused** (ADR 0126), since nobody can pay online then.
- **Only the two apps' own browsers have them**: Instagram's, Facebook's and Facebook Lite's. Messenger and Threads are apps of their own, and have none.

Pay still opens Razorpay's window there, as it may well work.

### How the store knows

The request's user agent names the app. `payingInside` in `lib/in-app-browser.ts` reads it on the server, so no script does, and the page hands its form the app's name.

**Nothing leaves the cache for it.** The checkout was drawn for each request already, as it holds the shopper's bag. What is kept for everybody is its loader, which knows no app, and the edge keeps nothing under `/checkout`. The build draws the same 55 routes, each in the same way, with this change and without it. The pages that are the same for everybody read no user agent.

Facebook on an iPhone has sent `MetaIAB Facebook` since 2026, with none of the marks that the store looked for. `inAppBrowserOf` knows it now, so Sign in and Register have the line about Google there too.

Neither app documents what it sends, so the cases hold strings that others published whole:

| Browser                      | From         | Published by                                                                                                               |
| ---------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Instagram on Android         | January 2026 | [51Degrees](https://51degrees.com/blog/webview-detection), which detects devices for a living                              |
| Instagram on an iPhone       | October 2026 | [HackerNoon](https://hackernoon.com/how-to-detect-instagram-facebook-and-tiktok-in-app-browsers)                           |
| Facebook on Android          | April 2024   | [51Degrees](https://51degrees.com/blog/importance-webview-detection)                                                       |
| Facebook on an iPhone        | March 2026   | [Discourse](https://meta.discourse.org/t/399440), from a server's log                                                      |
| Facebook on an older iPhone  | 2019         | [WhatIsMyBrowser](https://developers.whatismybrowser.com/learn/browser-detection/user-agents/unknown-user-agent-fragments) |
| Facebook Lite, and Messenger | 2024, 2023   | [UAParser.js](https://github.com/faisalman/ua-parser-js), in its tests                                                     |
| Threads                      | 2024         | [inapp-spy](https://github.com/shalanah/inapp-spy), in its tests                                                           |
| A phone's and a laptop's own | 2026         | Playwright's list of devices                                                                                               |

### Tests

`in-app.spec.ts` opens the checkout in a browser with each of the first four, at 360 by 740 px, and reads the line above the ways to pay, with cash and without it as the PIN code changes. It isn't there in Chrome and Safari on a phone and on a laptop, in Messenger, or once three payments of the hour went unpaid. `pause.spec.ts` has the pause. `in-app-browser.test.ts` has every string of the table. Each case failed first: with no line at all, or with one that every browser of Meta's had at all times.

On a store with the real Razorpay in test mode, 26 December 2026, its window opened for the user agent of Instagram and of Facebook as for Chrome's. It offered UPI, cards and wallets in all three, and netbanking and pay later in Chrome alone. That was Chromium with each app's user agent. No phone with the apps was tried.

### Considered

- **Razorpay's redirect**, which leaves the store's page for Razorpay's own and comes back with the payment. It is how Razorpay's documents get round this, and is a change to how the store takes a payment. Left for a step of its own.
- **Pay online turned off there.** Rejected: UPI and cards may work, and they are what most shoppers would choose.
- **A link that opens the phone's browser.** Rejected: Android and an iPhone each need one of their own, and each app decides whether it works.
- **The line in Messenger and Threads too.** Rejected: the owner asked for the two apps, and Messenger would read of Facebook. Some of Messenger's versions send just what Facebook sends (inapp-spy), and those do have the line, since nobody can tell them apart.
- **A script that looks whether the window opened.** Rejected: the shopper would have pressed Pay by then, and the page has words for a window that doesn't open (ADR 0204).

### Consequences

- **The bag stays behind in the app.** It is named by a cookie of the app's browser. A shopper who opens the checkout in their own browser signs in there, reads "Your bag is empty", and adds the pieces again.
- What an app sends can change at any of its updates. The shopper then has no line, as before this change.
