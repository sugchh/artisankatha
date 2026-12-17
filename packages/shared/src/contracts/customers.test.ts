import { describe, expect, it } from "vitest"

import { SignInMethodsResponse, toSignInMethodsDto } from "./customers"

describe("toSignInMethodsDto", () => {
  it("names a password for an emailpass identity and Google for a google one, whatever else signs in", () => {
    expect(toSignInMethodsDto(["emailpass"])).toEqual({
      sign_in_methods: { google: false, password: true },
    })
    expect(toSignInMethodsDto(["google"])).toEqual({
      sign_in_methods: { google: true, password: false },
    })
    const both = toSignInMethodsDto(["google", "emailpass", "github"])
    expect(both).toEqual({ sign_in_methods: { google: true, password: true } })
    expect(SignInMethodsResponse.parse(both)).toEqual(both)
  })
})
