import Medusa from "@medusajs/js-sdk"

// Admin's widgets call the backend through this one client (ADR 0113). The backend serves Admin
// from its own address, so "/" reaches it in development and in production, and the session is
// the one the operator signed in to Admin with.
export const sdk = new Medusa({ baseUrl: "/", auth: { type: "session" } })
