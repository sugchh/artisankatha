---
status: accepted
---

# The checkout says what stands in the way of paying, and where to look

## A payment that is open for another bag

An account pays for one bag at a time (ADR 0137). A shopper can have two: one on their phone and one on their laptop, or a payment window left open in another browser. On 25 December 2026 the owner chose what the second bag's press says: "You have another payment open. Finish it, or try again after 8:05 pm."

- **The time is the end of that payment's hold**, in India, rounded up to the minute, so the hold is over at the minute that the shopper reads. It says "tomorrow" beside a time after midnight, as the limits do (ADR 0195).
- **Pay and Place order read the same**, since one hold at a time stands for both ways to pay. Once the payment is made or its hold is over, the next press goes on.
- **The press says it, and the page before it doesn't.** The checkout closes neither way to pay: the bag that is being paid for answers its own payment, and the other payment may be over by the time of a press.
- **It is the account's own payment alone.** Another account of the same mailbox reads nothing of it (ADR 0210).
- **The limit on presses keeps its words**: "That's a lot of tries. Wait up to 10 minutes, then try again." So does a press beside a cash order that is being placed that very moment, which nobody can finish.
- **Where the time isn't known**, since the store doesn't answer or the hold ended just then, the words are "You have another payment open. Finish it, or try again in 10 minutes." No hold is longer than that.

How it is built: the refusal is `rate_limited` as before, with why (`details.reason: "payment_open"`) and words of its own, by which the storefront knows it. A refusal can't carry the time, since Medusa's SDK keeps only its status and its words. So the press asks `GET /store/customers/me/online-payment`, which also says when paying online opens again, and reads `open_payment.ends_at`. `openPayment` in `modules/checkout/holds.ts` picks the payment for both.

`pay-limits.spec.ts` has the refusal, the read and the press once the hold is over, on the booted backend. `limits.spec.ts` has the words and their time in a browser, for Pay and for Place order, and the words of the limit on presses. Each failed first, or on a copy that took one refusal for the other.

On the real Razorpay in test mode, 25 December 2026, Razorpay's own window was open for one bag on a laptop, whose hold ran until 3:55:24 am in India. Pay and Place order for another bag on a phone both said "try again after 3:56 am", and nothing was started for it. Then the laptop paid and got its order, and the phone's next Pay opened the window.

Considered:

- The time in the refusal's own words. Rejected: the storefront knows a refusal by its words (ADR 0075), and a time in them would make each one different.
- The time of the press after, when three holds of the hour went unpaid as well. Rejected: a shopper who finishes the open payment meets no pause, and one who doesn't reads of it at that press (ADR 0195).
- A read that is told which bag asks, to leave that bag's own payment out. Rejected: an account has one payment open at a time, and with two, as when a late payment took its pieces again, the one that ends last is named.

## Sign in says that a payment is being checked

A shopper can be signed out while Razorpay's window is open, by Sign out in another tab or since Medusa takes the session no more. The payment comes in all the same. The browser then opens the payment-confirming page, which needs the shopper, and goes on to Sign in (ADR 0094). On 25 December 2026 the owner decided what Sign in says there: "We're checking your payment. Sign in to see your order, and don't pay again."

- **Pay keeps its attempt's id in this browser once it is accepted**, in a cookie of its own, `ak_paying` (`__Host-ak_paying` on https), for an hour. It has the flags of the store's other cookies: no script reads it, and it stays on this site. The id is all that it holds, and nothing of the shopper. The server function that starts the payment sets it, since the page that hands the shopper over later can't set one.
- **Sign in shows the words when signing in opens that attempt's payment-confirming page**, and nowhere else. So the address alone says nothing: opened in another browser, or in this one for another payment, Sign in is as ever.
- **They stand where "You've been signed out." does, and in its place.** A refused sign-in shows its own words alone, as before.
- **Sign out leaves the cookie**, unlike the session, the bag and what the forms kept, or a shopper who signed out while paying would never read this. **A sign-in ends it**, whichever way it came: the email and password, Google, a new account or a new password. `writeSessionToken`, which keeps the new session, drops the cookie too, so no new way to sign in can forget it.
- After the sign-in the payment-confirming page follows the payment, and opens its order once there is one (ADR 0138).

`confirming.spec.ts` has the whole way in a browser: Pay, Sign out in another tab, the payment, Sign in here and in another browser, a wrong password, and the right one, which opens the order.

On the real Razorpay in test mode, 25 December 2026, a shopper pressed Pay, signed out in another tab and paid in Razorpay's own window. Sign in read the words, in that browser alone. A wrong password showed its own words, and the right one opened the payment-confirming page. Nobody told the store of the payment there, so its own job made the order within two minutes, with one payment captured and nothing given back.

Considered:

- The words in the address, as `session=ended` is. Rejected: a link could then tell anybody that a payment of theirs is being checked.
- The cookie set by `/login/ended`, which can set one. Rejected: it knows the address alone, and not whether this browser pressed Pay.
- The words whenever the cookie is there. Rejected: a shopper who signs in for the bag or the account within the hour isn't led to the payment.
- The words above a refusal too. Rejected: Sign in shows one notice at a time, and the refusal is what the shopper can act on.

## What the checkout says while a way to pay is closed

Both ways to pay can be closed to a shopper at once: three payments of the last hour went unpaid, and three cash orders are on their way or the courier takes no cash at the PIN code. On 25 December 2026 the owner decided that the checkout says so before a press, and that neither way sends the shopper to the other.

- **The pause after three unpaid holds in an hour is said before the press**, as a limit of a day is (ADR 0195). The card of paying online is turned off, and says why and from when it opens again. Cash on delivery is chosen, where the bag can have it.
- **Not while a payment of the account is open.** The page can't tell which bag that payment is for, and that bag's own press answers it. So the page closes nothing then, and a press for another bag names the open payment, as above.
- **Cash's reason sends the shopper to pay online only while nothing stands in the way.** While paying online is closed, or a payment is open, the reason stands alone: "Up to 3 cash on delivery orders can be on their way to one account or mobile number." The security check that can't load, in cash's card, keeps to the same rule. A payment window that doesn't open names cash on delivery only where the bag can have it.
- **While neither way is open, the page says why for each, where the two cards would stand**: "We can hold pieces for you 3 times an hour while you pay. You can pay online again from 8:05 pm. Cash on delivery isn't available at this PIN code."
- **After a refused press the page says what it says as it opens.** A limit can fill while the page stands open, as on the shopper's other phone. The page is drawn again after the press, as before, and while paying online is closed the PIN code is asked about again, since cash can have closed too. With no way left, the focus goes to the reasons, as the answer to that press.

How it is built: `closed` in `GET /store/customers/me/online-payment` stays null during the pause, and the storefront's `readOnlineClosed` takes the pause from `press` while `open_payment` is null. A backend that leaves `open_payment` out closes nothing. `cashRefusedAlone`, beside the refusals' words in `packages/shared`, has each of cash's reasons without its way on. A PIN code's answer carries both sentences, since paying online can close after the answer came.

`limits.spec.ts` has each of these in a browser, and the pages after a refused press beside the same pages loaded again. Each failed first, or on a copy without its rule.

On a store with the real Razorpay in test mode, 25 December 2026, an account left three payments unpaid. Its checkout, at 390 and at 1,280 px, had Pay online turned off with the time, and cash on delivery chosen. Three cash orders later both reasons stood there, with nothing to press.

Considered:

- A page that opens paying online by itself at the minute it names. Rejected: the way to pay and the button would change while the shopper is about to press. A page that stood open past that minute has it open once it is loaded again, as for a limit of a day.
- Paying online's reason alone, with when it opens again, as the page had it. Rejected: the shopper couldn't tell that another PIN code, or an order that arrives, opens cash on delivery again.
- The bag's id in the read, to say the pause while another bag's payment is open. Rejected above, for the open payment itself.

## Every answer about a payment is in view

What a press of Pay or Place order comes to stands 16 px under the button. On a phone the button can be at the foot of the screen, and the answer was then below it. On 25 December 2026 the owner decided that every answer that shows there comes into view, and that the error page's "Were you paying?" shows on a laptop as it does on a phone.

- **Each answer comes into view whole as it appears**, at every width: a refusal, and what the page says of the payment window, from "Opening the payment window." and "Pay in the window over this page." to its closing. ADR 0194 had this for a shopper who comes back from the window, and this rule takes its place. The same refusal at a second press is a new answer.
- **It does so again once the press is accepted**, as the hold bar then takes its place at the top of the page and moves what is under it.
- **The page moves no further than it has to, and in one step.** Nothing slides, so a shopper who asks for less motion gets none.
- **The focus stays where it was.** A shopper who comes back from the window has it on Pay (ADR 0194), a press that got no answer has it on its words, and a press that left no way to pay has it on the reasons, which come into view with it.
- **After that the page and the focus are the shopper's.** Once they change a field or the focus moves in the form, a PIN code that closes the last way to pay, or opens it again with the old refusal under the button, moves neither.
- **A section that the press found folded stays folded while the window opens** (ADR 0097). A phone opened it for that moment, which moved everything under it.
- **The error page asks "Were you paying?" at every width.** The store can stop answering in the middle of a payment on a laptop too, and the notice sends the shopper to their email before they pay twice.

How it is built: one effect in `checkout-form.tsx` scrolls the region under the button into view, `block: "nearest"`, when a refusal or a step of the payment window takes its place there. The focus of the refusals above goes apart from it, and the form's own `focus` and `change` events say that the shopper has gone on. The form keeps which refusal gave its place to the reasons, so one that stands under the button again is no new answer.

`in-view.spec.ts` puts the button at the foot of a screen of 360 by 740 px, with the browser's own scroll anchoring off, and reads each answer whole. `checkout-form-focus.test.tsx` has where the focus is once neither way is open, and that a refusal which comes back takes neither it nor the page, and `error-state.test.tsx` the notice. Each case failed first, or on a copy without its rule.

On a store with the real Razorpay in test mode, 26 December 2026, at 360 by 740 and at 1,280 by 800 px, a payment open for another bag, the hour's pause, an address deleted in another tab and Razorpay's own window as it opened each left their words whole on the screen, with room under them. So did the window's closing on the phone. With the backend stopped, the search page asked "Were you paying?" at 360, 768 and 1,280 px.

Considered:

- The focus on every answer. Rejected: a screen reader hears the region already, and the shopper's next press is most often the same button.
- A page that slides to the answer. Rejected: no page of the store slides, and a slide would need a second way for less motion.
- A look at the page's size, to scroll again whenever something above the answer grows. Rejected: the page is drawn again in the same moment as the answer, and a shopper who has scrolled away would be pulled back.
