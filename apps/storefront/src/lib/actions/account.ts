"use server"

import { redirect } from "next/navigation"

import { clearSession } from "@/lib/medusa/cookies"

/** Sign out: the button on /account posts here. The session and the bag go together. */
export async function signOut(): Promise<void> {
  await clearSession()
  redirect("/")
}
