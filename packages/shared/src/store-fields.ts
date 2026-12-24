// The fields the storefront reads through four of Medusa's own Store routes: the customer, the
// cart, the category list and the region list (ADR 0136). Reads that ask for an id alone, and the
// stock reads of a piece's page (a `+` path the list's rule doesn't take), stay where they are.
// Medusa answers a `fields` query with only the paths a route allows and drops the rest in
// silence, still answering 200, so one list serves three parts: the storefront's readers ask for
// these paths and no others, each read the ones it needs; the backend allows a listed path that
// Medusa's own route doesn't (src/api/store/middlewares.ts, the carts' alone today); and the
// backend's contract test (integration-tests/http/store-fields.spec.ts) fails when a listed path
// stops coming back. A path is spelled out in full, since a relation grants nothing nested under
// it. The store's own routes (the catalogue, an order's view, a page of orders) answer shapes of
// their own and are not listed. The account's contact and its saved addresses, each with its
// landmark and whether it is the default, are one read of the customer route, which the account's
// pages, the checkout and the header share. A bag reads its lines and its sum, and its total with the
// delivery that it counts (ADR 0194); the checkout reads whose bag it is, where it goes with the
// landmark in the address's metadata, its total once delivery is added, and the payment session it
// opens. A kind of piece's page reads its category's
// name and description through Medusa's category list, and every price is in the store's one
// region, found on the region list.
export const STORE_FIELDS = {
  customers: [
    "id",
    "email",
    "first_name",
    "last_name",
    "phone",
    "addresses.id",
    "addresses.first_name",
    "addresses.last_name",
    "addresses.address_1",
    "addresses.address_2",
    "addresses.city",
    "addresses.province",
    "addresses.postal_code",
    "addresses.phone",
    "addresses.metadata",
    "addresses.is_default_shipping",
  ],
  carts: [
    "id",
    "completed_at",
    "item_total",
    "total",
    "items.id",
    "items.variant_id",
    "items.product_handle",
    "items.product_title",
    "items.title",
    "items.quantity",
    "items.unit_price",
    "items.total",
    "shipping_methods.shipping_option_id",
    "shipping_methods.amount",
    "customer.id",
    "shipping_address.first_name",
    "shipping_address.last_name",
    "shipping_address.phone",
    "shipping_address.address_1",
    "shipping_address.address_2",
    "shipping_address.city",
    "shipping_address.province",
    "shipping_address.postal_code",
    "shipping_address.metadata",
    "payment_collection.id",
    "payment_collection.payment_sessions.id",
    "payment_collection.payment_sessions.provider_id",
    "payment_collection.payment_sessions.data",
  ],
  product_categories: ["name", "handle", "description"],
  regions: ["id"],
} as const satisfies Record<string, readonly string[]>
