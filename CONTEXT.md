# ArtisanKatha

ArtisanKatha is an online store for India that sells its own stock of Indian craft goods, most of them one of a kind. It starts with crafts from West Bengal. These are the store's words, taken from the old store's `CONTEXT.md`. Use them in code, tests and copy. A new word gets its entry in the pull request that first uses it.

## Language

### The store

**ArtisanKatha**:
The brand a shopper sees. Its domain is ArtisanKatha.com, and the name on a page has no `.com`.
_Avoid_: ArtisanKatha.com as a displayed name, marketplace

**Storefront**:
Everything a shopper sees: the home page, the shop, a piece's page, the bag, the checkout, the order's page and the account pages.
_Avoid_: Website, frontend in copy

**Haat**:
The storefront's look, modelled on a village market stall: a cotton ground, one loud colour for the action, and one plain typeface for every word.
_Avoid_: Theme v2

**The stall**:
The warm name that copy gives the whole shop, as in "73 pieces in the stall". It never names a page.
_Avoid_: The marketplace, the website, the platform

**Shell**:
The frame round every page: the header with the lockup, then the page, then the footer. What Next.js draws of a page ahead of the request is another thing, always written in full: "the static shell".
_Avoid_: Layout, chrome, template

**Loader**:
The mark with its ring of stitches sewing itself round, alone in the middle of the screen, which every page shows until all of it is ready, and every search until its results come. In code it is `PageLoader` in `components/feedback/page-loader.tsx` (ADR 0159), and `SearchLoader` beside it on the search page (ADR 0165). A button that waits shows a spinner, which is another thing.
_Avoid_: Skeleton, placeholder, splash screen

**Operator**:
The one person with full access to Admin, who runs the store day to day. Today the operator is the owner.
_Avoid_: Admin user, staff, merchant

**Store switches**:
The only business values the operator changes without a release, on Admin's Store page: whether ordering is paused and the day it reopens, in the Ordering panel, and the dispatch holidays, in the metadata editor (ADR 0126). About's words change without a release too, in the About editor, and they are no business values.
_Avoid_: Store settings, feature flags, maintenance mode

**About editor**:
The page in Admin's Settings that draws the About page as a shopper sees it, where the operator types over any of its words and changes any of its six photographs. One Save puts the whole page live (ADR 0175).
_Avoid_: CMS, page builder, About form

**Place of About**:
One of the 16 texts of the About page that the operator types over, such as the greeting or the closing line. Each has a name and a limit on its letters, and one alone has paragraphs. In code they are the shared `ABOUT_PLACES`. A craft's place is another thing: the district or village it is at home in.
_Avoid_: Field, block, slot

**Saved version**:
One save of the About editor, kept whole: every word of the page and its six photographs. The newest that the store can read is the live one. The last 10 are kept, and the operator can bring any of them back into the editor. In code it is a `saved_version` row of the pages module, and what it holds is the shared `AboutV1`.
_Avoid_: Draft (a save is live at once), revision, backup

**Release's words**:
What About says when the storefront has no saved version to show: the words that ship with a release, with no photographs. They show before the first save, and while the backend can't answer (ADR 0175). In code they are the shared `ABOUT_RELEASE_WORDS`.
_Avoid_: Default content, placeholder, fallback in what the operator reads

**Business record**:
The facts about the business that a page, a rule or a script reads, written once in the shared `BUSINESS`: the seller and its GSTIN, the contacts, the delivery fee, cash on delivery, returns, dispatch and the announcement. It changes in a pull request and goes out with a release (ADR 0125).
_Avoid_: Config, settings, constants

**Business setting**:
One value of the business record as a content file names it, such as `:setting{key="returns.window_days"}`. The page writes the value in its place.
_Avoid_: Variable, placeholder, shortcode

**Seller**:
The body that sells the pieces and writes the invoices: SPECTRA, under Nanritam. ArtisanKatha is the name it trades under, and a project of Nanritam.
_Avoid_: Vendor, merchant, the kind of body SPECTRA is

**Grievance officer**:
The person who answers a complaint the stall's support couldn't settle, named on Help and the grievance page as India's E-Commerce Rules ask.
_Avoid_: Support, complaints team

**Pause notice**:
The one sentence of every place that shows a pause: "Checkout is paused until Monday 12 October." or "Checkout is paused for now." In code it is `pauseNotice` in the shared package (ADR 0126).
_Avoid_: Maintenance message, closed banner

**Fake**:
A small server of the tests' own that answers in place of an outside service: Razorpay, Shiprocket, Google's sign-in, Cloudflare's Turnstile check or Amazon SES. Only tests talk to a fake. The store that the owner runs talks to the real service, and production refuses a fake.
_Avoid_: Mock server, stub, demo mode, sandbox

**Error report**:
What each app sends Sentry when something fails that nobody refused on purpose: a fixed **label**, such as `refund_failed`, the record's ids, the error and the line of code it came from, and nothing about the shopper. Sentry emails the operator. In code it is `reportFailure` in each app (ADR 0150).
_Avoid_: Crash log, exception in what the operator reads

**Visitor count**:
Cloudflare's count of page views, where visitors come from and how fast the pages are for them, with no cookie. It never starts on a page load that opens on the checkout, an order, the account or sign-in. In code it is `beaconLoader` (ADR 0151).
_Avoid_: Analytics or tracking in copy, beacon

**Security check**:
Cloudflare's check (Turnstile) that a person, not a robot, sends Register, Forgot or a cash order. The storefront's widget hands the shopper's browser a token, usually without asking anything, and the backend asks Cloudflare whether the token is good for that form before it does anything. A shopper reads "a quick security check". In code it is `turnstile` (ADR 0135).
_Avoid_: Captcha, bot check, Turnstile in shopper copy

**Email frame**:
What every email of the store shares around its own words: the mark and the wordmark at its head, then the email's heading and body, then a footer that says how to ask, by replying or on WhatsApp in the support hours. Light only, in the system sans. In code it is `EmailLayout` (ADR 0127).
_Avoid_: Email template (a template is one email's own words), email theme

**Email check**:
The email `npx medusa exec ./src/scripts/email-check.ts` sends through SES, to the address SES sends from: proof that the backend's SES settings work, before any order sends one.
_Avoid_: Test email (a test talks to the fake SES)

**Order confirmation**:
The email that tells a shopper their order exists, sent once when it is placed, to the email of the account that placed it: the pieces and the sums, when it should arrive and where, how it was paid, what happens next, and a way to the order (ADR 0139).
_Avoid_: Receipt, invoice (an invoice is a GST record), order notification

**Order alert**:
The email that tells the operator about a new order, sent once to the address the backend's `ORDER_ALERT_EMAIL` names: how it was paid and its total, the pieces, where they go, and the order in Admin. A cash order's alert says to confirm it by phone first.
_Avoid_: Owner email, admin notification, new-order notification

**Export**:
The file that Admin makes of a list, of orders, pieces, customers or stock, and links in its notice. The backend keeps it for an hour, for a signed-in operator alone (ADR 0214).
_Avoid_: Report, download, GST register (that one comes from the tax documents)

**Follow-up**:
Something the store owes once an order is placed, shipped, delivered, cancelled, refunded or returned: an email to its buyer, the order alert, a credit note, its cash recorded as paid, or its payment online recorded when a crash left it off the order (ADR 0168). Each is owed once, however often it is tried (ADR 0164).
_Avoid_: Notification (that is the emails alone), side effect, event (what Medusa announces; a follow-up is what comes of it)

**Order link**:
The link in every order email to the shopper, `<storefront>/order/<token>`, that opens the order, its steps and its invoice in any browser, with no sign-in, for 7 days from that email. Its token names the order and when it ends, signed with the backend's `ORDER_LINK_SECRET`; the storefront moves it into the 24-hour order cookie and shows the order at `/order/view` (ADR 0145).
_Avoid_: Magic link (that signs a person in; this opens one order), guest link, tracking link (the courier's)

**Password link**:
The link in the email that Forgot sends, `<storefront>/reset-password/<token>`, that lets a shopper choose a new password, once, within 15 minutes. It is live until then unless it was used, when a password was saved since it was sent, or replaced, when a newer link took its place. After its 15 minutes it is expired, whatever became of it (ADR 0215).
_Avoid_: Reset link, magic link (this signs nobody in until a password is saved), spent link (say used)

**Tax invoice**:
The GST record of what an order charged, one issued per order, numbered in its financial year (`AK/26-27/000123`) when the operator issues it, and drawn as a PDF on each download: SPECTRA as the seller, the buyer, the place of supply, each line's HSN, taxable value and tax, and the parcel's Legal Metrology declaration on a page of its own (ADR 0140).
_Avoid_: Receipt, bill, order invoice

**Invoice number**:
The tax invoice's own number, consecutive in its series and financial year and never reused, as `AK/26-27/000123`; never the order's number, which can skip.
_Avoid_: Invoice id, order number

**Tax document**:
A tax invoice or a credit note: one `tax_document` row, numbered in its own series and financial year, holding everything its PDF states.
_Avoid_: Invoice record, GST document

**Credit note**:
The GST document that takes back part or all of an issued tax invoice, numbered in its own series (`AKCN/26-27/00007`) and naming the invoice it corrects: one for each refund, for each return of an order nobody paid for yet, and for an order cancelled once its invoice can no longer be cancelled. What it takes back is laid over the invoice's own lines (ADR 0144).
_Avoid_: Refund note, refund receipt, debit note

**Cancelled invoice**:
A tax invoice whose order was cancelled before its goods left, in the invoice's own IST month and before any credit note answered it, or that an edit before the parcel had replaced by a new one (ADR 0192). It keeps its number and its lines, says Cancelled, and is listed so in the GST register (ADR 0144).
_Avoid_: Deleted invoice, void invoice, credit note when the invoice itself is cancelled

**GST register**:
The CSV the operator sends the accountant each month: one row per line of every tax document issued in the period, cancelled ones and skipped numbers included, written by `gst-register` from the documents themselves (ADR 0144).
_Avoid_: Sales report, GST return (the accountant files that), invoice export

**Financial year**:
India's tax year, 1 April to 31 March in IST, written with two-digit years as `26-27`. Each series of tax documents starts again from 1 in each one.
_Avoid_: Fiscal year, tax year

**Declaration**:
The parcel's Legal Metrology facts for each piece (its generic name, net quantity, MRP, country of origin and piece code) with who packs it and whom to ask, on a page of its own after the tax invoice, in the words of the piece's page.
_Avoid_: Legal page, packaging label

### The catalogue

**Piece**:
One thing the store sells, as a shopper sees it: a single object, or a small batch of the same object under one listing. In code it is Medusa's product.
_Avoid_: Product or SKU in copy, item

**Catalogue**:
Every published piece that a shopper can browse.
_Avoid_: Inventory, product list

**Listing**:
One page of pieces that a shopper browses: the shop, one kind of piece, one craft's pieces or what a search found, narrowed by its filters, in one order. In code the backend's `GET /store/catalog` answers it, and the storefront's `readCatalog` reads it.
_Avoid_: Product list, PLP, search results when no search was made

**Search**:
The listing of the pieces that hold every word of a term a shopper types, at `/search?q=`. It reads a piece's title and subtitle, its craft in any of its accepted spellings, its item type, its kind, its materials, its place and its SKUs. Before a term the page is the **search start**. In code the backend's `resolveCatalog` finds the pieces by their search text (ADR 0123).
_Avoid_: Query in copy, lookup, filter (a filter narrows a listing)

**End panel**:
The panel after a listing's last piece, which says how many pieces wait outside its filters, or what else the stall holds, and offers the one way to them. Every listing closes with it. In code it is `components/listing/end-panel.tsx`.
_Avoid_: Load more, footer banner, cross-sell

**Craft**:
A named craft tradition, such as Kantha, Dokra, Sabai or Pattachitra, with its other accepted spellings, its name in its own script and the places it is at home. Every piece belongs to exactly one craft, and each craft has its own page. In code the list is `CRAFTS` in the shared `vocab/crafts.ts`, and a new craft joins it only with the owner's approval.
_Avoid_: Category, art form, technique

**Crafts of India**:
The storefront's section for its crafts: the crafts index at `/crafts`, which lists every craft with pieces for sale, most sold first, and the name that leads to it. In code `readLiveCraftRows` in `lib/crafts.ts` lists them.
_Avoid_: Crafts of Bengal, category tiles

**Craft page**:
The page of one craft, at `/crafts/<handle>`: its names, its summary, how many of its pieces are for sale, its district and state, its story with the sources it draws on, and its pieces for sale as a listing. The summary and the story are the craft's content file, `content/crafts/<handle>.md`. It states facts about the tradition, never about one piece.
_Avoid_: Craft collection, craft landing page

**Craft passage**:
The panel that closes a piece's page before Similar pieces: the craft's name, its summary and the way to its page, with how many of its pieces are in the stall. A sold piece's page has none, since its note leads to the craft. In code it is `components/piece/craft-passage.tsx`.
_Avoid_: About the craft, craft blurb, brand story

**Provenance line**:
The sentence under a piece's title that names its craft, as a link, and its place: "Kantha, a craft of Birbhum, West Bengal.", or "Kantha from Nanoor, Birbhum, West Bengal." when the operator named the village or cluster. In code it is `provenance` in `lib/product.ts`.
_Avoid_: Origin badge, location chip, made-in label

**Product facts**:
The typed, checked statements about one piece that its page may show, such as its stock nature (a listing value that behaves as one of a kind, a small batch, or made to order) and the days it takes to leave the studio. In code they are the catalog module's `product_details`, one row for each piece. The operator saves them in Admin, and a saved fact is the owner's word: nothing records where it came from (ADR 0112).
_Avoid_: Metadata, attributes, specs when the whole set is meant

**Listing value**:
One of the values a piece's stock nature, making method, materials or specs may hold: its words, and what it behaves as, such as a "Seasonal batch" that behaves as a small batch. The built-in ones are in code. The operator adds the store's own in Admin's settings, and retires one to take it off the facts form while the pieces that have it keep it. In code the one table is `catalogue/values.ts`, and the store's own are `listing_value` rows (ADR 0122).
_Avoid_: Custom field, option, attribute value, tag

**Publish gate**:
The rule that decides whether the shop shows a published piece: every fact its page needs is filled in, no word in its title, subtitle, description or alt text claims what its facts don't support, and its SKUs, price, parcel, HS code, category and stock are in order. In code it is `assertPublishable`, run on every catalogue load and for Admin's panel (ADR 0114).
_Avoid_: Validation, approval, moderation

**Readiness**:
What the publish gate says of one piece: its verdict (Live on the store, Ready to publish, Not ready to publish, or Published but hidden from the store), the blockers that hide it, and the warnings that don't.
_Avoid_: Status, health, score

**Claim word**:
A word in a piece's own words that states a fact, such as "handmade", "silk" or "GI", allowed only when the piece's facts support it, and some never. In code the rules are `lintClaims` in `catalogue/claims.ts`.
_Avoid_: Banned word, keyword

**SKU**:
The code of one variant, `<CRAFT>-<TYPE>-<NNN>`: its craft's code, its item type's code and a number, as in PATT-FAN-007. The next free SKU is one past the highest that has the piece's prefix.
_Avoid_: Product code, item number

**Photograph**:
A picture of a piece, or one for the About page, that the operator uploads in Admin. The backend keeps only a copy written again with nothing hidden in it, in R2 or in its own `static` folder, and the storefront shows it resized for each screen. In code a piece's are Medusa's product images (ADR 0115), and About's are addresses in its saved version.
_Avoid_: Image, media, asset, when such a picture is meant

**Arrival batch**:
The pieces that arrived at the stall together on one day, such as the Kantha unpacked on 11 December. A piece in a batch carries "Arrived 11 Dec" on its card for 21 days, the home's plate shows the newest batch, and the shop lists one batch at `?batch=`. The shop's newest come first by their batch's day. In code it is a Medusa collection whose metadata holds the day (`ArrivalBatchV1`, ADR 0116).
_Avoid_: Collection in copy, drop, release

**Badge**:
The one label a card carries under its photograph, chosen in a fixed order: Sold out, Temporarily reserved, One of a kind, Assorted design, Made to order, then Arrived 2 Oct. Every word comes from the store's data. In code it is `badgeFor` in `catalogue/badges.ts`.
_Avoid_: Tag, sticker, chip (a chip is an applied filter)

**Plate**:
The head of the home: the newest arrival batch in four of its own photographs, the day it was unpacked and "See the new batch"; with no batch, the store's own headline and "Shop all pieces". In code `lib/home.ts` chooses it and `components/editorial/plate.tsx` draws it.
_Avoid_: Hero, banner

**Showcase**:
A section that sets a heading, a line and one way to the pieces beside four of their photographs, for any craft. The plate is the home's. In code it is `components/editorial/showcase.tsx` (ADR 0169).
_Avoid_: Feature (the Blog's newest post), hero, banner

**Maker's thread**:
The one line that joins a showcase's words to its photographs, drawn as the craft is made: a running stitch and its needle for kantha, the wound wax wire for dokra, and the mark's own stitch for the rest. In code it is `components/editorial/makers-thread.tsx`.
_Avoid_: Squiggle, connector, divider

**Item type**:
What a piece is as an object: a saree, a diary, a hand fan. Every piece has one. In code it is Medusa's product type.
_Avoid_: Category (a kind of piece, such as Textiles), product kind

**Shop by type**:
The row under the header of the home, the shop, each kind of piece and the search: the item types with pieces for sale, most sold first, as many as the screen's width fits, then All types, which opens every type from A to Z. In code `lib/type-rail.ts` chooses its tiles and `components/listing/type-rail.tsx` draws them.
_Avoid_: Craft rail, category carousel, quick links

**Listing details**:
The section of Admin's product page where the operator reads a piece's product facts and edits them, with its variants' SKUs, in a drawer. In code it is the widget `src/admin/widgets/listing-details.tsx` (ADR 0113).
_Avoid_: Facts widget, product form

### Bag, payment and orders

**Shopping bag**:
A shopper's choice of pieces before the checkout. In code it is the cart, and a shopper only ever reads "bag".
_Avoid_: Cart in copy, basket

**Bag line**:
One piece in the bag, with its quantity and its amount. In code it is the cart's line item.
_Avoid_: Cart item

**Order number**:
What names an order to its buyer: `AK-` and the number Medusa gave the order, as AK-1042. Orders count from AK-1001, and a number can be skipped. The store's pages, its emails, the tax documents and the GST register write it so. Admin and the operator's scripts write the same number as #1042. In code it is `orderNumber`, made from `display_id` (ADR 0163).
_Avoid_: Order id (Medusa's own `order_…`), order reference (Shiprocket's, which ends in -2 for a parcel booked again), display id in copy

**Last order**:
The order that the bag a browser still names became. The empty bag names it to its shopper for a day after it was placed (ADR 0203).
_Avoid_: Recent order, previous order

**Order summary**:
The rows that sum an order: the subtotal of its pieces, a discount, delivery, and the total. They always add up to the total, which is what the shopper was charged. An order that was edited since has one row more: "Pieces taken out", what was paid for pieces that are no longer in it, or "Not paid yet", what an added piece still costs (ADR 0194).
_Avoid_: Cart totals, price breakdown

**Standard delivery**:
The one way to deliver: by courier, free from ₹1,500 and ₹99 below it.
_Avoid_: Shipping method, shipping rate

**Cash on delivery**:
The buyer pays the courier when the parcel comes. The store takes it for an order of up to ₹5,000.
_Avoid_: COD in copy, pay later

**Cash-on-delivery offer**:
Whether a bag is offered cash on delivery before the shopper's details are saved: the business record offers it, every piece allows it, the total is within the ceiling, the account has room for another cash order (ADR 0195) and the courier collects cash at the PIN code. The phone is checked when the order is placed, not here, since the delivery check runs while the shopper is still typing it. Before any PIN code is known, the bag's own part of it (the record, the pieces and the ceiling) is what the bag and the checkout say.
_Avoid_: COD eligibility for the delivery check's answer, COD check

**Payment attempt**:
One press of Pay, or one cash order, for exact bag contents, amount, delivery address and way to pay. It carries the payment hold and ends as an order, expired, or refunded.
_Avoid_: Checkout session, payment intent, transaction

**Payment hold**:
A claim of 10 minutes on the pieces a payment attempt pays for, which other shoppers read as Temporarily reserved until it is paid, runs out or is replaced; a hold for short. A bag alone never holds anything.
_Avoid_: Reservation, timer, sold stock while a payment is open

**Payment limits**:
What one shopper can hold, order in cash and get back at one time: the pieces of an order paid online, the unpaid holds of a day, the payments of a day that went back for a changed bag, and the cash orders on their way. They count one mailbox, whichever of its accounts pays (ADR 0210). A shopper at a limit still has the other way to pay (ADR 0195).
_Avoid_: Ban, block, fraud check, rate limit (that counts tries, whoever makes them)

**Mailbox**:
Where an account's own email arrives, which the payment limits take for one shopper: the email in lower case, without the part from the first `+` on, and at Gmail, whose other name is googlemail.com, without its dots. It is worked out each time and stored nowhere. Signing in and every email go by the address as the shopper gave it (ADR 0210).
_Avoid_: Email address (one mailbox can have several), inbox, duplicate account, linked account

**Still to refund**:
What the payments by Razorpay of a cancelled order have left to give back, since Razorpay refused the refund or couldn't be reached. The follow-up job tries it again for 30 days, and after that it waits for the operator's Refund. Order operations says how much it is, and which of the two is so (ADR 0200).
_Avoid_: Waiting refund (the job sends none of those), outstanding (Medusa's own, of the whole order)

**Earlier refund**:
What had gone back of an order before it was cancelled. Cancel order writes it on the order just before, since nothing tells it from the cancellation's own refund afterwards. The cancelled email and the order's page name the two apart. One that the bank failed isn't in it (ADR 0205).
_Avoid_: Part refund (it can be all of the order), first refund (there can be several)

**Waiting refund**:
An order's refund that didn't go and that only the operator's press sends: one pressed in Admin that never reached Razorpay, or one that Razorpay took and the shopper's bank then failed. Order operations lists it, and Sentry tells of it each day until it has gone or the operator dismisses it. The first kind is over with its order's cancellation too. In code it is a `waiting_refund` row (ADR 0200).
_Avoid_: Pending refund (Medusa's own, of which nobody knows yet whether it went), refused refund (Razorpay said no, and nothing waits), refund owed

**Cash order on its way**:
A cash order that is placed and neither delivered, back at the warehouse nor cancelled, whether its parcel has left or not.
_Avoid_: Open order, pending order, unpaid order

**Late payment**:
A payment that arrives after its hold ran out. It becomes an order if the pieces are still free; otherwise it is refunded.
_Avoid_: Failed payment, orphan payment

**Unhonoured payment**:
A payment that reached the store but can't become the order it paid for: the bag or its address changed while the shopper paid, the bag was ordered in cash (ADR 0205), the pieces were gone when it arrived, or the store couldn't make the order (ADR 0190). It is refunded in full, once, and the shopper's account gets an email that says which.
_Avoid_: Failed payment, rejected payment, late refund (a late payment is only one kind)

**Unmatched payment**:
A payment on an attempt's Razorpay order that isn't for the attempt's amount, so it pays for nothing. The store makes no order of it and doesn't give it back by itself: the operator is told (ADR 0190).
_Avoid_: Wrong payment, extra payment (that is a second one of the right amount)

**Reconciler**:
The store's own job, every two minutes, that finishes what the shopper's browser and Razorpay left undone: it turns paid attempts nobody confirmed into orders or refunds, ends holds whose time ran out, and follows each refund until Razorpay has made it. A refund that Razorpay refuses it tries again for 30 days, and one that Razorpay took and then failed it leaves to the operator (ADR 0200). Once an attempt's 72 hours are over it takes the **last look**: Razorpay is asked once more, so that no money stays on an attempt that nobody comes back to (ADR 0190). A run starts no new visit after five minutes, and the next goes on with those it left (ADR 0211).
_Avoid_: Cron, payment sync, payment scan

**Follow-up job**:
The store's own job, every five minutes, that does the follow-ups an order is still owed, for 3 days after each thing that happened to it. It reports a half-made order and repairs none (ADR 0164). It also looks after an order's refunds, for 30 days, and gives back what a cancelled order kept (ADR 0191). It tells the operator once a day, for as long as it is so, of each waiting refund (ADR 0200), and of an order whose parcel is back and whose money isn't (ADR 0206). The reconciler is another job: it finishes payments, an order that a dead backend was making among them, and this one what comes after them.
_Avoid_: Cron, email retry, sweeper

**Silent job**:
One of the store's two jobs, the reconciler or the follow-up job, that has ended no run for more than 15 minutes while the backend ran: a run hangs, or nothing starts one. The backend itself looks every half minute, and tells the operator once a day until a run ends. In code it is `job_silent` (ADR 0211).
_Avoid_: Failed job (a run that fails has ended, and is reported by itself), dead cron, missed run

**Half-made order**:
An order that stands without all that an order has: one with no payment of its own recorded, one with a piece left to send that isn't reserved, or a leftover copy that its payment attempt doesn't name. Nearly always the backend died as it made it. Settle gives it what it can (ADR 0193), and the operator repairs the rest by hand (ADR 0164).
_Avoid_: Failed order, orphan order, unpaid order (nobody has paid that one yet)

**Payment-confirming page**:
The page that waits while a payment has reached the store but isn't an order yet: it says the payment is being confirmed, opens the order by itself once there is one, and never calls the payment failed. When the payment can't become an order, it says it is being refunded, or that the refund takes longer than usual while Razorpay hasn't taken it (ADR 0200).
_Avoid_: Processing screen, payment failed

**Customer account**:
A shopper's registered identity. The checkout needs one, and browsing and the bag don't. Every order belongs to the account that placed it.
_Avoid_: User, login, profile

**Closed account**:
A customer account that the operator ended with Delete in Admin. Who the shopper is and every way they sign in are erased for good. The orders stay whole, with their invoices and emails, and one row says that the account was closed and names nobody. In code it is a `closed_account` row of the accounts module (ADR 0217).
_Avoid_: Deleted account, disabled account, anonymised account

**Paise**:
The unit the store's code counts money in: ₹1 is 100 paise, always a whole number. Medusa counts in rupees, and `toPaise` crosses over.
_Avoid_: A rupee amount with decimals in code

**GST rate class**:
Which GST rate a piece is taxed at: Flat 3 (imitation jewellery), Flat 5, Flat 18, or Apparel threshold, 5% up to ₹2,625 a piece after discount and 18% above. Every price includes it. A piece without one isn't shown.
_Avoid_: Tax category, HSN rate, VAT

**Place of supply**:
The state a parcel is delivered to, as its address's state code (`in-mh`). Compared with the warehouse's state, it decides the supply type.
_Avoid_: Shipping state, buyer's state

**Supply type**:
Intra-state when the place of supply is the warehouse's state, where the GST is CGST and SGST at half the rate each; inter-state otherwise, where it is one IGST line.
_Avoid_: Local or national tax

### Delivery

**Warehouse**:
The one place pieces ship from: the store's first stock location, whose address is the courier's pickup address, whose PIN code starts every delivery promise and whose state decides how GST splits. The operator enters it before the store sells; development runs on a demo address.
_Avoid_: Fulfilment centre, studio or shop when the shipping origin is meant, location on its own

**Dispatch day**:
A day the store hands parcels to the courier: Monday to Saturday, minus the holidays the operator enters in the store switches. The dispatch lead time counts only these days; the delivery window counts every day.
_Avoid_: Business day, working day when the courier's calendar is meant

**Dispatch lead time**:
The range of dispatch days between an order and its dispatch, declared for each piece: short for a piece ready to ship, longer for one made to order.
_Avoid_: Processing time, handling time, delivery time

**Delivery window**:
The days within which a parcel should reach the buyer: from the dispatch date plus the courier's shortest estimate, to the date plus its longest and the festive buffer.
_Avoid_: ETA, expected delivery date when a single date is implied

**Delivery promise**:
The dispatch-by date and the delivery window for a piece or a bag at a PIN code, counted from the warehouse's next dispatch day. There is none while the courier gives no estimate.
_Avoid_: Estimate, SLA, per-page delivery date

**Delivery check**:
The form on a piece's page that takes a delivery PIN code and answers, in words, the delivery window for that piece (its own dispatch lead time counted) and whether cash on delivery is available there, or that the PIN code can't be served yet. It keeps no PIN code between pages.
_Avoid_: Serviceability check, pincode widget, ETA calculator

**Serviceability**:
Whether a courier delivers to a PIN code from the warehouse, and whether one collects cash on delivery there, as Shiprocket answers it. When Shiprocket can't be asked, paying online is assumed possible and cash on delivery is not.
_Avoid_: Coverage, deliverability, pin check

**Shipment**:
The operator's dispatch of one order through the courier: invoice issued, courier order created, AWB assigned, pickup requested, label ready, then fulfilled. It can be resumed if a courier step fails, and it ends delivered, returned to origin or cancelled. An order whose fulfilment was cancelled before its goods left is shipped again as a new shipment on the same invoice (ADR 0141).
_Avoid_: Fulfilment when the whole courier process is meant, consignment, dispatch record

**AWB**:
The courier's number for one parcel, which Shiprocket assigns when the courier is booked. A parcel that another courier takes over gets a new one, which the store follows from its first scan on (ADR 0207). The shopper sees it under On its way, with the courier's tracking page.
_Avoid_: Tracking ID, waybill, e-way bill

**Pickup location**:
The courier's record of the warehouse's address, under the name every shipment gives the courier as where to collect the parcel, "Para, Purulia" in the business record. The owner keeps it the same as the warehouse.
_Avoid_: Warehouse when the courier's copy is meant, pickup address, origin

**Phone confirmation**:
The operator's call or WhatsApp message in which the buyer of a cash-on-delivery order confirms it. A cash-on-delivery order ships only once it is recorded, as "Confirmed by phone".
_Avoid_: COD verification, order approval

**E-way bill**:
The GST document a consignment worth ₹50,000 or more travels with, generated by the operator from the order's issued invoice before the courier is booked.
_Avoid_: Waybill, AWB, transport document

**Order stage**:
Where an order stands, as its buyer reads it on the order's page and on Your orders: Placed, Packed, On its way, Delivered, Coming back to us, Came back to us or Cancelled. It is worked out at each read and never stored: from the order, its parcels and the courier's scans. Of several parcels, a delivered one says it, or else one still on its way out, or else one that is coming back (ADR 0206).
_Avoid_: Order status (Medusa's own), courier status, shipment stage (the operator's, in Order operations)

**Courier status**:
The courier's latest word on a shipment's parcel, in its own label (Picked up, In transit, Delivered and the like). The operator sees it as written, and so does the buyer, until the parcel comes back: from then on the order stage alone says where it is. Picked up or Shipped makes the order shipped, a Delivered the courier's own tracking confirms makes it delivered, a label of the way back makes it coming back, Returned to origin and Cancelled end the shipment, and every other status is only shown (ADRs 0143 and 0206).
_Avoid_: Shipment status, tracking status, order status when the courier's word is meant

**Return to origin**:
A parcel the courier brings back to the store undelivered, for example after a refused cash-on-delivery order. The buyer reads "Coming back to us" from the courier's first scan of the way back, and "Came back to us" once the warehouse has it (ADR 0206). The shipment ends there, and the order offers no Create shipment but Receive the parcel, which opens the return for its pieces (ADR 0192).
_Avoid_: RTO in customer copy, failed delivery

**Image**:
One app packed with everything it needs to run, built from one commit by its Dockerfile: the backend's, and the storefront's for one set of public values. A release builds the two for the server (`ghcr.io/sugchh/artisankatha-backend:<sha>`), with its deploy image beside them, and the server pulls each by its digest. The Mac builds its own of each (`artisankatha-backend:mac-<sha>`), and pulls and pushes neither. A container is an image running (ADRs 0146 and 0153).
_Avoid_: Build (that is `next build` or `medusa build` inside it), container when the file is meant

**Deploy image**:
The files one commit's deploy needs on the server, and nothing else: its `compose.prod.yml`, its `Caddyfile`, `settings.sh`, `switch.sh` and the backup's files, in an image built from nothing (`deploy/Dockerfile`, `ghcr.io/sugchh/artisankatha-deploy`). A release builds it with the two images, and release's program on the server pulls it by its digest, copies its files out and runs that `switch.sh`. It runs no app, and no container of it ever starts (ADR 0153).
_Avoid_: Image alone, which is one of the store's two apps; artifact

**Edge**:
Caddy, in front of the storefront and the backend: it answers the store's four hostnames, sends each request to the app that serves it or refuses it, drops the headers a caller could forge, and keeps the access log (`deploy/Caddyfile`, ADR 0146). On the server, Cloudflare stands in front of it.
_Avoid_: Proxy alone, load balancer (there is one of each app), firewall

**Image check**:
The part of the check that builds a release's three images from a pull request's commit, then tries the store they run behind the edge, in production mode and with no way out to the internet. It pushes nothing. The same command runs it on the Mac (`npm run test:images`, ADR 0162).
_Avoid_: CI stack, smoke test, container test

**Server**:
The one Ubuntu machine in Mumbai that runs the store, set up from `deploy/host` (ADR 0147). The operator logs in to it as `ops`, GitHub logs in as `release`, which can only switch it to a release (ADR 0153), and `deploy` runs the store on it.
_Avoid_: VPS; host, which is the company that rents it to the store; server when the backend is meant

**Tunnel**:
The connection cloudflared on the server opens to Cloudflare, through which every request for the store's hostnames comes in, so the server opens no web port: `artisankatha-production` (`deploy/host/etc/cloudflared/config.yml`, ADR 0147).
_Avoid_: Proxy, VPN

**Release**:
A version of the store, `vMAJOR.MINOR.PATCH`: an annotated tag on one commit of `main`, whose notes are that version's section of `CHANGELOG.md` (ADR 0106). Merging its release pull request makes it, and GitHub then builds its images and deploys it (ADR 0153): nothing but a release reaches the server.
_Avoid_: Deploy, which is putting a commit on the server; version alone, when the tag is meant; ship

**Deploy**:
Putting one release's commit on the server, from GitHub: its images by digest, the project's files, the database's changes, then the containers (`.github/workflows/release.yml` and `deploy/switch.sh`, ADRs 0148 and 0153). To go back is to deploy an earlier release, with the workflow's button, or, from the Mac, to switch the server to a commit it ran before.
_Avoid_: Release, which is a version with a tag; push, which only sends an image or a branch to GitHub

**Dump**:
The store's whole database as it was at one moment, in one file, encrypted so that only the operator's two private keys open it. `<time>.dump.age` under `dumps/` stays 30 days, and the month's first is kept again under `monthly/` for eight years (ADR 0149).
_Avoid_: Export, which is a file Admin makes; snapshot, which is the host's copy of the whole server

**Backup**:
One run of `deploy/backup/backup.sh`: a dump with both providers, Cloudflare R2 and Amazon S3 in Mumbai, and a copy of every new photograph in Mumbai. The server makes one every night, and before it deploys a commit that has never run healthy there (ADRs 0149 and 0153).
_Avoid_: Dump, when the photographs are meant too

**Restore**:
Putting an opened dump in the place of the store's database (`deploy/backup/restore.sh`, ADR 0149). It takes away whatever the store got after the dump, so it is never a way to undo a deploy: that is going back.
_Avoid_: Rollback, recovery

**Change file**:
What changed in the store's databases in a minute at most, as Postgres itself writes it down, encrypted like a dump and sent to both providers. Each stays 15 days (ADR 0166).
_Avoid_: WAL file or segment in what the operator reads, log (that is the server's journal), incremental backup

**Full copy**:
Postgres's own files as they were at one moment of the night, encrypted and sent to both providers: where a rewind starts, before it replays the change files (ADR 0166).
_Avoid_: Dump (one database in one file, which a restore takes), base backup, snapshot

**Rewind**:
Building a copy of the store's database as it was at a minute the operator names, within the last 14 days, beside the live one. It changes nothing in the live store (ADR 0166).
_Avoid_: Restore, which puts a database in the live one's place; rollback; point-in-time recovery

**Rewound copy**:
The database a rewind builds on the server, which the operator can read and no backend runs on. It goes when the operator says so, and by itself after 24 hours (ADR 0166).
_Avoid_: Backup, staging, test database
