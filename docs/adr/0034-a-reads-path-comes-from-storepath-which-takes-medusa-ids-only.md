---
status: accepted
---

# A read's path comes from storePath, which takes Medusa ids only

Lesson 37 moves the bag's read onto `readStore`, and that read puts the cart's id into the path: `/store/carts/{id}`. The SDK joins the path to the backend's address with `new URL`. So a value with a `/`, a `..` or a `?` would change which route Medusa answers: `new URL("/store/carts/../customers/me", base)` asks for `/store/customers/me`. Today the cart's id comes from the cookie through `isCartId`, so it can't hold any of those. The next read that takes an id from somewhere else would need its own check, and nothing would make it add one. The security pass of lesson 36 found this (Issue 99, item 3).

From lesson 37 `readStore` takes its path as a `StorePath`, and only `storePath` makes one. `storePath` is a tag for a template string: storePath`/store/carts/${id}`. It refuses any value that doesn't have the shape of a Medusa id: a prefix in small letters, `_`, then 26 capital letters and digits. A plain string, or a template without the tag, is a type error at `readStore`.

## Considered options

- A tag that checks each value against Medusa's id shape, chosen. The path's fixed parts stay as written, and every value in it is checked in one place.
- `encodeURIComponent` on each value, as the old repo does (`/store/carts/${encodeURIComponent(id)}`). It turns `/` and `?` into `%2F` and `%3F`, but it leaves `.` and `..` as they are, so `new URL` still steps up a level for a value of `..`. And a reader who forgets the call gets no warning.
- Check and encode, as Issue 99 asked. After the check, no value holds a character that `encodeURIComponent` changes, so the encoding would do nothing.
- A check of the whole finished path inside `readStore`. It can't tell a value from the fixed parts once they are one string.

## Consequences

- A test that puts an id into a path uses an id of Medusa's shape. The old repo's `cart.test.ts` used `cart_1`; ours uses `cart_01KB2Z6X4Q8MJ3T5V7W9Y0A1C2`.
- A route whose value isn't a Medusa id, such as the old repo's order link with its signed token (slice 68), needs a tag of its own with that value's shape.
- `readStore` keeps the query apart from the path. The SDK writes the query with `qs`, which encodes every value, so a handle or a cart's id in the query needs no tag.
- The schemas of lesson 37 follow lesson 36's `StoreProduct`: the part of an answer that one module turns into the store's own type is a schema beside that module, and the type comes from the schema. The cart's read joins three such parts (`StoreCart`, `StoreCheckout`, `StorePaymentCart`), since the bag, the checkout and the payment each read their own part of one cart.
