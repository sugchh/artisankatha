---
status: accepted
---

# The checkout says what stands in the way of paying, and where to look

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
