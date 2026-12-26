import { mailboxOf } from "../mailbox"

// The store's own cases (ADR 0210): the mailbox that an account's email reaches, as the payment limits
// count it.

describe("the mailbox of an email", () => {
  it.each([
    ["Asha.Sen@Example.COM", "asha.sen@example.com"],
    ["  asha@example.com ", "asha@example.com"],
    ["asha+saree@example.com", "asha@example.com"],
    ["asha+saree+gift@example.com", "asha@example.com"],
  ])("reads %s as %s: lower case, and nothing from the first + on", (email, mailbox) => {
    expect(mailboxOf(email)).toBe(mailbox)
  })

  it.each(["asha.sen@gmail.com", "a.shasen@gmail.com", "Asha.Sen+saree@GoogleMail.com"])(
    "leaves the dots out at Gmail, whose other name is googlemail.com: %s",
    (email) => {
      expect(mailboxOf(email)).toBe("ashasen@gmail.com")
    }
  )

  it("keeps two people apart: by a dot anywhere but at Gmail, by a domain, by a sign that isn't a +", () => {
    const people = [
      "asha.sen@example.com",
      "ashasen@example.com",
      "ashasen@gmail.com",
      "ashasen@gmail.com.example.com",
      "ashasen@mail.gmail.com",
      "asha-sen@example.com",
      "asha_sen@example.com",
      // A + that the name begins with cuts nothing off, since nothing would be left.
      "+asha@example.com",
      "+sen@example.com",
    ]
    expect(new Set(people.map(mailboxOf)).size).toBe(people.length)
  })
})
