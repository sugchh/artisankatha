// The one header that carries a shopper's address from the storefront's server to the backend
// (ADR 0091). In production the edge sets x-ak-edge-ip; the storefront forwards it under this
// name, and sends `unknown` when no edge is in front of it, as on your Mac and on GitHub. The
// backend reads no other header for an address. Both apps spell the two values from here.
export const CLIENT_IP_HEADER = "x-ak-client-ip"
export const UNKNOWN_CLIENT_IP = "unknown"
