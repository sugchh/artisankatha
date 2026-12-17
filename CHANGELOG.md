# Changelog

What changed in the store for its shoppers and its operator, in [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)'s form, with each release a [semantic version](https://semver.org/) tag on `main`. A pull request whose change a shopper or the operator notices adds its lines under `[Unreleased]`, in the section that fits, and a release pull request cuts them into the version with `node scripts/changelog.mjs cut`. The release's tag carries the version's notes: `node scripts/changelog.mjs notes 0.2.0 | git tag -a v0.2.0 --cleanup=whitespace -F -`, where `--cleanup=whitespace` keeps the `###` headings that git would drop as comments. The store stays below 1.0.0 until it goes live; from 1.0.0, a change that breaks something the operator or a shopper relied on starts its line `Breaking:` and says what to do. Release 0.1.0 was written afterwards, from round 1's pull requests. ADR 0106 has the rules.

## [Unreleased]

### Added

- The account has three pages. Your orders lists ten orders a page, newest first, each opening on its own page with where it stands, its pieces, its sums and how to ask about it. Addresses adds, edits, makes default and deletes the addresses the checkout offers. Your details changes the name and the mobile number, connects Google to the account, and sends a link to change the password. Sign out ends Your details on a phone, and sits in the account's sidebar from 1,440 px.
- Every photograph Admin uploads is written again before it is kept, with nothing hidden in it: no place it was taken, no phone details. A HEIC from an iPhone is refused with how to send a JPEG instead, and so is a file that isn't a JPEG, PNG or WebP, or is larger than 10 MB. Admin's upload box takes a phone's photograph, up to 10 MB.
- With R2's settings in the backend's `.env`, Admin's photographs are kept in a Cloudflare R2 bucket and served from its address, and the storefront shows them beside the ones kept before. Once the store has its domain, Cloudflare resizes every photograph there.
- The backend saves a piece's facts and its variants' SKUs at `POST /admin/products/:id/details`, the route Admin's facts form calls. A SKU that another piece holds is refused with "That SKU is already in use. Take the suggested SKU or type another.", and nothing of that save is kept.
- Admin's product page has a Listing details section. It lists the piece's stock nature, dispatch days, cash on delivery and returns, with "-" for a fact not saved yet, and its Edit drawer saves them with each variant's SKU. A piece made to order shows cash on delivery and returns off, and neither can change. Days at least above days at most are refused under the field before anything is sent, a save pressed with no connection sends nothing, and closing the drawer with changes in it asks first.
- The publish gate: the shop shows a piece only when the facts its page needs are filled in, its words claim nothing its facts don't support, and its SKUs, price, parcel, HS code, category and stock are in order. Admin's Listing details section says why a piece is hidden ("Published but hidden from the store", with each blocker), and suggests the next free SKU for each variant, as in PATT-FAN-007.
- Admin's facts form takes the craft, what's included, an assorted design's note, the making method and loom, the materials, the sizes, the care and a note for each photograph.
- A piece's page lists its facts, What's included and Care, states a made-to-order piece's lead time and terms, captions each photograph, and offers its options as pills that keep the chosen one at `?variant=`, with the phone's bar naming it. View larger has a Maximize icon before its words.
- The bag line and its drawer name the chosen option. A made-to-order piece goes in once, and the bag says when cash on delivery isn't offered for it, and why.
- A card carries one badge under its photograph: Sold out, One of a kind, Assorted design, Made to order, or, for 21 days after its batch arrived, "Arrived 11 Dec". A small batch with five or fewer left says "3 left" beside its price.
- The home opens on the newest arrival batch: three of its photographs, the day it was unpacked and See the new batch, which lists the batch in the shop on a chip that removes it. Just in shows the newest pieces the plate doesn't.
- Every price includes GST, and the checkout names it by each piece's GST rate class: CGST and SGST for a parcel to West Bengal, where the stock is, and IGST elsewhere; delivery at the highest rate among the pieces in the bag. What a shopper pays doesn't change. A piece's page says "incl. GST" beside its price, and an order's sums end "Prices include taxes."
- Admin's facts form takes a piece's GST rate class, and a piece without one stays hidden from the store. The seed gives each of its pieces the old store's class.
- Admin refuses a promotion whose discount on the pieces doesn't include taxes, with how to make one that does, and keeps nothing of it. Free delivery is taken as Admin sends it.
- A piece's page checks delivery to a PIN code: when the parcel should arrive, a PIN no courier serves, and when cash on delivery isn't offered there. The answer asks Shiprocket, and keeps the PIN when it can't.
- At the checkout the PIN code fills in the city and the state, and the Delivery panel shows the days the parcel should arrive between. Cash on delivery is offered once the PIN is answered for the bag, and names its reason when it isn't.
- Each craft has a page: its name in English and in Bengali script, its story with the sources it draws on, and its pieces for sale with the shop's filters and order. Crafts of India at `/crafts` lists them all, and the navigation, the menu, the home, the missing page and the empty bag lead there.
- A card and a bag line name the piece's craft and district, and a piece's page says where it comes from, as in "Kantha, a craft of Birbhum, West Bengal.", with a way on to the craft.
- The home, the shop and each kind of piece open with Shop by type: the item types that sell most, as many as the screen fits, and All types, which opens every type from A to Z. The shop's filters gain Craft.
- Admin's facts form takes the state, the district and the village or cluster a piece comes from. An item type's plural in its metadata makes a listing of it count "9 diaries".
- Listing values, in Admin's settings: the operator adds a stock nature, a making method, a material or a spec that the store's lists don't have, such as palm leaf, and says what it behaves as. The facts form offers it, the publish gate and the claim words treat it as one of the store's own, and the piece's page shows its words. A value can get new words, be retired and brought back, or be deleted while no piece has it.
- Search: a field in the header from 1,024 px, and an icon below it that opens the search page, full-screen on a phone with Cancel back to the page before. It finds pieces by name, craft in any spelling (Dhokra, কাঁথা), item type, kind, material, place and SKU, with the shop's filters and order. A search with no match says what it looks at, offers the craft probably meant ("Did you mean Kantha?"), WhatsApp and the crafts to browse. The missing page has a search field too.
- The last page of the shop and of each kind of piece ends with what else there is: the pieces outside the filters, the rest of the stall or the crafts. A listing whose filters leave nothing shows its four newest pieces.
- Admin's facts form shows each craft's other spellings under its name.
- Help and contact, with the three ways to reach the stall, seven questions that open one at a time, who sells the pieces and the grievance officer. The policies: delivery and returns, cash on delivery, the terms of sale and grievance redressal. About the stall, with who runs it.
- The footer leads to them, the header has a Help icon from 768 px, and the phone's menu ends with the help links. A bar over the header says up to what sum cash on delivery goes and from what sum delivery is free.
- A piece's page says how long it can be returned, with "Delivery and returns" and "Seller details" under its facts. The home ends with "How the stall works".
- The checkout has a header of its own, with the way back to the bag, and says what ordering agrees to.
- Ordering, on Admin's Store page: the operator pauses it, with the day it reopens, and opens it again. Every page then says so, and nobody can pay.
- The backend sends email through Amazon SES, each in the store's frame: the mark and the name at its head, and at its foot how to ask, by replying or on WhatsApp. `npx medusa exec ./src/scripts/email-check.ts` sends a check to the address SES sends from. The order and account emails come in their own changes.
- Register emails a six-digit code before the account is made: "Check your email" names the address, takes the code in one field and offers a new one after a minute, and Change the email goes back to the form. The account is made, and the shopper signed in, only once the code comes back.
- Forgot your password: Sign in links to a page that emails a link to choose a new password, with the same answer whatever the email. The link works once, within 15 minutes, and Save password signs the shopper in.
- Sign in, Register and the new password's page have a Show password button inside the password field.
- Continue with Google on Sign in and Register: a first sign-in makes the account from the Google account's name and email, and a later one signs in, back to the page the sign-in started from with the bag. A Google sign-in with the Gmail address of an account that has a password joins that account, and the account gets "You can now sign in with Google". On any other address, Sign in asks for the password. Register says when an email signs in with Google. Inside Instagram's or Facebook's browser, where Google refuses to sign in, a line says to use the email or open the page in the browser.
- A quick security check on Register, Forgot your password and a cash-on-delivery order. Cloudflare runs it once the shopper starts filling in the form, or chooses cash on delivery, and usually asks nothing: a row under the form says "Running a quick security check", then "Security check complete". A form whose check didn't pass comes back with "We couldn't check that you're a person. Please try again."

### Changed

- A piece without a state or a district is hidden from the store, and Admin says which is missing. The seed fills both in, with a ready piece's 1 to 2 dispatch days, for the pieces it knows.
- Item types and crafts stand most sold first everywhere: pieces ordered in the last 90 days, less the cancelled and returned ones. With no sales, the one with most pieces for sale leads.
- A cash order, and every payment, is refused for a PIN code no courier serves. When Shiprocket can't be reached, paying online goes on without dates and cash on delivery waits.
- The backend runs Medusa 2.23.1, so Admin draws with React 19 and no longer carries React Router's three advisories.
- `setup-store` makes the store from the business record: it names the sales channel and the publishable key "ArtisanKatha Storefront", writes only what is missing, and ends by printing `MEDUSA_PUBLISHABLE_KEY=…`. With `-- --check` it writes nothing, names what a run would make, and exits 1 while anything is missing. In production it refuses to invent a warehouse and says what to enter in Admin.
- `setup-store` makes rupee prices tax-inclusive, for the currency and the region India, and puts India's tax region on the store's GST provider.
- The shop, each kind of piece, Just in, the not-found page's and the empty bag's newest pieces, and the sitemap leave out a piece that has sold out. Its own page still opens and says it has sold.
- A piece whose handle is longer than 100 characters, or holds anything but lower-case letters, digits and hyphens, no longer shows in the shop, since its page couldn't open.
- Cash on delivery is refused for a bag that holds a piece whose saved facts take no cash, at the checkout and through Medusa's own routes.
- Newest first means the day a piece's arrival batch arrived, then the day it was entered: a batch's pieces stay together, and a piece in no batch comes after every batch.
- Crafts of India lists each craft as a row, its photograph beside its words and much smaller: 96 px on a phone and 160 px on a wide screen, in two columns from 1,024 px. All five crafts fit on one screen of a laptop.
- Register for an email that already has an account links to set a new password.
- A registration whose code nobody entered no longer holds its email: registering that email again starts afresh, whatever the password.

### Fixed

- With text at twice its size, no page is wider than a phone's screen.
- Sign in and Create an account no longer show their forms to a shopper who is already signed in. Each goes on to the page asked for, or to the account, and Back after signing in stays on the account.

### Security

- A new password saved through the emailed link signs out the account's Google sign-ins too, as it signs out its password ones.
- A cart's line can no longer be deleted through another cart's address (Medusa 2.23.1).
- A made-up shop address no longer makes the backend read every piece from Postgres: the backend works each listing out from one copy of the pieces that it keeps in Redis.
- Saving a new password through its link signs the account out on every other browser and phone.
- Sign in takes as long for an email with no account as for a wrong password, so its time doesn't say which emails have accounts.
- Register's code and the password link are kept in no notification row, so neither Admin nor a backup holds them.

## [0.2.0] - 2026-12-12

### Added

- Each piece's page tells search engines its name, the first sentence of its description and its own address, gives its first photograph as the picture a shared link shows, and states its price and stock. Every other page shares the store's brand card, and the store answers `/robots.txt` and `/sitemap.xml`, which lists the home, the shop, every kind of piece and every piece.
- Each bag line shows the piece's photograph, its price each and its stock, with a stepper that stops at what the stall has or at 10. A piece that sold while it waited says "Sold while it waited in your bag.", and a line holding more than is left says "Only 1 left now." While a line can't be bought as it stands, a notice over the lines offers Update my bag, and both Checkout buttons stay off until it runs.
- A piece's page shows its stock under the price: "3 left in this batch" at five or fewer, "In stock" above five, or "Sold out" with no way to buy it. When the stall can add two or more of a piece, its page takes a quantity before Add to bag, up to what the stall can still add and 10 a line, and Add to bag turns into View bag once the bag holds all the stall has. Below 768 px a buy bar such as "Add to bag, ₹4,800" stays pinned to the foot of the screen.
- A piece's page shows every photograph in Admin's order in a row that swipes and snaps, each cropped to a square, with dots on a phone and thumbnails from 640 px. "View larger" or a press on a photograph opens a lightbox that shows it whole and zooms up to four times by a pinch, a double tap or the Zoom in and Zoom out buttons.
- A listing of 12 pieces or more can be filtered by item type and by price band, each value with its count, and each applied filter shows as a chip above the cards that removes it. From 1,440 px the filters stand beside the cards and a tick applies at once, and below that a Filters pill opens a sheet whose button counts what the ticks will show, such as "Show 9 pieces". When the filters match nothing, the listing says "No pieces match these filters" and offers "Clear all filters".
- The header shows a bag icon that counts its pieces and an account icon with your initial once you're signed in. From 768 px the navigation sits under it: New in, Textiles, Home and living, Art, Jewellery and Gifts under ₹1,000, with the page shown underlined. Below 1,024 px a menu button opens a menu from the left that starts with your account: Sign in, or your initial and first name over "Your orders, addresses and details".
- A shopper can sort the shop and each kind of piece by price, low to high or high to low, and the order stays in the address. With scripts on, Sort opens a sheet from the foot below 1,440 px and a menu from 1,440 px, and the cards reorder without a page load.
- The shop shows 24 pieces a page with page links under the grid, and an empty shop says so in a panel with a jute edge. Textiles, Home and living, Art and Jewellery each have a page of their own, with the operator's description from Admin when there is one and a trail back to the shop.

### Changed

- An order's page follows the old store's confirmation: "Order placed" with a thank-you, a panel on a cash-on-delivery order saying the store will call first to confirm it, a timeline that follows the order's fulfilment in Admin, the pieces with their photographs, and each refund under the total charged.
- Checkout offers a signed-in shopper's saved addresses as cards with the default chosen, and saves a new address while "Save to my addresses" is ticked, as the default when it is the first. A refused checkout lists what to fix above the form, puts each sentence under its field and keeps what you typed. On a phone, Contact and Delivery address fold into cards with Change once they're filled in, and every field is read-only while Pay waits.
- A page that needs you signed in sends you to Sign in, which brings you back to it, and from Checkout Sign in heads "Sign in to check out" with "Your bag is still here." Signing in moves the open bag to your account. A session lasts 30 days and nothing renews it, and once it ends the next page that needs it keeps the bag and shows Sign in with "You've been signed out." over "Sign in again to carry on."
- Register answers each refusal under its field and fills in the names and email again, never the password. It refuses a password under 8 characters or over 128, one of 2,087 common passwords, or one holding the part of the email before the @, and answers an email that already has an account, the Admin's included, with "There's already an account with this email. Sign in, or set a new password."
- A press on a bag line shows at its line while it runs, with "Removing" and a spinner on Remove, and any failure stays under that line. After a removal a toast at the foot says, for example, "Removed Blue Accent Lidded Basket." with Undo, which puts the line back.
- The bag sums the order in an "Order summary" with the subtotal, the delivery fee and the total, and says how much more gets free delivery, such as "Add ₹250 more for free delivery.", while the bag is under ₹1,500. Below 768 px the total and Checkout sit in a bar pinned to the foot, and from 1,024 px the summary stays beside the lines as they scroll. An empty bag says "Thaila khaali hai", offers "See the newest pieces" and shows the four newest pieces.
- Add to bag reads "Adding" with a spinner while the stall answers, and says under the button why a piece didn't go in, such as "We don't have that many of this piece. Try a smaller number." Each add opens the bag drawer, which slides in from the right from 768 px and rises from the foot on a phone, showing the line, the subtotal, what is left for free delivery and whether cash on delivery is offered. The line "1 in your bag" under the button is gone.
- An address the store doesn't have shows "This page has wandered off" with a New in link, the four kinds of piece on a phone, and the four newest pieces.
- From 1,024 px a piece's page puts the trail and the gallery beside the buy column, which stays in view on a tall enough screen, with "About this piece" under the gallery. On a phone the price and Add to bag reach the first screen. The page ends with "Similar pieces", up to four other pieces that share one of its kinds, newest first, shown when there are at least three.
- The home, the shop and a piece's page read the catalogue from the storefront's cache, and the backend clears it after each change in Admin to a piece, its stock, a category, a collection, a sales channel, the store or its region, so an edit shows at the next request. The backend needs `STOREFRONT_INTERNAL_URL` and the storefront's `REVALIDATE_SECRET`, 32 characters or more.
- The home opens with the headline "Stitched, cast, woven and painted", a line naming the four crafts and "Shop all pieces", then "Just in at the stall" with the six newest pieces.
- Every edge is 1.5 px wide, as DESIGN.md draws it. Sign out takes the sutli edge the design gives it, and a disabled Pay no longer fades.
- The storefront and the backend each stop at start when a setting is missing or wrong, and name each one. A server that doesn't set `APP_ENV` is refused, and a backend in production mode refuses any value marked not-for-production, whatever `APP_ENV` says.

### Fixed

- A Razorpay payment becomes an order even when the shopper's tab closes before coming back to the store: Razorpay's signed `order.paid` webhook makes it, and a press that returns afterwards opens that order. The backend needs `RAZORPAY_WEBHOOK_SECRET` beside the two Razorpay keys, and takes cash only without all three.
- A second press of Place order, or one whose answer was lost, opens the cash order already made, where it used to show the error page. A cash order whose total moved after the page loaded, such as by a changed delivery fee, is refused, so a shopper never owes a sum they didn't see.
- A page that can't reach Medusa within 10 seconds shows the store's own error page with Try again and a way home. A stalled backend used to hold a page for up to five minutes, and one that was down showed a bare error page. On the bag, a plus the stall refuses keeps the line at its quantity, where it used to land on the error page.
- The shop's cards line up, so a two-line name no longer pushes its price below its neighbour's, and each card shows the photograph the operator put first in Admin.

### Security

- Every page carries a Content Security Policy that lets in only the store and Razorpay, with HSTS, `nosniff`, a strict-origin-when-cross-origin referrer policy, and a Permissions-Policy that turns off the camera, the microphone, location and Topics. Razorpay's payment window still opens.
- A cart or an order that belongs to an account answers that account alone, and anyone else gets 404. Before, a cart's id and the store's publishable key were enough to read the shopper's email and address, change the cart and place its order, and an order's id gave the whole order. Only the cart's own signed-in shopper can place its cash order, at most ten presses a cart in ten minutes.
- The backend takes an address only as the checkout writes it and answers the first wrong field in the checkout's own words, so an address can no longer overwrite another shopper's by its id. A NUL character in any store or sign-in request gets 400, where it made the backend answer 500. Every piece made or changed in Admin gets the store's default shipping profile, so none can be ordered without delivery.
- The backend holds every new account to Register's rules whatever path the request takes, refuses any kind of account other than a shopper's or an Admin user's, and hashes new passwords with scrypt at logN 15, r 8, p 3. Signing in to the shop with the Admin's email and password gets "This email signs in to Admin. Use another email to shop." and no session, and a shopper's password is checked on the shop's Sign in alone.
- Register takes ten tries an hour from one address and ten for one email, then says "That's a lot of tries. Wait up to an hour, then try again." Sign in allows five failed tries in 15 minutes from one address or for one email, then says "That's a lot of tries. Wait up to 15 minutes, then try again." Until the proxy in front of the store passes on each shopper's address, every shopper counts as one address.

## [0.1.0] - 2026-11-26

### Added

- A shopper can place a cash-on-delivery order with "Place order" when the total is ₹5,000 or less, and the operator presses "Capture payment" in Admin once the cash comes. Above ₹5,000 the checkout offers Pay online alone and says why, and the backend refuses a larger cash order too.
- A shopper can pay online with Razorpay in Test Mode. The card number goes into Razorpay's own frame and never reaches the store.
- A shopper lands on their order after placing it and can open it again later. Its page says "Pay on delivery", "Paid in cash" once the operator captures the payment, "Paid online", or that the order is cancelled.
- A signed-in shopper gives a delivery address anywhere in India at the checkout, with a +91 mobile number, a state from the store's list and a six-digit PIN code. Delivery costs ₹99 and is free from ₹1,500, the checkout shows the total before an address is typed, and the operator can change both prices in Admin.
- A shopper can register with an email and a password of 8 to 128 characters, sign in and sign out, and the account page says who is signed in. Signing out also forgets the bag in that browser and goes to the home page.
- A shopper can add a piece to the bag from its page, with or without JavaScript. The bag's page lists each line with its quantity and total over the subtotal, and minus, plus and Remove change a line. An empty bag says so with a link to the shop.
- Each piece has its own page with its photograph, name, price and description, and every card in the shop opens it. An address the store doesn't have gets the store's own not-found page.
- The shop lists the newest 60 pieces as cards with a photograph, a name and a price, two across on a phone, three from 640 px and four from 1,024 px. The home page links to it with "See everything new".
- Every page has a header and a footer. The header's lockup links home beside links to the bag and the account, and the footer names Nanritam, whose project the store is, with SPECTRA's GSTIN and the currency.
- The home page lists the newest pieces with their prices in rupees, on the store's Haat look: the cotton ground and the Bricolage Grotesque font.
- The backend runs Medusa set up for India: `setup-store` names the store, gives it the rupee and one region, India, and a second run changes nothing. The backend stops at start when a setting is missing.
