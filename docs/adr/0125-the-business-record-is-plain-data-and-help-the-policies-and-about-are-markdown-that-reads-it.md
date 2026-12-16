---
status: accepted
---

# The business record is plain data, and Help, the policies and About are Markdown that reads it

Slice 46 in round 3. The store told nobody who sells the pieces, how a return works or how to reach it. The owner chose on 15 December 2026 who the seller is, what About says of it, and that the old store's words come whole. On 16 December the owner asked that Help's questions open one at a time.

## Who sells

- The legal seller is SPECTRA, which holds the GSTIN. Every page names it as "SPECTRA, under Nanritam", and none says what kind of body it is, in the owner's words. ArtisanKatha is a project of Nanritam (Issue 24).
- Help gives the seller's details and the grievance officer, as India's E-Commerce Rules ask. A piece's page gives its "Seller details", as the Legal Metrology Rules ask. The footer gives the GSTIN and leads to the terms and the grievance page.
- A nodal officer, whom the Rules ask of a company alone, has no place in the record.

## The record

- `BUSINESS` in the shared package holds every fact about the business that a page, a rule or a script reads: the seller, the contacts, the delivery fee, cash on delivery, the returns, the dispatch, and the announcement. setup-store gives Medusa the same delivery fee the policies state.
- It is plain data. Its schema, `business.schema.ts`, holds each value to its shape, and only the record's test runs it. The old record parses itself as it loads, so a browser that needs one refusal's words loads the schema's library with them.
- The old record's marker for a value not filled in yet stays out: every value is the owner's.

## The pages

- The words are Markdown files in `apps/storefront/content/`. A file names a value by its key, `:setting{key="returns.window_days"}`, and a drawn part on a line of its own, `::delivery-fees`. The keys and the parts are closed lists in `lib/business-settings.ts`. A key or a part that isn't there throws as the page is drawn, and a test draws every file.
- The settings are written out before the Markdown is read, with two patterns and no new dependency. The old store parses them with `remark-directive`.
- Help and the policies read nothing but the release's own files, so Next.js draws them once, at the build. About asks for the stall's first page, which the shop shares.
- Each policy is a page of its own with an anchor for each section, so `/policies/delivery-and-returns#returns` is an address that Razorpay's checklist can take.
- The words come whole from the old store, also where a later lesson builds the part they speak of: the order email and its link, the invoice, the tracking, the refunds and Google. Nobody shops here before round 4. An Issue lists each such sentence with its lesson, to check before the store opens.
- Three promises stand in `business-settings.ts` until their own rule comes: the order link's 7 days (slice 68), the payment hold's 10 minutes (slice 58) and a refund's 5 to 7 working days (slice 66).
- Two of the old store's Issues are fixed in the words: by when a damaged or late piece is reported, and when a parcel is late (416); a wrong price, events outside the store's control, and the courts (417).
- Privacy comes with slice 78, so neither the policy menu nor the footer leads to it yet.

## Help's questions

They are native `<details>` that share a name, so the browser closes the open one as another opens, with no script. Google's guide to web platform features advises against it, since a shopper may want to compare two answers. These are short answers to separate questions, and the owner wants one at a time.

## What else the record brings

- The announcement bar over the header, the footer's two columns, the Help icon from 768 px and the help links in the phone's menu.
- The checkout's own header, with the lock, Help and the way back to the bag, and no footer. Its parts are in every page's header, hidden, and CSS alone shows them while the checkout is the page shown. The layout is one for every page and can't know the page.
- "By ordering you agree to the terms of sale and the returns policy", under the checkout's button. The form takes it as its own `agreement` until slice 58, whose old cases name a line for each way to pay ("By paying you agree…", "By placing this order you agree…") in `labels`. Slice 58 moves it there and drops the prop.
- "Delivery and returns" and "Seller details" on a piece's page, and the returns window in the service line and on a bag line.
- "How the stall works" on the home and, in full, on About.

## Old cases

- `business.test.ts`: the cases of the marker, of the kind of body and of the nodal officer stay out, for the reasons above. So does the delivery fee's own sum, which Medusa does (ADR 0007). The privacy contact, the pickup's name and the last day of a return wait for slices 78, 65 and 66.
- `lib/content.test.ts`: a statement of About's says in one line who confirmed it and when. The old one has a kind of source, and hides a demo's in production; here a saved fact is the owner's word (ADR 0112). The home's headline has no file, since the plate holds it. About's owner is no longer empty.
- `information-pages.test.tsx` and `information.spec.ts`: the seller's rows read "SPECTRA, under Nanritam" and "ArtisanKatha, a project of Nanritam". Privacy's cases wait.
- `navigation.test.ts`: the Blog's cases wait for slice 70, and Privacy's for slice 78.
- `home.spec.ts`'s first case runs, with Shop by type for the old Item types row (ADR 0121) and an empty alt on a card's photograph.

## Consequences

- A number of the business changes in one file, and every page, the bar, the bag and setup-store follow at the next release. A policy's `last_updated` changes with its words.
- The contacts in the record are the owner's own addresses and numbers, as the old store publishes them. They are in the repo's history from here on, so changing one later doesn't take the old one back.
