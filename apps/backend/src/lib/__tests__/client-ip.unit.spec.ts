import type { MedusaRequest } from "@medusajs/framework/http"
import { CLIENT_IP_HEADER, UNKNOWN_CLIENT_IP } from "@artisankatha/shared"

import { clientIp } from "../client-ip"

// The seam is the request: headers in, one string out. Nothing else on the
// request may influence the answer (04 D.7, ADR-33).
function request(
  headers: Record<string, string | string[] | undefined>,
  rest: Record<string, unknown> = {}
): MedusaRequest {
  return { headers, ...rest } as unknown as MedusaRequest
}

const forged = "198.51.100.9"

describe("clientIp", () => {
  it("reads the IP the storefront forwarded from the edge, IPv4 or IPv6, trimmed", () => {
    expect(clientIp(request({ [CLIENT_IP_HEADER]: "203.0.113.7" }))).toBe("203.0.113.7")
    expect(clientIp(request({ [CLIENT_IP_HEADER]: " 2001:db8::1 " }))).toBe("2001:db8::1")
  })

  it("reads no other header, not the socket address and not Express's own guess", () => {
    const req = request(
      {
        "x-forwarded-for": forged,
        "cf-connecting-ip": forged,
        "x-ak-edge-ip": forged,
        "x-real-ip": forged,
        "true-client-ip": forged,
      },
      { ip: forged, ips: [forged], socket: { remoteAddress: forged } }
    )

    expect(clientIp(req)).toBe(UNKNOWN_CLIENT_IP)
  })

  it("answers unknown for the storefront's own unknown, an absent or blank header, and anything that is not exactly one IP", () => {
    expect(clientIp(request({ [CLIENT_IP_HEADER]: "unknown" }))).toBe(UNKNOWN_CLIENT_IP)
    expect(clientIp(request({}))).toBe(UNKNOWN_CLIENT_IP)
    expect(clientIp(request({ [CLIENT_IP_HEADER]: "" }))).toBe(UNKNOWN_CLIENT_IP)
    expect(clientIp(request({ [CLIENT_IP_HEADER]: `203.0.113.7, ${forged}` }))).toBe(
      UNKNOWN_CLIENT_IP
    )
    expect(clientIp(request({ [CLIENT_IP_HEADER]: ["203.0.113.7", forged] }))).toBe(
      UNKNOWN_CLIENT_IP
    )
    expect(clientIp(request({ [CLIENT_IP_HEADER]: "203.0.113.7; DROP TABLE" }))).toBe(
      UNKNOWN_CLIENT_IP
    )
  })
})
