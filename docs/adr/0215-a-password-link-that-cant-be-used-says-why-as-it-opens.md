---
status: accepted
---

# A password link that can't be used says why as it opens

This amends [ADR 0131](0131-forgot-and-reset-are-the-stores-own-routes-and-a-saved-password-ends-every-older-session.md). There, `/reset-password` read a link's token alone, and only Save asked the backend. So a link that had saved a password still showed "Choose a new password" for the rest of its 15 minutes, and one that a newer link had replaced did too. A shopper typed a new password for nothing and then read "This link has expired", which wasn't the reason (Issue 286). The owner settled the words, the pages and the rules below on 26 December 2026, and approved the drawings that day.

## What a shopper sees

| The link                     | Heading                         | Main button        | Small line                                                                  |
| ---------------------------- | ------------------------------- | ------------------ | --------------------------------------------------------------------------- |
| Works                        | Choose a new password           | Save password      | as before                                                                   |
| Used, signed out             | This link has already been used | Sign in            | Forgot your new password? Send a new link                                   |
| Used, signed in              | This link has already been used | Go to your account | Want to change it again? Send a new link                                    |
| Replaced by a newer link     | This link has been replaced     | none               | Can't find it? Send a new link                                              |
| Past its 15 minutes, or none | This link has expired           | Send a new link    | Saved your new password already? Sign in, or, signed in, Go to your account |

- The page's title is its heading.
- The replaced page has no main button on purpose. A big Send a new link would end the good link that waits in the shopper's inbox.
- After 15 minutes every link says expired, also one that was used.
- Two links in one browser: the page is about the one opened last, also when that one can't work. A form that another tab still shows saves through its own link ("Two links in one browser" below).
- While a save is on its way its button says Saving, by `DESIGN.md`'s Loading rule, and takes no second press, as Save changes on Your details does. So does Forgot's Send the link, which says Sending: a double click sent two emails, and the second one's link replaced the first's.
- "Didn't save it yourself?" was turned down. Only the shopper opens that inbox, so it would worry people for nothing.

## How the store knows

- **Medusa's own row says whether a link is live.** It keeps one row for a sign-in's live link, with the SHA-256 of the token's `jti`. A newer link takes the row's place, and Save deletes it. `GET /auth/customer/emailpass/reset-password` reads it through the auth module and spends nothing.
- **The time the password was last saved tells used from replaced,** and nothing else. Without its row, a link made in the second of that save or before it was used. Tokens carry whole seconds, so a save within the link's own second counts. `refuseTokensBeforeReset` (`refuseEndedSessions` since ADR 0217) compares the other way round, and stays.
- **What Save refuses, the check refuses,** with the same 401: a link that is forged, past its time or no password link, before any read of the database, and one for the Admin's sign-in or a registration nobody finished. So is a link that was spent with nothing saved, as by a save that stopped halfway. No newer link was sent then, so the page can't say that one was. The storefront shows every 401 as expired.
- **The token goes in a header,** never in an address that a log keeps. There is no limit on tries: without a link that the store signed, the answer is 401 whatever is asked.
- **Save still checks and spends the link itself,** and is the only thing that does. Which link that is changed: the one its own form was drawn for.

## When it asks

- **Each time the page is drawn,** and not in the link's route. A link opened on a phone and saved on a laptop is still in the phone's cookie, and the phone's next look has to say so. The title and the page share one question.
- **For a second and a half at the most** (`OPENING_DEADLINE_MS`, ADR 0194). Without an answer the form shows, and Save decides. The failure is reported as `password_link_check_failed`. The page waits no longer than that to hear who is signed in either, and then words itself for a shopper who isn't.
- **The link's cookie stays after Save,** whether it saved or was refused, until its 15 minutes end. Both dropped it before, so the page could only say expired. Signing out drops it as before, for the next person on a shared phone; the email's link brings it back.
- **The form never comes back for a link that Save is done with,** also when the backend then stops answering. A second cookie, `ak_reset_done`, holds the SHA-256 of such tokens, the last ten, for 15 minutes. It is apart from the link's cookie because opening the link again writes that one again, and because an older link can be opened after a newer one. Signing out leaves this one: it names nobody. Without an answer the page then says expired.

## Two links in one browser

Save went by the cookie, which held the link opened last. Tried in Chrome with Asha's form in one tab and Ravi's in the next, Save in Asha's tab changed Ravi's password and signed the browser in as Ravi. `main` did that too. A link that couldn't work, opened in a second tab, took the good one's cookie with it, so that Save in the first said expired.

- **`ak_reset` holds the last four links opened in this browser,** the one the page is about last, and empty there for one that can't work. A browser drops a cookie whole past 4,096 bytes, so a link counts as one of the store's only up to 1,000 characters. The longest email makes one of 633. Without that limit, a made-up long link would push the good ones out.
- **Nothing but a token's letters gets in.** The links are parted by `~`, so a made-up link with a `~` in it would otherwise read as two, and the second could put words of its own on the page.
- **Each form names its own link by a mark,** the SHA-256 of its token, which `ak_reset_done` holds too. The token stays where no script reads it (ADR 0131).
- **A refused save makes the page be about its own link,** so it comes back to the person the form was for. A form whose link this browser no longer holds, as after signing out, saves nothing and says expired, whoever's link was opened since. A save that goes through changes nothing here: the other tab, loaded again, is still about its own person.
- **The cookie is set only when that changes it.** An answer that sets it replaces what another tab's link wrote while the save was on its way.

## Considered options

- Medusa's row, chosen. Its types leave the relation out, so an upgrade could change it unseen. The cases in `account-password.spec.ts` go red then, and in the store the form shows, as when nothing answers.
- The time of the last save alone, as Issue 286 proposed. A replaced link would still open the form. The issue says that Medusa can't tell whether a link is unspent. On 2.23.1 it can.
- The check in the link's route alone, as the issue proposed. The phone and the laptop above would miss each other.
- To mark a saved link in the store's own table. It would say what Medusa's row says already.
- For two links, the token itself in the form. A script on the page could read it, which ADR 0131 rules out.
- For two links, Save that acts only when its form's link is the one opened last. Nobody's password would change by mistake, but a good link in the older tab would still be refused.

## Consequences

- A shopper signed in to another account than the link's reads "you're signed in" and goes to that account, which is true and may not be what they came for. The page doesn't compare the two. It should be rare: Save signs this browser in to the link's own account.
- With two people's links in one browser, a reload of the older tab shows the newer link's page, as the page is about the one opened last. The email's link brings the older one back. So does a refused save.
- A link opened in one tab is still lost when a refused save in another, for a link older than the newest, answers just after it. Its page then says expired, and the email's link opens it again. Nobody else's password can change.
- A page drawn in the moment between Save's spending the link and its writing the password reads that the link has expired. The next look says that it was used.
- Save takes one press once the page's script runs. Before that, a double click sends one save, but a second press a second later sends another and ends on the used page. The password is saved all the same.
- The row for `/reset-password` in the speed budget loads with a real link that Forgot emailed to its shopper. The unsigned token it had is refused now, and the row would have weighed the expired page.

## Measured

On the owner's Mac on 26 December 2026, with the backend's own tests running beside it, so a quiet one is faster:

- The backend answers the question in 9 ms, the median of 100, and 18 ms at the 95th. The page's answer is complete 11 ms later with a live link than with none, 26.5 ms against 15.2.
- With a backend that never answers, the form comes after 1.52 s, and the expired page for a signed-in shopper after 1.51 s.
- The row in the speed budget, with its real link, holds 151.6 KB of script of its 180, and 264 KB in all of its 500. The one-press button is 0.4 KB of that, and the rest of this adds no script. The row's largest paint with Chrome slowed is 2.01 s, the median of three on a quiet Mac, just over the 2.0 s that warns and under the 2.5 s that fails, as most rows since ADR 0159.

## The old tests

These cases held the old behaviour and changed with it: the two in `actions/password.test.ts` that dropped the link's cookie after a save and after a refused one, the name of the expired link's case in `password-pages.test.tsx`, and the last step of the two journeys in `password.spec.ts`, which met the form and a refusal on Save. The case in `[token]/route.test.ts` for what isn't a live link looked for no cookie at all, and now for one that says the last link can't work. Reset's and Save's cases also name the form's link by its mark. The cases that look for Save password or Send the link look for the words, which the button's waiting form stands beside. The second journey also opens the link on a phone before the save, to see it say so there afterwards.
