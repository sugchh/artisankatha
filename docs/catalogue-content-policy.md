# Catalogue content policy

The store's claims policy: what may be said about a piece, which facts the store needs before it shows one, and which words are never used without the fact behind them. The operator follows it when entering a piece in Admin. The intake skill (`.claude/skills/artisan-product-intake/`) follows it when drafting a listing from a folder of photographs and supplier notes. Both use the same rules, field names and question bank.

The publish gate checks what code can check, every time the store reads the catalogue; the rest is the operator's review. Where this document and the code disagree, the code is what is true, and for the operator that means the readiness panel. The vocabularies, claim words, blockers and warnings are restated below for reading; the files in this table hold the exact lists.

| Rule                                                                                                                        | Where it lives                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| The facts of a piece (`product_details`), and the most each may hold (`FACT_CAPS`)                                          | `packages/shared/src/catalogue/details.ts` (`ProductDetailsV1`, `ImageNoteV1`)                             |
| The vocabularies: stock natures, materials, specs and the size specs, making methods, loom types, shot types, image sources | `packages/shared/src/vocab/index.ts`                                                                       |
| What each stock nature, making method, material and spec behaves as; the store's own are in Admin, Settings, Listing values | `packages/shared/src/catalogue/values.ts`                                                                  |
| The craft registry `CRAFTS`: each craft's names, SKU code and home places with their sources                                | `packages/shared/src/vocab/crafts.ts`                                                                      |
| The states a piece's `state_code` may hold (`INDIAN_STATES`)                                                                | `packages/shared/src/india.ts`                                                                             |
| The GST rate classes (`GST_RATE_CLASSES`) and their rates                                                                   | `packages/shared/src/gst.ts`                                                                               |
| The claim words, and their must-pass and must-fail phrases                                                                  | `packages/shared/src/catalogue/claims.ts`, `claims.fixtures.ts`                                            |
| The publish gate: blockers, warnings and the panel's headings                                                               | `packages/shared/src/catalogue/publishable.ts`                                                             |
| The SKU rule and the next free SKU                                                                                          | `packages/shared/src/catalogue/sku.ts`                                                                     |
| The handle rule                                                                                                             | `packages/shared/src/slug.ts` (`SLUG_PATTERN`, `HANDLE_MAX`)                                               |
| An item type's SKU code and plural, and an arrival batch's day (Medusa metadata)                                            | `packages/shared/src/metadata.ts` (`TypeMetaV1`, `ArrivalBatchV1`)                                         |
| The Listing details widget and its facts form                                                                               | `apps/backend/src/admin/widgets/listing-details.tsx`, `apps/backend/src/admin/components/listing-details/` |
| Photograph uploads: formats, names, limits and what is stripped                                                             | `apps/backend/src/lib/media-validation.ts`, `apps/backend/src/lib/upload-limits.ts`                        |

A saved fact is the owner's word (ADR 0112): the facts hold values alone, with no source, confirmation or confidence, and the gate reads values alone (ADR 0114). The place a piece comes from is three of them: its state, its district and, where the owner knows it, its village or cluster. Some of the old store's facts join with their slices: the crafts' other spellings with slice 42, and the returns window and the store's other policy numbers with the business record in slice 46.

## Principles

1. **A saved fact is the owner's word.** What the operator types in the facts form is what the store says, with nothing behind it to check (ADR 0112). So type only what the owner knows of this very piece. There are no reusable supplier or batch profiles: each piece carries its own facts, even when two pieces come from the same supplier note.
2. **Photographs show appearance only**: shape, colour, pattern and finish. Exact composition, sizes, the place the piece comes from, the making method, the maker, a certification, the price, the stock and care come from a record or from the owner, never from a photograph alone.
3. **No unsupported claims.** Nothing is called handmade, handloom, hand-painted, natural-dyed, pure silk or any other specific material unless the matching fact is filled in. Nothing is called sustainable, eco-friendly, organic, antique, vintage or food-safe at all, and nothing is called certified or GI, since no piece can record a certification yet (see Claims).
4. **General craft history is never this piece's provenance.** "Dokra has been cast in Bankura for four thousand years" belongs on the craft's page, never in a piece's description. A description names no place: the place a piece comes from is a fact of its own, which its page states under its name.
5. **Craft is separate from item type.** The craft goes in Craft and the item type in Type: for a Kantha cushion cover the craft is Kantha and the type is Cushion cover, never a "Kantha cushion" type or category. The title may still name both. Each tradition has one craft name in `CRAFTS`, and other spellings such as Patachitra or Dhokra name the same craft. A new craft joins `CRAFTS` only with the owner's approval and a code change by the developer.
6. **Say what the buyer receives.** Every piece lists what's included, and its page shows that list. An assorted design, where the photographs show a range and the buyer receives one piece chosen by us, is always disclosed in its assorted note, and the store captions its first photograph "This photo shows the full set. We choose the one you get."
7. **Care reaches the store as typed.** A piece's page shows its care text under Care, and no Care row when it has none. Type care only when it applies to this piece.
8. **Uniqueness is declared, not inferred.** "One of a kind" needs three things: the operator declares it, the piece has exactly one variant with at most 1 in stock in total across all locations, and it is not assorted. Every catalogue read checks this again, so a later stock edit that breaks it hides the piece at once.
9. **Makers are named only with consent.** No maker is named anywhere, in a field or in copy: the store keeps no record of a maker's consent.
10. **Copy the store builds asserts nothing the facts don't support.** That covers each photograph's alt text, which the claim words check, and what search engines read, which the store takes from the description's first sentence.

## Records, photographs and supplier figures

A value comes from what the piece's folder holds or from the owner. No value records where it came from (ADR 0112), but what each kind of evidence can give still holds:

- **A record** is a message, a handwritten or typed note, an invoice, a price list, a supplier's catalogue or product list, or a certificate. It can give any fact it states about this piece. A record that may describe another piece (a shape, size or colour the photographs don't show) gives nothing firm until the owner says it describes this one.
- **A photograph** gives appearance only (principle 2): a `pattern` or `finish` spec, and at most a generic material. A photograph may suggest a craft, but the owner names it.
- **Materials.** A generic key (`metal`, `plant_fibre`, `textile`, `wood`, `clay`, `paper`, `ceramic`, `beads`, `paint`) lets no claim word into the copy, so it may rest on a photograph; the store shows it plainly, as "metal", never a guess such as "brass alloy". A specific key (`brass`, `bell_metal`, `copper`, `sabai_grass`, `bamboo`, `cane`, `jute`, `cotton`, `tussar_silk`, `mulberry_silk`, `wool`, `papier_mache`) lets its own word into the copy, so it needs a record or the owner.
- **The making method** never comes from a photograph or from the craft: Dokra is often cast by the lost-wax process, but only a record or the owner says this piece was.
- **The place** never comes from a photograph or from the craft either: `CRAFTS` and the craft's page name Bankura as a home of Dokra, but only a record or the owner says this piece comes from there (principle 4).
- **Supplier figures.** The selling price and the stock at the warehouse are the owner's answers. A price or quantity in a supplier's note or invoice is what the shop pays or can order, never the piece's price or stock. A supplier's product code is never a store SKU either.

## Entering a piece in Admin

The aim: a `PATT-FAN-001`-shaped piece entered on a phone in under 10 minutes.

### Before the product form

- **A new item type.** The form's Type box lists only existing types; the seed makes the store's own, such as Saree (`SAR`), Tray (`TRY`) and Hand fan (`FAN`). Create a new one first under Settings, Product Types, Create, with its name, such as Lamp. On the type's page, add two rows in its Metadata section: key `v` with value `1`, and key `sku_code` with exactly three upper-case letters, such as `LMP`. A lower-case `lmp` or a code with a digit is not accepted, and the piece stays hidden with "The item type Lamp has no three-letter SKU code in its metadata". A third row is optional: key `plural` with the type's plural, such as `lamps`, at most 60 characters. A listing of that one type then counts "9 lamps"; without the row it counts pieces, and nothing is hidden.
- **A new arrival batch.** The form's Collection box lists only existing collections. Create one under Products, Collections, Create. Its Metadata holds `v` = `1`, `arrived_on` as a date (`2026-09-25`) and an optional `note` of at most 120 characters. A piece in a batch carries an "Arrived" badge with the batch's day on its card for 21 days, and the home's plate shows the newest batch. A piece with no batch is still shown, with the warning "No arrival batch". Metadata that breaks these rules gets the warning "The arrival batch's day is malformed (ArrivalBatchV1)", and the store treats the piece as having no batch.
- **The categories.** The seed makes the four categories: Textiles, Home and living, Jewellery and Art. On a database the seed hasn't run on, add any that is missing under Products, Categories, with Status Active and Visibility Public. The gate counts only a category a shopper can browse: active and not internal.

### Medusa's product form

1. **Products, Create.** The form has three tabs.
   - **Details:**
     - **Title:** descriptor, craft and item type, for example "Fish-motif Pattachitra hand fan".
     - **Subtitle:** optional; a piece without one gets a warning.
     - **Handle:** type it in lower-case a to z, digits and single hyphens, such as `papier-mache-chhau-mask` (see Identifiers). A re-entered live product keeps its live handle.
     - **Description:** this piece and what the buyer receives, in the words of "Copy and voice" below.
     - **Media:** leave it empty, and add the photographs on the product's page after saving. The Create form gives no sign while photographs upload, and when the backend refuses one it creates the piece without any of them (ADR 0115).
     - **"Yes, this is a product with variants":** leave it unticked, and Medusa creates one default variant. Tick it only for a piece sold in several sizes or colours, never for a one-of-a-kind piece.
   - **Organize:**
     - **Type:** the item type, what the piece is as an object: saree, cushion cover, necklace, hand fan.
     - **Collection:** the arrival batch.
     - **Categories:** at least one of Textiles, Home and living, Jewellery or Art.
     - **Shipping profile:** the store's one profile, "Default Shipping Profile".
     - **Sales channels:** ArtisanKatha Storefront.
   - **Variants:** the price in whole rupees, "Managed inventory" on and "Allow backorder" off. Leave the SKU empty: the facts form suggests it.
2. **Save as draft**, then finish on the product's page:
   - **Media:** add the photographs, main image first (see Photographs). The Media editor waits for the upload, and a refused file shows its sentence and saves nothing.
   - **Attributes, Edit Attributes:** the HS code (HSN) only. Leave its weight and dimensions empty: the gate reads the variant's.
   - **Each variant, Edit Variant:** weight in grams, and length, width and height in centimetres. These are the parcel's measurements. Leave its HS code empty: the gate reads the one in Attributes.
   - **Variants, Edit stock levels:** a stock level at the warehouse for every variant, at most 1 in total across all locations for a one-of-a-kind piece. A made-to-order piece needs one too: give it the number of orders the studio can take.

The HSN code follows what the piece is and what it is made of: a painted wooden tray is wooden tableware (4419), not basketwork (4602). The owner chooses it.

### The Listing details widget

The **Listing details** section of the product page shows the readiness panel at the top, then the saved facts, one row each, with "-" for a fact not saved yet. The panel gives the heading, any suggested SKU, then the blockers and the warnings in the gate's words, with a claim word marked. The route works it out on every read and save, not while you type. Choose **Edit** to open the facts form, "Edit listing details", in a drawer. Its sections run in the order below, and each gives the `product_details` field names the intake skill uses in its drafts. The form shows each key in words (`one_of_a_kind` reads "One of a kind") and each craft by its name. **Save** closes the drawer with "Listing details saved"; closing a form that holds changes asks first.

**Craft** (`craft_key`). Choose one of the five crafts by name: Kantha, Dokra, Sabai, Pattachitra or Chhau mask making. The draft gives the craft's handle (`kantha`, `dokra`, `sabai`, `pattachitra`, `chhau-mask-making`). If no craft fits, leave Craft unset and save the rest; the piece stays hidden until the craft joins `CRAFTS` (principle 5).

**Origin** (`state_code`, `district`, `cluster`). Choose the state by its name. Type the district this piece comes from, never the craft's usual one (principle 4), and the village or cluster in it if the owner knows it, up to 80 characters each. The draft gives the state's code, such as `in-wb` for West Bengal. The piece's page states the place under its name: "Kantha, a craft of Birbhum, West Bengal.", or "Kantha from Nanoor, Birbhum, West Bengal." with a cluster.

**What's included** (`whats_included`). Choose **Add an item** for each thing the buyer receives: its quantity, the item, and a note if the item needs one. Choose **Add something not included** for each thing notably not included. Examples: 1 "saree" and 1 "blouse piece" with the note "unstitched", with "petticoat" not included; 1 "hand fan", with "stand" not included. Several physical pieces sold as one are one listing, with the count stated here. Each list takes 20 rows, an item 120 characters and a note 200.

**Assorted design** (`is_assorted`, `assorted_note`). Turn it on when the photographs show a range and the buyer receives one piece chosen by us, and say so plainly in the note, up to 300 characters: "You receive one fan; the motif varies." An assorted piece needs its note and cannot be one of a kind.

**Stock and dispatch** (`stock_nature`, `dispatch_days_min`, `dispatch_days_max`). Choose the stock nature, then fill "Dispatch days, at least" and "Dispatch days, at most", from 0 to 365, with at least no more than at most. The form says what to fix before it saves. A piece in stock says it leaves within its days at most.

- `one_of_a_kind`: exactly one physical object, so the buyer receives the one in the photographs.
- `small_batch`: a handful of near-identical objects. The store captions its photographs "These photos show the batch. Yours is one of its near-identical pieces."
- `made_to_order`: made after the order. It needs both dispatch-day numbers. Saving turns cash on delivery and returns off, and the form shows both off, with "A piece made to order can't take cash on delivery or be returned."
- A stock nature of the store's own, added under Settings, Listing values, behaves as one of these three, and its words start the small text after the stock line.

**Cash on delivery and returns** (`cod_eligible`, `returnable`). Both are on by default; the two switches turn them off for one piece.

**Making** (`making_method`, `loom_type`). The method is one of `hand_block_printed`, `handwoven`, `hand_embroidered`, `hand_painted`, `lost_wax_cast`, `hand_plaited`, `hand_carved`, `wheel_thrown` or `other`. Left blank, no method is stated: no blocker and no warning, but no hand-process word may appear in the copy. A handwoven piece needs its loom type: `pit`, `frame`, `jacquard_handloom` or `unknown`; the form asks for it only then, and the schema clears it for any other method. `other` says nothing about the hand, so it supports no hand-process claim.

**Materials** (`materials`). Tick each key; at least one is required. See "Records, photographs and supplier figures" for the generic and specific keys. There is no `terracotta` key, because the word is used as a colour name: record a terracotta piece as `clay`. A material the list lacks, such as palm leaf: the operator adds it in Admin under Settings, Listing values, with a claim word ticked only if the material is that. Until then record the nearest generic key.

**Specs** (`specs`). Choose **Add a spec** for each row: a key, a value of up to 60 characters and a unit of up to 12.

- The keys are `length`, `width`, `height`, `diameter`, `weight`, `saree_length`, `blouse_piece`, `closure`, `finish`, `pattern`, `fibre_count` and `dye`.
- At least one size row with its unit is required: `length`, `width`, `height`, `diameter` or `saree_length`, such as length 30 cm.
- A `dye` row is what allows "natural dye" or "vegetable dye" in copy.
- The piece's page lists six facts at most: the material, the making method and the loom, then the specs in their order. Put the specs a shopper needs first.
- These are the piece's own measurements; the variant's weight and dimensions are the parcel's.

**Care** (`care_text`). Write care as the supplier or the owner gave it, up to 1,000 characters, and only when it applies to this piece (principle 7).

**GST** (`gst_rate_class`). Choose the class the piece is taxed at; it starts blank. The owner chooses it, like the HSN code. A GST percentage in a record does not settle it, since 5% and 18% each fit two classes.

- `flat_3`: 3%, for imitation jewellery.
- `flat_5`: 5%.
- `apparel_threshold`: for clothing and made-up textiles, such as a bedspread: 5% up to ₹2,625 a piece after any discount, and 18% above. A saree under a fabric HSN (5208) is `flat_5` at any price.
- `flat_18`: 18%.

**Photographs** (`image_notes`, one note per photograph, keyed by `image_id`). The form lists the product's photographs as Photo 1, Photo 2 and so on, in Admin's media order ("Add the photographs in the product's Media section first" when there are none). For each:

- **Alt text** (`alt`): what the photograph shows, in plain words, up to 300 characters. Every photograph needs it, and the claim words read it.
- **Shot** (`shot_type`): `hero` (the main image), `full` (the whole piece), `detail` (a close-up), `scale` (beside a hand or a known object), `reverse` (the back), `label` (a tag, mark or signature) or `context` (in use). The first photograph starts as `hero` and the rest as `full`. A piece with no detail or scale photograph gets a warning.
- **Source** (`source`): `operator_photo` (the owner's or operator's own, where every note starts), `supplier_photo` or `third_party`.
- **Shows the actual piece** (`is_actual_piece`): tick it when the buyer receives the very object photographed. It starts unticked.
- **Licence** (`licence`), **credit** (`credit`) and **licence requires attribution** (`requires_attribution`): see "Photographs and image provenance".

**SKU.** Once the craft is saved and the item type has its SKU code, the form puts the suggested `<CRAFT>-<TYPE>-<NNN>` in the SKU field of each variant that needs one, with "Suggested: PATT-FAN-008. Saving writes it." under it. On a new piece, save once to set the craft, then choose **Edit** again and save to write the SKU. For a re-entered live product, type its live SKU in the field instead, on any save. See Identifiers.

**Publishing.** When the panel's heading reads "Ready to publish", open the product's own **Edit**, set **Status** to **Published** and save. The heading then reads "Live on the store".

## Claims

The claim words are read in the title, the subtitle, the description and every photograph's alt text. A claim word without the fact behind it is a blocker that names the word: The description says "Handmade", which needs a hand making method.

**Matching.**

- Words are matched whole, whatever their case, with accents and the dots of abbreviations ignored: "Papier-mâché" reads "papier mache" and "G.I." reads "GI".
- The rules match an explicit list of forms, never a bare prefix, so "gift", "Giridih", "rarely" and "a basket with handles" pass.
- The words of one form may be joined by spaces or hyphens ("hand-made", "hand made"), but a full stop or comma between them breaks the claim: "one hand. Made to hold spices" passes.
- The longest form at a position wins, and each claim word is reported once per text.

| Words (with the spellings listed in `claims.ts`)                                                                                                                                                                                                     | Allowed only when                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| handmade, hand made, handcrafted, hand crafted, made by hand                                                                                                                                                                                         | The making method is a hand method: any method except `other`, and not blank                                                                              |
| handloom, hand loom, handloomed, hand loomed, handwoven, hand woven                                                                                                                                                                                  | The making method is `handwoven`, with a loom type. The loom vocabulary has no powerloom (Handloom Reservation Act)                                       |
| hand-painted, handpainted, painted by hand                                                                                                                                                                                                           | `hand_painted`                                                                                                                                            |
| hand block printed, handblock printed, hand block print, block printed by hand                                                                                                                                                                       | `hand_block_printed`                                                                                                                                      |
| hand embroidered, hand embroidery, embroidered by hand, hand-stitched                                                                                                                                                                                | `hand_embroidered`                                                                                                                                        |
| lost-wax, cire perdue                                                                                                                                                                                                                                | `lost_wax_cast`                                                                                                                                           |
| hand-carved, handcarved, carved by hand; hand-plaited, plaited by hand; wheel-thrown, hand-thrown                                                                                                                                                    | `hand_carved`; `hand_plaited`; `wheel_thrown`                                                                                                             |
| GI, GI tag, GI-tagged, geographical indication, Silk Mark, silkmark, India Handloom Brand, handloom mark, Craftmark, craft mark, certified, certificate, certification                                                                               | Never: GI (GI Act s.22) and every other certification need a certification with its number, a fact no piece can record yet. Say "Dokra-style", or nothing |
| natural dye, natural dyes, natural-dyed, naturally dyed, vegetable dye, vegetable dyes, vegetable-dyed, azo-free                                                                                                                                     | A `dye` spec                                                                                                                                              |
| silk, pure silk, 100% silk                                                                                                                                                                                                                           | `tussar_silk` or `mulberry_silk`                                                                                                                          |
| tussar, tasar (with or without "silk"); mulberry silk; cotton, pure cotton, 100% cotton; wool, woollen, woolen, pure wool, 100% wool; jute; brass, pure brass, solid brass; bell metal; copper, pure copper; sabai grass; bamboo; cane; papier-mâché | That specific material key. "Sabai" alone is the craft's name and passes                                                                                  |
| sterling silver, pure silver, 925 silver                                                                                                                                                                                                             | Never, until the vocabulary has a silver key                                                                                                              |
| antique, vintage, heirloom, heirloom-grade                                                                                                                                                                                                           | Never                                                                                                                                                     |
| sustainable, sustainably, eco, eco-friendly, ecofriendly, environment-friendly, environmentally friendly, organic, ethical, ethically, zero waste, carbon neutral                                                                                    | Never                                                                                                                                                     |
| food-safe, foodsafe, food grade                                                                                                                                                                                                                      | Never. See "Copy and voice" for the decorative-use sentence                                                                                               |
| authentic, exclusive, exclusively, rare, limited edition                                                                                                                                                                                             | Never in product copy                                                                                                                                     |
| UNESCO, award-winning, award winner, national awardee, national award                                                                                                                                                                                | Never in product copy                                                                                                                                     |

**Appearance is not composition.** A photograph shows how a piece looks, so a material word describing a look is no claim. A material word reads as a look when the next word is one of: like, toned, tone, coloured, colored, colour, color, pattern, patterned, motif, motifs, effect, look, finish, finished.

| Passes                     | Fails without the material filled in |
| -------------------------- | ------------------------------------ |
| "bamboo-like stems"        | "Green Bird & Bamboo Saree"          |
| "a copper-coloured border" | "a copper border"                    |
| "Bamboo Motif Saree"       | "a brass lamp"                       |
| "a brass finish"           |                                      |

When a title names a motif after a material, put "motif" or "pattern" after it.

**What a photograph shows is not a hand-process claim.** "Embroidered with small birds" and "printed with a floral border" pass; "hand embroidered" needs the method `hand_embroidered`.

If the panel flags a word you meant as a look or a name, rephrase it. `claims.fixtures.ts` holds the must-pass and must-fail phrases the unit tests run.

## The publish gate

The publish gate gives every piece a readiness verdict. The Listing details section shows it, and the store applies it every time it reads the catalogue:

| Heading                             | When                          |
| ----------------------------------- | ----------------------------- |
| Live on the store                   | Published, and no blocker     |
| Ready to publish                    | Not published, and no blocker |
| Not ready to publish                | Not published, with blockers  |
| Published but hidden from the store | Published, with blockers      |

A published piece with any blocker disappears from the store (the listings, search and its own page) and comes back as soon as every blocker clears. Admin never refuses the save, whether the piece was published in the form, by a script or by an import.

### Blockers

The panel's sentences, as `publishable.ts` writes them, in the gate's groups. "…" stands for what the panel fills in: a variant by its SKU (or by its Medusa id while it has none), a count, a handle or a claim word. A sentence about a photograph does not say which one, so check each in the form's Photographs section.

- **The facts:**
  - "The listing details have not been entered". The other facts' sentences show once they are.
  - "The saved listing details no longer match the current vocabularies: …". Choose **Edit**, enter every fact again (from the draft, if there is one) and save.
  - "The craft is not set".
  - "What's included has no item"; "An assorted design needs its note".
  - "The stock nature is not set"; "A one-of-a-kind piece cannot be an assorted design"; "A one-of-a-kind piece has … variants; it needs exactly one"; "A one-of-a-kind piece has … in stock; it can have at most 1".
  - "A made-to-order piece needs dispatch days"; "A made-to-order piece cannot be cash on delivery"; "A made-to-order piece is not returnable".
  - "The state is not set"; "The district is not set".
  - "No material is recorded"; "No size is recorded with its unit".
  - "A photograph has no alt text".
  - "The GST rate class is not set".
  - "A handwoven piece needs its loom type".
- **The claim words:** "The title says "…", which …", and the same for the subtitle, the description and "The alt text of a photograph". Without facts, every claim word is reported.
- **Medusa's record:**
  - "The item type is not set"; "The item type … has no three-letter SKU code in its metadata".
  - "The piece is in no active category".
  - "The piece has no photograph".
  - "The piece has no handle"; "The handle is longer than 100 characters"; "The handle … does not follow lower-case a to z, digits and single hyphens", with "; retype it as …" when removing the accents alone mends it.
  - "The piece has no variant".
  - "Variant … has no SKU"; "The SKU … does not follow <CRAFT>-<TYPE>-<NNN>, as in KANTHA-SAR-001"; "The SKU … does not start with …, the piece's craft and item type".
  - "Variant … has no INR price"; "Variant … is not priced in whole rupees".
  - "Variant … has no weight or dimensions".
  - "The HSN code is not set".
  - "The piece is not in the storefront sales channel".
  - "The piece has no shipping profile".
- **The stock:**
  - "The store has no warehouse: run setup-store". Ask the developer to run it.
  - "Variant … has no stock level at the warehouse".
  - "Variant … does not manage inventory"; "Variant … allows backorders".

### Warnings

Warnings never block:

- "Fewer than three photographs".
- "No detail or scale photograph".
- "No subtitle".
- "No arrival batch", or "The arrival batch's day is malformed (ArrivalBatchV1)" (see "A new arrival batch").
- "A third-party photograph has no licence".

The two photograph-note warnings read only the notes of the photographs now in Media. A note stays saved after its photograph is removed, and counts for nothing: a removed detail or scale photograph does not silence its warning, and a removed third-party photograph raises no licence warning.

## Identifiers

- **SKU:** `<CRAFT>-<TYPE>-<NNN>`, as `sku.ts` checks it.
  - `CRAFT` is the craft's `sku_code` in `CRAFTS`: `KANTHA`, `DOKRA`, `SABAI`, `PATT` or `CHHAU`.
  - `TYPE` is the item type's three-letter `sku_code`.
  - `NNN` is three digits. The form suggests 001 to 999 (none past 999); a typed `000` also passes.
  - Examples: `PATT-FAN-001`, `DOKRA-JWL-001`, `KANTHA-SAR-001`.
  - Each variant has its own number. The form suggests one past the highest SKU with the same prefix, so after `PATT-FAN-007` it suggests `PATT-FAN-008`, and a suggestion never collides with a SKU typed earlier.
  - For a re-entered live product, type its live SKU. It must keep the rule and the prefix, and a SKU already taken is refused: "That SKU is already in use. Take the suggested SKU or type another."
- **Handles:** only lower-case a to z, digits and single hyphens, at most 100 characters, as `SLUG_PATTERN` and `HANDLE_MAX` in `slug.ts` check them: `papier-mache-chhau-mask`.
  - Medusa makes one from the title when the Handle box is empty, but it keeps accented and non-Latin letters: "Papier-mâché Chhau mask" becomes `papier-mâché-chhau-mask`.
  - The store's product page refuses such a handle, so the gate blocks it: the piece reads "Published but hidden from the store" with "The handle papier-mâché-chhau-mask does not follow lower-case a to z, digits and single hyphens; retype it as papier-mache-chhau-mask" until the handle is retyped in the product form. The handle to retype is offered only when removing the accents alone mends it.
  - Type the handle yourself, or look at it after saving and retype it without accents.
  - A re-entered live product keeps its live handle, as long as it keeps this rule.

## Photographs and image provenance

**What to photograph.** Real photographs in daylight, up to 12, each with its alt text. Photograph the very piece the buyer receives when you can; for an assorted design or a small batch, photograph the range or a near-identical piece, and leave "Shows the actual piece" unticked. Never use AI-generated or stock images.

**Gallery order.** The store orders a piece's gallery by shot type, not by Admin's media order: `hero` first, then `full`, `detail`, `scale`, `reverse`, `label` and `context`, with Admin's order counting only among photographs of the same shot type. The first photograph of the gallery also leads the piece's card. To change the main image, change which photograph is `hero`; reordering the media in Admin does not change it.

**What the upload accepts.** The backend checks every file and writes it again before Medusa keeps it (ADR 0115):

- JPEG, PNG or WebP only. A HEIC photo is refused ("IMG_0412.HEIC is a HEIC photo. Set iPhone Camera Formats to Most Compatible, or share the photo as JPEG"); an AVIF photo, or anything else, is refused as "not a JPEG, PNG or WebP photo".
- The file's name must match what the photo really is: a JPEG ends in .jpg or .jpeg, a PNG in .png and a WebP in .webp. The upload reads the format from the file itself, so a WebP saved with a .jpg name is refused ("photo.jpg is a WebP but was sent as image/jpeg"). Export the photo again as JPEG, or rename it to its real format.
- The file's name becomes part of the photograph's address, in lower-case words joined by hyphens, so name a file after the piece.
- At most 10 MB a file, 8,000 px a side and 40 megapixels, and at most 12 files and 50 MB in one upload.
- Each photograph is stored upright and stripped of its EXIF, XMP, IPTC and colour-profile data, so no location data survives; a file that still carries GPS data after processing is refused.
- One failing file refuses the whole upload, and no file from it is stored.
- Add photographs in the product page's Media editor, which waits for the upload and shows a refusal's sentence, not in the Create form (see "Medusa's product form").

**Image provenance.** Record each photograph's source, licence, credit and whether the licence requires attribution in the form's Photographs section:

- **The owner's own photograph:** source `operator_photo`, licence "Owner's own photograph", no credit.
- **A supplier's photograph:** source `supplier_photo`, the supplier's terms as the licence, and a credit if the supplier asks for one.
- **A third party's photograph:** source `third_party`, the licence by name (for example "CC BY-SA 4.0") and the credit it requires. A third-party photograph with no licence is a warning: record its licence before publishing, or replace the photograph.

The store shows a credit after its photograph's caption, and only when "licence requires attribution" is ticked. Enter a credit only then, and tick the box with it. There is no image credits page, and no link to one.

## Copy and voice

- Be specific rather than lyrical: "Kantha-stitched cushion cover in cotton".
- Say only what a fact supports, and name no place (principle 4).
- While a fact is open, leave out the sentence that would state it (what's included, a use, a specific material). A generic material may be named as the store shows it ("metal"), even on a photograph.
- A fact the vocabularies have no key for, such as a vessel's capacity, goes in the description, or the operator adds a spec for it in Admin under Settings, Listing values.
- A painted or metal piece whose use is not known ends its description with exactly: "For decorative display only; food-contact and heat suitability are unverified."
- Write plain Indian English: colour, jewellery, metre; ₹ with Indian digit grouping (₹1,25,000).
- Say "piece" rather than "product".
- Use no pressure: no false urgency such as "Hurry, almost gone", and no "was" price that was never charged.
- Name no maker (principle 9).
- Write craft names in English letters in every field.
- Avoid Hinglish puns.

The storefront's own copy follows the same voice, and the store builds these rules in rather than the operator typing them:

- "Shopping bag" and "Add to bag", never cart.
- No false urgency, no confirm-shaming, no pre-ticked boxes and no drip pricing.

## Question bank

Ask only for what is missing and affects the listing. Ask the answerable questions together, and use what the records already give to shorten each one: if the length is known, ask for the width and height, not all three again. These are prompts, not claims about any piece's place, materials, making or use.

**Every piece.** Ask for each fact below that the records do not give; the field each fills is in brackets. A publish blocker needs every one of them except these, which are optional or only warn when missing: a new item type's plural; the village or cluster; what is not included; the dispatch days, unless the piece is made to order; the making method, unless the copy keeps a hand-process word; care; the arrival batch; which photograph is the main image; and each photograph's source, licence and credit.

- The craft (`craft_key`, named by the owner) and the item type (the product type, with its three-letter SKU code and, for a new type, its plural).
- The state and the district this very piece comes from (`state_code`, `district`), not the craft's usual district (principle 4), and its village or cluster if known (`cluster`).
- What's included (`whats_included`), and anything in the photographs that is not included.
- Whether the design is assorted (`is_assorted`); an assorted piece needs its note (`assorted_note`) and cannot be one of a kind.
- The stock nature (`stock_nature`), and the dispatch days (`dispatch_days_min`, `dispatch_days_max`).
- At least one material (`materials`) and at least one size with its unit (`specs`).
- The making method (`making_method`), and the loom (`loom_type`) for a handwoven piece.
- Care (`care_text`).
- The HSN code and the GST rate class (`gst_rate_class`).
- The selling price in whole rupees and the stock at the warehouse, from the owner (see "Supplier figures").
- The parcel's weight in grams, and its length, width and height in centimetres.
- The category and the arrival batch.
- Each photograph's alt text, and its source, licence and credit, and which one is the main image.

### Dokra and other metal objects

- What is the object, and what is the sellable unit: one figure, a pair, a set? (item type; `whats_included`)
- Which metal or alloy is it? (`materials`: `brass`, `bell_metal` or `copper` when a record or the owner names it, otherwise `metal`)
- Which finish? (`specs` `finish`; a photograph is enough)
- What are its height, width and depth, and does the height include the base? (`specs` `height`, `width`, `length`, in cm)
- How much does it weigh? (`specs` `weight`; the variant's weight is the packed parcel)
- Was it cast by the lost-wax process? (`making_method` `lost_wax_cast`)
- Is the use decorative, or is another use known? (description; never food-safe)
- What care does the supplier specify? (`care_text`)

### Sabai and other woven objects

- Is it a basket, a tray, a mat, a bag or another item? (item type)
- What is its diameter, or its length and width, and its height? (`specs`)
- Does it come with a lid, handles, a lining or several pieces? (`whats_included`)
- Which fibres and other materials is it made of? (`materials`: `sabai_grass`, `bamboo`, `cane` or `jute` when a record or the owner names them, otherwise `plant_fibre`)
- Is it hand plaited? (`making_method` `hand_plaited`)
- Which uses and which care apply? (description; `care_text`)

### Kantha and other textiles

- Is it a garment, a saree, a stole, a cover, a throw or an accessory? (item type)
- What is its fibre? (`materials`: `cotton`, `tussar_silk`, `mulberry_silk` or `wool` when a record or the owner names it, otherwise `textile`)
- What are the finished dimensions, and for a saree its length and blouse piece? (`specs` `length`, `width`, `saree_length`, `blouse_piece`)
- Are inserts, a lining, a blouse piece or other pieces included, and is anything notably not included? (`whats_included`)
- How was it made: hand embroidered, handwoven (on which loom) or hand block printed? (`making_method`; `loom_type` for handwoven)
- What dye was used, if a record or the owner says? (`specs` `dye`)
- What washing and colour care is supplied? (`care_text`)

### Pattachitra and other painted items, and Chhau masks

- Is it an artwork, or a painted object such as a fan, a box, a diary or a mask? (item type)
- What support and medium: cloth, paper, palm leaf, papier-mâché, clay; natural colours? (`materials`: `textile`, `paper`, `papier_mache`, `clay`, `paint`; palm leaf is not built in, so add it under Settings, Listing values, or record `plant_fibre` until it is; natural colours need a `dye` spec)
- What are the dimensions of the artwork or object? (`specs`)
- Is a frame, a stand or mounting hardware included? (`whats_included`)
- Is it painted by hand? (`making_method` `hand_painted`)
- Is the use decorative, or is another use known? (description; never food-safe)
- What care suits the support and the finish? (`care_text`)

### Any new craft or object

- Is the craft already in `CRAFTS`, under its name or another spelling of it? If not, keep drafting, with the craft as an open question for the owner (principle 5).
- Ask for the item type, the place, the pieces included, the materials, the relevant measurements, the care and the commerce facts, and ask only what the object's use or construction needs beyond them.
- Is the use decorative, or is another use known? (description; never food-safe)

When a folder holds different sizes or colours, establish which single piece it represents. The operator adds further variants in Medusa's own form, and never for a one-of-a-kind piece.

## The intake skill

The intake skill in `.claude/skills/artisan-product-intake/` writes `product-draft.md` in the piece's folder, in the layout of its `references/draft-format.md`. Each row names the field it fills: type each value into that field. The draft uses keys, and the form shows them in words. A draft is not a product, and the readiness panel has the last word.
