---
status: accepted
---

# The checkout answers in one Server Function, and puts each refusal under its field

Until lesson 90, the checkout's fields were the page's own HTML, posted to one of two Server Functions: `placeOrder` for cash, and `startPayment`, which the island called for Razorpay. A refused address came back as `?error=address`: one sentence above the form, and every field empty. The old store answers every press of its checkout in one Server Function through `useActionState`, puts each refusal under its field with a list of what to fix, and keeps what was typed (its `checkout-form.tsx` and `address-fields.tsx`). Issue 51 asks for that here.

- The owner chose `useActionState` on 9 December 2026, over Register's one-hour cookie (ADR 0088): the checkout already has an island for Razorpay's window, and a cookie would keep a home address. `startPayment` takes both ways to pay, through `useGuardedActionState`. Cash places the order and opens its page. Paying online answers Razorpay's handoff, and the island opens the window once Razorpay's script is there; the press starts that script while the server works. Without JavaScript, React posts the form and the page draws the answer.
- Every answer that isn't another page is the form's state: `{ ok: false, code, message, errors?, fields }`, with every field as it was typed. A refused address has a sentence for each field it refuses. Medusa offering no way to deliver, no order, or no payment, and a form posted before the page's script ran that asks to pay online, each say their sentence under the button, as a lost answer already did. The page's `?error=` keys and their sentence above the form go.
- The rule for an address moves to the shared package as the old store's `AddressInput`, a zod schema, with `ADDRESS_FIELD_ERRORS` and `ADDRESS_LENGTH_ERRORS`, so the backend can read a request with it (lesson 91). `NAME_MAX`, `LINE_MAX` and `CITY_MAX` are written once there, and the storefront's `NAME_MAX` is now the shared one. The schema's email uses Register's `isEmail`, and the checkout leaves the email out: the account's email is text on the page, and a refusal of a field the form doesn't show would leave a press with nothing to say. The two address lines' length sentences both said "this line"; each now names its field, so the list's two links differ.
- The fields move into the island. `TextField` (`components/ui/form-fields.tsx`, with `idList`, which Register imports now) draws a label, the input, its help and its error, which the input's `aria-describedby` names; a refused field is `aria-invalid`. `AddressFields` draws the address, and `ErrorSummary` (`components/feedback`) the list: a group named by its heading, "Fix 2 things to continue", which takes the focus, with a link to each field in the form's order, worded as the field's own sentence. A link moves the focus to its field. The form is `noValidate`, so the store's sentences show and not the browser's. A field's sentence goes with its first change, and the list with the first change of any field, as in the old store. DESIGN.md's check on blur comes with checks in the browser.
- The field names are one list in `lib/addresses.ts`, in the form's order, which the list of what to fix follows. The island takes no zod: the shared schema stays on the server.
- The mobile number has the old store's "+91" cell inside its field. Its hint stays "10 digits. For the courier, if they need to reach you.": the old store promised delivery updates by WhatsApp and SMS that it never sent (its Issue 308), and the owner kept this line on 9 December 2026. The PIN's hint stays "6 digits." until slice 40 fills the city and the state from it.
- A landmark may be left out. It says "Optional" in Small dust after its label, with the space in the word's own text, so the field's name reads "Landmark Optional". Medusa's address has no field for it, so the store keeps it in the address's `metadata.landmark`, and `null` when it is empty. Medusa writes a new address at each save, so a landmark taken out goes. The order's page shows it under the street, through the shared `addressLines`. The page's line "Every field is needed." goes. DESIGN.md's Inputs gains two sentences, which the owner said yes to on 9 December 2026: a field's help comes first and its error under it, and a field that may be left empty says "Optional" after its label, with no mark on the others.
- The shared package's old `address.test.ts` comes whole. The old `checkout-form.test.tsx` and `address-fields.test.tsx` come whole but for lines that pin the old store's code: no `@vitest-environment happy-dom` line, which comes back with the first case that runs in a DOM; the Razorpay module's new name and its two functions; the empty address from `lib/addresses`; the hold's call in a block's body, which runs even while its cases wait, left out for slice 58; and a `@ts-expect-error` over each line that names what a later slice brings, and over the 7 lines that give the form an email. Three cases run: the list of what to fix, the press that got no answer, and the account's name and email as text with the phone filled in. 29 wait for slices 40, 47, 57, 58, 59 and 60, and `address-fields.test.tsx`'s two blocks for slice 40. The old `checkout.spec.ts` reads the hold, Razorpay's fake and the email, and comes in round 4. A browser case of the store's own stands in, in a project of its own, `checkout`, beside the journeys, since it orders nothing.

## Considered options

- One Server Function through `useActionState`. Chosen, by the owner.
- Register's cookie: the refusal's key in the address, and the typed address in an httpOnly cookie for an hour. Rejected, as above.
- `useActionState` for the address alone, with cash and online still apart. Rejected: two ways to answer one press, and Razorpay's path would still need the address's refusals.

## Consequences

- The checkout's island draws the form: its script grew from 2.4 to 6.0 KB, and the page's from 142.0 to 145.7 KB, of its speed row's 220 KB. The row waits for slice 57's last lesson.
- Paying online without JavaScript still saves the address, then says the window didn't open.
- The second address line stays needed, since couriers in India need the locality, where Chrome's guide asks for the first line alone (Issue 51).
- A landmark, like every line, may hold a line break or a control character posted without the page (Issue).

## A form whose page was left

Next.js keeps a page that a shopper leaves by a link, hidden, and shows it again at Back (ADR 0048). A refused press's fields used to go with its refusal then: a shopper whose Pay was refused, and who looked at the terms and came back, found the fields as the page had first opened. On 25 December 2026 the owner decided that what they typed is still there, on the checkout, an address's form and Sign in alike.

- **Every field holds what was typed**, with or without a press before, and so does the box that makes an address the default. A field that the shopper emptied stays empty, though its PIN code's answer had filled it.
- **The refusal is gone:** the list of what to fix, the sentence under a field, the words under the button, and what Sign in said of the last try, under a field or over the form, also once the store has drawn the page again meanwhile. The next press says it afresh.
- **No page holds a password**, not Sign in's, which holds the email (ADR 0092), nor Register's or Reset's. The field is emptied as its page is left (ADR 0132).
- **On a phone, a section that was open stays open** until the next accepted press (ADR 0097), also one that the refusal opened. Pay sends the fields, which can hold another address than the card would say.
- **After an accepted Pay it is the same**, also once the store has drawn the page again (ADR 0196). When another tab has sent the bag elsewhere by then, a phone opens both sections.
- **A form is one shopper's.** Once the store draws the page for another account, its form begins anew. Sign in's, Register's and Forgot's begin anew for another email than they were drawn with, and for none, as once somebody has signed in there and out again. The code's page begins anew for another email. Your details, which the server draws, keeps to this rule as well.
- Nothing is stored for any of this. The browser holds the last few pages of a visit in the open tab, and a reload forgets them.

How it is built: a form takes its fields from its action's last answer, and its refusal from `useAnswerOfThisVisit`, which forgets an answer once its page was left. Add to bag and the bag's lines go on taking all of theirs from that hook, so no drawer, toast or refusal of theirs comes back. `ThisVisit` does the same for a notice that the server draws. The account's id is the React `key` of the checkout's form, an address's and Your details', and the email that the page was drawn with is that of Sign in's, Register's, the code's and Forgot's. `PasswordField` empties itself. A key is needed since React writes a new default into no field that was typed into, nor into one that it drew in the browser.

`forms-kept.test.tsx` hides and shows each form as Next.js does. `form.spec.ts`, `addresses.spec.ts`, `register.spec.ts`, `sign-in.spec.ts` and `details.spec.ts` have the pages in a browser, and the shopper who signs in after another. Each case failed first, or on a copy without its rule.

On a store with the real Razorpay in test mode, 26 December 2026, at 360 by 740 and at 1,280 by 800 px, a Pay without a house was refused. The terms and the bag were looked at, and at each Back the nine fields read as they were typed, with no word of the refusal. Then Razorpay's own window was opened and closed, and the bag looked at once more. The next Pay was paid, and AK-1001 went to the address that was typed. In one tab a second shopper signed in after the first had signed out. Their details were their own, Add an address was empty, and so was Sign in after them.

Considered:

- The typed fields in the browser's session storage, which a reload keeps too. Rejected: it would hold a home address beyond the page, and would need a rule of its own for whose it is.
- The hook without its forgetting. Rejected: the bag's drawer and its toast would come back over a bag that has changed since.
- The kept pages dropped at Sign out alone. Rejected: a session also ends by itself, and another tab can sign somebody else in.
