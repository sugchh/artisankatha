/**
 * A 303 to a path on this site, never stored, as the answer belongs to one shopper. The Location is
 * the path alone: the browser reads it against the address it asked, which a server behind a proxy
 * doesn't know.
 */
export function seeOther(path: string): Response {
  return new Response(null, {
    status: 303,
    headers: { location: path, "cache-control": "no-store" },
  })
}
