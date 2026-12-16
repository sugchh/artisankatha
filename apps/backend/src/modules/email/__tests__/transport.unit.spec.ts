import { SESv2Client } from "@aws-sdk/client-sesv2"

import { createSesClient } from "../ses"

// The SES client that the settings make. Jest's automatic mock takes the place of SES's v2 SDK, so
// the client's construction can be read and nothing can reach AWS. ADR 0127: the old store's case
// for its mock transport is gone, its case for the client reads the client alone, and the fake
// SES's address is a case of its own.
jest.mock("@aws-sdk/client-sesv2")

const SES = {
  region: "ap-south-1",
  senderEmail: "orders@artisankatha.example",
  accessKeyId: "AKIAIOSFODNN7EXAMPLE",
  secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
  apiBaseUrl: undefined,
}

beforeEach(() => jest.mocked(SESv2Client).mockClear())

describe("the SES client", () => {
  it("takes the region and the key pair from the settings, with standard retries and 10 s for each try", () => {
    createSesClient(SES)

    expect(SESv2Client).toHaveBeenCalledTimes(1)
    expect(SESv2Client).toHaveBeenCalledWith({
      region: "ap-south-1",
      credentials: {
        accessKeyId: "AKIAIOSFODNN7EXAMPLE",
        secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
      },
      retryMode: "standard",
      maxAttempts: 3,
      requestHandler: { requestTimeout: 10_000, throwOnRequestTimeout: true },
      ignoreConfiguredEndpointUrls: true,
    })
  })

  it("sends to the tests' fake SES when the settings name its address", () => {
    createSesClient({ ...SES, apiBaseUrl: "http://127.0.0.1:4010/ses" })

    expect(SESv2Client).toHaveBeenCalledWith(
      expect.objectContaining({ endpoint: "http://127.0.0.1:4010/ses" })
    )
  })
})
