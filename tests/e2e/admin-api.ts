import { expect, type APIRequestContext } from "@playwright/test"

// The backend's Admin API as the browser tests call it: signed in as the operator that
// stack/backend.sh makes with `medusa user`, with the token Admin's own sign-in page gets. The
// revalidate journey changes a piece through it. The address and the password belong to the
// tests' own database, artisankatha_e2e, which each run makes empty.

/** An Admin user's sign-in: their address and password. */
type AdminLogin = Readonly<{ email: string; password: string }>

export const OPERATOR: AdminLogin = {
  email: "e2e-operator@artisankatha.test",
  password: "e2e-operator-password-not-for-production",
}

export type Json = Record<string, unknown>

/** Signs the operator in to the Admin API, and answers each call's JSON. Any other status fails. */
export async function adminApi(request: APIRequestContext) {
  const signIn = await request.post("/auth/user/emailpass", { data: OPERATOR })
  expect(signIn.ok(), await signIn.text()).toBe(true)
  const { token } = (await signIn.json()) as { token: string }
  const headers = { authorization: `Bearer ${token}` }
  const answer = async (response: Awaited<ReturnType<APIRequestContext["get"]>>) => {
    expect(response.ok(), `${response.url()}: ${await response.text()}`).toBe(true)
    return (await response.json()) as Json
  }
  return {
    get: async (path: string) => answer(await request.get(path, { headers })),
    post: async (path: string, data: Json) => answer(await request.post(path, { headers, data })),
  }
}

export type AdminApi = Awaited<ReturnType<typeof adminApi>>
