/**
 * A 303, never stored, as the answer belongs to one shopper. A path on this site goes as the path
 * alone: the browser reads it against the address it asked, which a server behind a proxy doesn't
 * know. Google's sign-in is the one address on another site (ADR 0134).
 */
export function seeOther(location: string): Response {
  return new Response(null, {
    status: 303,
    headers: { location, "cache-control": "no-store" },
  })
}
