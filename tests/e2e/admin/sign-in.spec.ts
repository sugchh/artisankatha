import { expect, test } from "@playwright/test"

// Admin is Medusa's own page, so axe doesn't read it here: the test proves that it draws. A
// response of 200 proves nothing, since the page is an empty shell until its script runs.
test("Admin's sign-in page draws its form", async ({ page }) => {
  await page.goto("/app/login")
  await expect(page.getByRole("textbox", { name: "Email" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Continue with Email" })).toBeVisible()
})
