---
status: accepted
---

# The operator edits About on the page itself in Admin, and the storefront redraws a static page at each save

About's words were a content file, so a new sentence took a pull request and a release. Its photographs were chosen by a rule, and the owner wants to choose them. The owner picked the page's new design on 24 December 2026, on a canvas, and asked for two things: to edit its words and its photographs in the backend, and a page that Next.js keeps as static HTML, since it seldom changes.

The same day they answered two rounds of questions, tried three layouts of the form in Admin and chose this one.

## What the operator can change

- **Every word**: the greeting, the title, the lead, both buttons, the headings, "Who runs the stall", the three statements of "How the stall works", and the closing line. Both buttons always lead to the newest pieces.
- **The six photographs**: which they are, their order and their alt text. Each is one of a piece's photographs or an upload.
- Nothing else. The layout, the colours and the number of photographs are the design's, so no edit can break the page.
- Text is plain, with paragraphs only in "Who runs the stall". Each place has a limit on its length, so the layout holds on a small phone. A word that is dragged to another place goes there whole, or stays where it was.
- A save is refused while a place is empty, a photograph has no alt text, or there are not six. Characters that draw nothing, such as a zero-width space that came with a paste, count as none. No claim word is looked for: these are the owner's words about the stall and not about a piece (ADR 0112).
- The greeting is typed in Latin letters, "Vanakkam!" as well as "Namaskar!". The chalk font's file holds no others.

## The About editor

- A page under Settings in Admin draws About as a shopper sees it, at a laptop's width or a phone's. The operator types over any words where they stand. A press on a photograph opens its alt text, its place in the order and Replace.
- There is one Save for the whole page, and it is live at once, with no draft. The last 10 saves are kept whole, the live one among them. Bringing one back puts it in the editor, and Save makes it live.
- The form holds no hints and no reminders, by the owner's wish.
- Leaving it with unsaved changes asks first, through the `useBlocker` of the dashboard's own router. So the backend names `react-router-dom`, held to the version Medusa's dashboard pins as ADR 0113 holds the others. The owner said yes to it on 24 December 2026.
- A save after the operator's sign-in has ended says so, and that a sign-in in another tab lets Save go through, since what was typed stays in this one. The end of Cloudflare Access's sign-in looks to the browser like a lost connection, so the message for a save that nobody answered gives that hint too.
- It is built from Medusa's own parts wherever there is one: its popover, its full-screen window, its drawer, its tabs for the two widths and its table's pager. Medusa 2.23.1 has no image picker, and its dashboard doesn't share its upload box, so the grid of photographs and the typing on the page are the store's own.
- The picker asks Medusa for 12 pieces at a time, the newest first, and searches once the typing stops. An upload goes through Medusa's own route, so it is cleaned as a piece's photograph is (ADR 0115). On the live store a tile, and each of the six in the drawing, loads the 480 px copy the shop already uses, and not the original. Admin is built before anybody knows which store it is for, so the backend's About route says where the copies are (`small_copies_at`).

## Two drawings of one page

The editor can't show the storefront's own page. That page is drawn on the Next.js server with the storefront's classes, and Admin is an app of its own with other ones. So Admin holds a second drawing of About, with copies of the two fonts, since the backend's image never sees the storefront's folder. A browser test saves from the editor, then compares the two drawings at both widths: each word, each photograph and where each stands. A change to the design changes both, or that test fails.

## How it is kept

- A module of the store's own holds one row for each save: which page it is of, its words and photographs as one checked value, and when it was saved. The newest row that the store can read is live. One whose shape it can't, such as another release's, is passed over on the store and in the editor, and still counts among the last 10. The page's name is a column, because the owner means to make the home editable too.
- A photograph is kept as its address, its alt text and nothing else. A photograph chosen from a piece stays on About when the piece loses it, sells out or is deleted, since nothing found in Medusa 2.23.1 deletes the file for any of these.
- The shape of the value is a schema in the shared package, which the editor, the save and the storefront all read.
- The release's words move from `content/about.md` to the shared package, since the editor opens on them too until the first save, and Admin can't read the storefront's files.
- About's texts are its own from here on. The home keeps its three short statements in `content/about.md`, and the footer keeps the business record's words. An edit of About touches neither.

## A static page that follows a save

- The storefront reads the saved page inside `"use cache"`, under a tag of its own, `about`, for an hour at most (`cacheLife("hours")`), as it reads the catalogue. It no longer waits for a request, so Next.js writes the page to disk as HTML. The bag, the sign-in and the pause notice still come with each visit, and a direct visit still opens on the loader (ADR 0159).
- About asks the catalogue for nothing. That is why "What we sell" and the count of pieces go: with either, the page would be redrawn each time stock moves.
- The save's last step drops the tag through `POST /api/revalidate` (ADR 0050), and the next visit draws the page again, but for the two rare cases below.
- **The storefront may not hear of a save**, and it never hears of a rewind (ADR 0166). The save is kept all the same, and the store can show the version before for about an hour: the first visit after the hour still gets it and makes Next.js ask Medusa again, and the next visit has the new one. The owner chose the hour on 24 December 2026, over keeping a saved version until the next save, which could leave an old page up for 30 days. An operator needn't wait for it, so the save's answer says whether the storefront was told. When it wasn't, the editor says that the store doesn't show the page yet, and Save stays on to send it again. That browser remembers it for the hour, through a reload and a closed tab. Nothing is unsaved then, so leaving asks nothing.
- **Two rare cases put the version before back after the storefront was told**, for about an hour, and nothing in the editor says so. One is a storefront that starts again after a save and before anybody opens About: Next.js keeps the drawn page on the disk, and which tags were dropped only in memory. The other is a save that lands while a visit is drawing About again, such as the first visit after another save: Next.js dates a page by when it was finished, so one that was read before the save counts as newer than it. Both were tried, and are under "Measured". They mend by themselves as a missed call does, or at the next save. Asking Medusa each minute would mend them in a minute or two, for up to 60 small reads an hour in place of one, so the hour stays.
- **A build can't know what was saved.** The image is built with the network off (ADR 0146). It holds the page with the release's words and no photographs.
- **The backend may not answer just after a save, or when the hour is up.** The page then shows the release's words too, and not an error.
- **So the release's words last a minute, wherever they come from**, while a saved version lasts an hour. The first visit after that minute still gets the release's words, and it makes Next.js ask Medusa again. The next visit has the saved ones. After a release that first visit is meant to be the release's own: the check of the live store (`deploy/live.mjs`) opens About.
- The same words show before the first save.

## The page

- The opening holds six photographs, all 4:5, in columns that don't line up. From 1,024 px the words stand at the left and three columns of two at the right, the middle one lower. From 640 to 1,023 px the words come first, over the same three columns. Below 640 px there are two columns of three, the right one lower.
- The h1 is in Display. Both buttons are haldi, and no screen the design was drawn at shows the two together.
- "Who runs the stall", "How the stall works" and "Come and look around" keep their places and their look.

## Tried first

In a small Next.js 16.5.0 app on the owner's Mac on 24 December 2026, set up as the storefront is: Cache Components, a loader, a part of the layout that waits for each request, and the standalone server. The storefront is on 16.5.1.

| What                                                     | Result                                                         |
| -------------------------------------------------------- | -------------------------------------------------------------- |
| A build with no backend to ask                           | Passed, with the page written as HTML                          |
| A visit to the static page, and to one read at a request | 8 to 9 ms, and 7 ms: no difference a shopper could feel        |
| What a link fetches ahead of a press                     | All the static page's words, and none of the other's           |
| A save, then the next visits                             | New words at once, and one read of the backend for each save   |
| A new start, the release's words kept for good           | The release's words, until the next save                       |
| The same, the release's words kept for 5 seconds         | The release's words once, then the saved ones                  |
| A save, then no backend, and nothing to fall back on     | An error page (500)                                            |
| The same, with the release's words for 5 seconds         | The release's words, then the saved ones once the backend came |

So the gain is not on a direct visit. It is on a press of About us, which has the page's words already.

The picker, in Admin on a throwaway database with 3,073 pieces and 9,182 photographs:

| What Medusa is asked for                      | Time        | Data       |
| --------------------------------------------- | ----------- | ---------- |
| A page of 12: the first, the middle, the last | 17 to 19 ms | 9 to 11 KB |
| A search for "saree"                          | 20 ms       | 11 KB      |
| Every piece at once                           | 412 ms      | 2,672 KB   |

## Measured

With `npm run test:lhci` on the owner's Mac on 24 December 2026, on the row for About that the build added to the speed budget. The old page is `main` at e1ee01a9. The two took turns, three runs each. Lighthouse CI ran on Chromium 1255, since the Mac doesn't hold the build that Playwright pins, 1259.

| On a slow phone      | The old page            | The new page |
| -------------------- | ----------------------- | ------------ |
| Largest paint        | 2.00 s                  | 1.73 s       |
| Bytes in all         | 352 KB                  | 362 KB       |
| Bytes of photographs | 86.5 KB (8 photographs) | 89.5 KB (6)  |
| Heaviest photograph  | 20.9 KB                 | 22.8 KB      |
| Bytes of script      | 148.5 KB                | 148.5 KB     |

- Nothing jumps while either page loads.
- Part of the gain is the static page's and not the design's. The two weren't measured apart.
- The bytes hang on the six that the operator chooses. These are the seed's. The row allows 500 KB in all, and no photograph over 120 KB.

The hour, on the built storefront with its clock moved on, after a change in the database that nobody told it of:

| Visit                                     | What it shows                                    | Time          |
| ----------------------------------------- | ------------------------------------------------ | ------------- |
| Two, 30 minutes on                        | The version before                               | 88 and 107 ms |
| The first, 62 minutes on, and the next    | The version before, then the new one             | 120 and 98 ms |
| The next, once the hour is up, no backend | The release's words, with no photographs         | 82 ms         |
| Two, 2 minutes later, the backend back    | The release's words, then the saved version      | 95 and 84 ms  |
| The first after a day with no visit       | The new one at once, since nothing older is kept | 134 ms        |

The two rare cases, on the same build with a stand-in for the backend that answers in 5 ms:

| What                                                             | What About shows                                                         |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------ |
| A save, then a new start, then visits at once and 31 minutes on  | The version before                                                       |
| The same, the first visit 62 minutes on, and the next            | The version before, then the new one                                     |
| A visit and a save within 12 ms, with About in the cache         | The new one at the next visit, 60 times of 60                            |
| The same, with About being drawn again as after a save just made | The version before in 15 of 60; one was followed, and the hour mended it |

## What it changes in older records

- ADR 0125: About's words are the operator's and no longer a content file's, and its opening, "What we sell" and its count go. The rest stands: Help and the policies are files, and a pull request changes them, since they are promises.
- ADR 0050: a third tag beside `catalog` and `settings`.
- ADR 0051: "A missed call heals within the hour anyway" is true of About too. The editor also says when a call was missed, so the operator can send it again at once.
- ADR 0162: the image check runs a case of Admin's beside the Caddy cases, and a fifth thing starts it, `tests/e2e/admin-api.ts`, whose sign-in that case calls.
- DESIGN.md's Chalk Is Warmth Rule: About's greeting is no longer from the closed list, and it has no language mark.

## Considered options

- **Sections and drawers**, as Medusa's own pages work: a summary with an Edit for each section. It needs no second drawing, and it is the least to build. The operator sees the page only once it is live.
- **A form beside a preview.** It needs the second drawing too, and it was recommended. The owner tried it and chose the page itself.
- **A language beside the greeting**, so that a screen reader says "Vanakkam!" as Tamil. It was in the trial, and the owner took it out.
- **The storefront's health check dropping the tag at its first call**, so that not one visit gets the release's words. It worked in the trial. At a release, though, the old Caddy sends shoppers to the new storefront some seconds before that call, and a storefront that nobody checks, as in the tests, would never mend.
- **A page redrawn on a timer alone.** An edit would wait for the timer. The hour stands behind the save's call and not in its place.
- **A saved version kept until the next save**, for as long as Next.js keeps anything (`cacheLife("max")`). It was built first. It asks Medusa for nothing between two saves, where the hour asks for one small read an hour at most, and only while somebody visits. But it left a missed call or a rewind on the store for up to 30 days.
- **A plain static page from the build.** An edit would wait for a release.
- **Markdown in the form**, as the content files have. The design has no bold, link or list on this page, and a pasted one could break it.
- **The store's metadata**, where the pause lives. Medusa writes it whole, so an old editor could undo a save, and it keeps no versions.

## Consequences

- One visit after each release can read the release's words. Until the six are chosen, every visit does.
- A backend that is away when the hour is up puts the release's words on About, with no photographs, until about a minute after it is back. With a saved version kept until the next save, a page already drawn would have stood through it.
- The operator can publish a mistake. The saves before it are the way back.
- A save that is sent again is a version of its own, and takes one of the last 10.
- Two people who save at once: the later save wins, and the earlier one is among the last 10. One person edits the store.
- A sentence that names SPECTRA can be changed here while the invoices, Help and the terms keep the business record's name. The owner knows.
- A screen reader reads a greeting such as "Vanakkam!" by English rules.
- An uploaded photograph that is replaced stays in the bucket. Nothing cleans it up.
- The saved page is in the database, so the backups hold it (ADR 0149) and a rewind takes it back with the rest (ADR 0166).
