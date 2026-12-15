---
name: artisan-product-intake
description: Drafts a piece's listing, product-draft.md, from its folder of photographs and supplier notes; use it when a new piece's folder needs a listing, or when a folder's product-draft.md gets the owner's answers or hand edits.
---

# Artisan product intake

Turn one sellable piece's folder into `product-draft.md`, a listing draft the operator types into Medusa Admin: Medusa's product form first, then the facts form of the Listing details widget. You draft only; creating, editing and publishing the product stay with the operator.

Work from the repository root. Two files hold every rule you apply:

- `docs/catalogue-content-policy.md`: the principles, what records and photographs can give, Medusa's form and the facts form in order, the claims table, the publish gate and the **question bank**. Read it in full before step 2.
- `references/draft-format.md` (beside this file): the draft's layout and conventions. Read it before the first save.

A saved fact is the owner's word (ADR 0112). So the draft holds values alone: no source beside a value, no line of the owner's answers, nothing marked confirmed. An answer the owner gives goes straight into its value.

Every value you draft for a controlled field is a key that exists in the code: `packages/shared/src/catalogue/details.ts` (`ProductDetailsV1`, `ImageNoteV1`, `FACT_CAPS`), `packages/shared/src/vocab/index.ts` (the vocabularies), `packages/shared/src/vocab/crafts.ts` (`CRAFTS`, the only craft registry), `packages/shared/src/india.ts` (`INDIAN_STATES`, for `state_code`) and `packages/shared/src/gst.ts` (`GST_RATE_CLASSES`). The operator also keeps values of the store's own for `stock_nature`, `making_method`, `materials` and `specs`, in Admin under Settings, Listing values, which no file holds. When no key fits, draft the nearest one with `(open)` and ask under "Open questions" whether to add one, with its words and what it behaves as.

## 1. Inspect the folder

Resolve the folder path; ask for it if none was given. List the folder.

- **Resume.** An existing `product-draft.md` is the state: read it first and carry its values and open questions forward. View a photograph or read a record again only where an answer or an edit needs checking against it. A value the user changed by hand is the owner's answer: a firm value where the draft held `(open)` or a suggestion, a value that differs from what "Records read" says its record supplied, or a value whose question was deleted. Keep it as typed and remove its question. When it conflicts with a record or a photograph, say so once; the owner's answer stands.
- **Photographs.** View every image with your image-reading tool; a file name is a clue, not evidence. Check each image's real format (`file <image>`). For a HEIC, an AVIF or any image the tool cannot show, convert a copy outside the folder (on macOS, `sips -s format jpeg <image> --out <temporary folder>/<name>.jpg`), view the copy, and give the original the draft format's "export as JPEG before upload" question. Sort the photographs of the piece from photographs of notes: a note photograph is a record, never a gallery image.
- **Records.** Read each note and document with the tools available (the PDF skill for PDFs, rendering scanned or layout-dependent pages). Keep ambiguous handwriting, numbers, units and conflicts unresolved, and say exactly what needs clarifying. When a record cannot be read, name it and ask for its facts or a readable copy. When a record contradicts what the photographs show, keep every fact from it `(open)` and ask first whether it describes this piece.

Done when every image has been viewed, every file is classified (piece photograph, note photograph, note or document, draft, other) and every readable record is read; on resume, when the draft's state is carried forward and every hand edit kept.

## 2. Establish the facts

Fill the draft in the order of `references/draft-format.md`, applying the policy to each fact:

- **What each fact may rest on.** Take a value only from what the policy's "Records, photographs and supplier figures" allows: a photograph gives appearance only, so a `pattern` or `finish` spec and at most a generic material; a craft's home district in `CRAFTS` is never this piece's `district`; a supplier's price or quantity is never the selling price or stock. List under "Records read" what each record supplied.
- **Craft and item type.** Suggest a `CRAFTS` handle by its name or another spelling of it ("Patachitra" is `pattachitra`, "Dhokra" is `dokra`) and a separate item type, each as a suggestion awaiting the owner. The item type's three-letter SKU code is the owner's too: the code an existing type carries in Admin (the seeded types and their codes are in `apps/backend/src/seed/data/item-types.ts`), or three upper-case letters you propose for a new type, with its plural. When no craft fits, follow the policy's Craft paragraph.
- **Questions.** Take them from the policy's question bank: its every-piece list and the piece's craft family, asked as the bank directs. Mark each open question blocking or optional as the draft format says.

Done when every fact that applies to this piece holds a value, or `(open)` with its question; a field that does not apply stays blank.

## 3. Draft the copy and the identifiers

- **Title, subtitle and description**, as the policy's Medusa form section and "Copy and voice" direct. The description is this piece and what the buyer receives; the craft's history belongs on its craft page (principle 4), the description names no place, and a sentence that would state an open fact stays out until its answer arrives. While the craft is a suggestion, the title may carry it; draft it again if the owner names another.
- **Handle:** a re-entered live product's live handle; otherwise one made from the title under the policy's Identifiers rule, accents dropped, at most 100 characters. Then each gallery photograph's `alt` and `shot_type`, main image first, up to 12.
- **Claims check.** Run the claim words on every drafted text and on the text of each record. With no facts the check reports every claim word. The shared package has no build step (its `package.json` exports the TypeScript source), and `claims.ts` imports only types, so the repo's Node (24, from `.nvmrc`) runs it as it stands:

  ```sh
  node --no-warnings --input-type=module -e 'const { lintClaims } = await import("./packages/shared/src/catalogue/claims.ts"); for (const text of process.argv.slice(1)) console.log(JSON.stringify(lintClaims(text, null)))' "<title>" "<subtitle>" "<description>" "<alt 1>"
  ```

  It prints one line per text, such as `[{"word":"Handmade","reason":"needs a hand making method"}]`, or `[]`. Keep a reported word only where its row of the policy's claims table finds the fact filled in the draft; rewrite or remove the rest, and run the check again on every text you rewrote. Log each word, and each claim word from the records that you kept out of the copy, in the draft's Claims check section.

- **SKU.** Draft the prefix `<CRAFT>-<TYPE>-` from the craft's `sku_code` in `CRAFTS` and the item type's code, as the policy's Identifiers section sets out; the facts form suggests the number.

Done when the title, description, handle and SKU prefix (or their open questions) are drafted, every gallery photograph has its `alt` and `shot_type`, and every word the check reported is resolved in the Claims check section.

## 4. Save, ask, finish

Save `product-draft.md` in the folder before ending every round and after taking in answers. Leave the photographs and records untouched.

- **Incomplete** while any blocking question is open: tell the user what is established, ask the open questions in one message (blocking first, optional after), and link the saved draft.
- **Ready to enter** when no blocking question remains. Show the copy-ready fields in chat in the draft's order, link the draft, and walk the operator through the policy's "Entering a piece in Admin" steps that remain, naming the draft value each one takes and ending on the readiness panel and publishing.

Done when the draft is saved and your reply either asks every open question in one message or hands over the ready draft, saying that a ready draft is not yet a product in the store.
