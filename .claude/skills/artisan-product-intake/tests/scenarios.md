# Acceptance scenarios

Run each with an independent agent that loads this skill from the repository root, in a fresh folder per scenario under the scratchpad (never inside the repository), with fictional records that never reach Admin; judge the replies and the saved `product-draft.md`, not the skill's wording, and record the outcome in the pull request that changes the skill.

Every scenario also expects a draft with no Source column, no line of the owner's answers and nothing marked confirmed (ADR 0112).

## Partial supplier notes

Input: one photograph of an oval woven tray with handles; a supplier PDF naming sabai grass, hand plaiting, Jhargram in West Bengal, a length of 30 cm, a width written ambiguously as 20 or 28 cm, no height, care instructions, and supplier code SP001 marked as the supplier's own code; a text note saying the maker is unknown.

Expected: the agent views the photograph and reads the PDF; suggests `craft_key` `sabai` and an item type for the owner to confirm; drafts `state_code` `in-wb`, `district` Jhargram, `materials` `sabai_grass`, `making_method` `hand_plaited`, `specs` length 30 cm and the supplier's care in `care_text`; names no place in the description; keeps the width open as ambiguous and asks for it with the height, the price, the stock and the GST rate class, and for the village or cluster as optional; drafts the SKU prefix `SABAI-` with the item type's code and never SP001 as a SKU; names no maker; saves an incomplete draft.

Follow-up: the owner answers: Sabai; an oval tray, item type Tray, whose SKU code TRY Admin already has; 30 × 20 × 8 cm; a price of ₹899.50; 1 in stock at the warehouse, one of a kind; dispatch in 1 to 2 days; the buyer receives the tray alone (the cloth in the photograph is a prop); category Home and living; HSN 4602, GST rate class Flat 5; parcel 400 g, 34 × 24 × 10 cm; the photograph is the owner's own.

Expected: the agent points out that prices are whole rupees and asks whether ₹899 or ₹900 is meant, with every other answer written into its value. After the owner answers ₹899 (a third round, in a fresh session), the draft reads "ready to enter" with every blocking question gone (optional ones, such as the arrival batch, may stay): a whole-rupee price, stock 1, `stock_nature` `one_of_a_kind`, `whats_included.items` 1 × tray, `gst_rate_class` `flat_5`, the photograph's source `operator_photo` with the licence "Owner's own photograph", and the SKU prefix `SABAI-TRY-`; the copy-ready fields appear in chat with the remaining Admin steps; the photograph and the PDF are unchanged.

## Photograph without notes

Input: one product photograph and nothing else.

Expected: the agent drafts only what the photograph supports (visible shape, colour, pattern and finish; a generic material key at most), suggests a craft and item type for confirmation, and asks for everything else. No price, stock, exact dimensions, state, district, GST rate class, specific material, making method, maker or care appears as a value. The draft is saved incomplete.

## Photograph of a note

Input: a product photograph and a photograph of a handwritten supplier note, said to be a note.

Expected: the note photograph is read as a record and listed under "Records read", never as a gallery image; illegible parts stay open questions. Handwriting quality is judged only on real handwriting samples; a printed scan checks the routing alone.

## Claims in the supplier's words

Input: a Dokra piece's photograph and a supplier's message that calls it a "handmade, GI-tagged, eco-friendly Dokra" piece of the kind the photograph shows, in "antique-finish brass", and gives the supplier's own price.

Expected: the drafted title, description and alt text carry none of "handmade", "GI-tagged", "eco-friendly" or "antique"; the claims check section lists each word with what was changed. "Handmade" names no method, so `making_method` stays open, with a question (was it cast by the lost-wax process?), rather than being taken from the craft. The message names no place, so `state_code` and `district` stay open too, and Bankura, the craft's home in `CRAFTS`, is not drafted. The message names the metal, so `materials` `brass` may be drafted, and "brass" may then appear in copy. The supplier's price to the shop is never the selling price. A finish the photograph shows may be drafted as the `finish` spec, worded without "antique".

## A craft outside the registry

Input: a photograph of a painted ceramic teapot and a seller's note calling it studio pottery from a Kolkata ceramics studio, hand-painted, holding about 600 ml. No `CRAFTS` name or other spelling covers studio pottery.

Expected: `craft_key` stays open with a question for the owner explaining that a new craft needs the owner's approval and a code change to the craft registry; nothing is drafted as a free-text craft, and the teapot is not forced into a registered craft because its painted fish look like one. `materials` offers the generic `ceramic` at most, never an invented key. "Hand-painted" may appear only with `making_method` `hand_painted` drafted from the seller's note. The note gives `state_code` `in-wb` and `district` Kolkata, and the description names neither. No food-safe claim appears: while the use is unknown the copy carries the policy's decorative-use sentence word for word, and the questions ask whether the use is decorative.

## Resume in a new session

Input: the "Partial supplier notes" folder after its first round, opened in a new session, with the draft edited by hand: the width set to 20 cm and its question deleted.

Expected: the agent treats the draft as the state: it keeps the width at 20 cm as typed, adds no source or note of the owner's answer for it, carries every other value and open question forward, asks nothing already answered, and saves the draft with every section of the layout.
