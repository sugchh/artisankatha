---
status: accepted
---

# A cart is tied to its customer when the address is saved

A cart starts as nobody's. Its id in the shopper's cookie is all that names it. When a signed-in shopper saves a delivery address, the storefront first asks Medusa to tie the cart to that customer, with Medusa's own cart transfer, and then writes the address. The checkout page shows a cart's address only when the cart's customer is the one who is signed in. The cart keeps its id. The owner chose this on 24 November 2026.

## Considered options

- A fresh cart at the first save: copy the lines to a new cart, and put the address there. A cart id that someone planted in the browser would then never get an address. It costs one more request, it leaves the old cart behind, and it differs from the old store and from Medusa's guide.
- No owner until the order. The address would sit on a cart that names no customer, and the next person to sign in at a shared browser would see it in the form.
- Tie the cart at sign-in only, as the old store's `moveBagToCustomer` does. The save has to tie it anyway, for a shopper who filled the bag after signing in. Issue 48 keeps the sign-in's part.

## Consequences

- `saveAddress` asks for the session's token itself, and Medusa checks the token during the transfer. A post without a token that Medusa accepts changes nothing.
- Save ties only a cart that is nobody's or already this customer's. A cart that names another customer, or doesn't say whose it is, stays as it is: it keeps its owner and its address, and this browser drops the cart cookie, so the shopper starts a new bag. The owner chose this on 24 November 2026, after the security review of the pull request. The check and the tie are two requests to Medusa, so two saves of one unowned cart in the same moment can still cross (6 of 20 in the rehearsal). The owner chose the same day to leave that for the backend's own check in round 3, and an Issue keeps it.
- The delivery address and the billing address are written whole, and both are the same. Medusa 2.22.6 replaces an address on each write, so a part would wipe the rest.
- The mobile number is kept as `+91` and ten digits, the state as its ISO 3166-2 code in lower case (`in-wb`), and the country as `in`.
- The storefront's check of an address is the only check. Medusa 2.22.6 takes any text as a PIN code, a state and a phone, and a first name of 5,000 letters. It refuses only a country outside the region.
- At Medusa the cart's id is still the only key. On 2.22.6 anyone with the id and the publishable key can read the cart with its address and can change it, and any signed-in customer can take it over with a request to Medusa itself. The storefront keeps the id in an httpOnly cookie, which takes the `__Host-` prefix on an https site, and it keeps the key on its server. An Issue keeps the backend's own check for round 3, before the backend can be reached from outside this Mac.
- A cart with an address holds personal data. Sign out drops the cart cookie. How long Medusa keeps a cart that nobody ordered is a question for the privacy slice in round 3.
