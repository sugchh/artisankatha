# The draft file

`product-draft.md` sits in the piece's folder, beside its photographs and records. It is the whole state of an intake: a later session resumes from it alone, and the user may edit it by hand. Keep every section and field name below, so each value maps to one field in Medusa's product form or the Listing details widget's facts form.

## Conventions

- **Value** holds exactly what the operator types or chooses. Controlled values are vocabulary keys (`packages/shared/src/vocab/index.ts`), `CRAFTS` handles (`packages/shared/src/vocab/crafts.ts`), state codes (`packages/shared/src/india.ts`) or GST rate classes (`packages/shared/src/gst.ts`); field names are the keys of `product_details` (`packages/shared/src/catalogue/details.ts`).
- **No source.** A value carries no note of where it came from, and the draft has no line of the owner's answers: once typed, a value is the owner's word (ADR 0112). The owner's answers go straight into their values, and what each record supplied goes under "Records read".
- **Unknown:** `(open)`. **A suggestion awaiting the owner**, or a value from a record that may not describe this piece: the value followed by `(open)`, such as `sabai (open)`. Each has a matching entry under "Open questions".
- **A field that does not apply** stays blank: `loom_type` for a piece that is not handwoven, `assorted_note` for a piece that is not assorted. A field with a default (`is_assorted` false, `cod_eligible` and `returnable` true, or both false for `made_to_order`) shows its default until the owner answers. A blank `making_method` states no method.
- **Multi-line cells** part their lines with `<br>`. In `whats_included.items` each line is `<quantity> × <item>`, with `; note: <note>` when the item needs one. In `materials` each line is one key, and in `specs` each line is `<key>: <value> <unit>`. An unknown line reads `key: (open)`, such as `height: (open)`.
- **Remarks** go only in "Product photographs" (a photograph's format check, a prop in the shot), "Records read", "Claims check" and "Open questions". A Value cell holds nothing else, and never keeps the layout's `<…>` placeholder text. A supplier's product code stays with its record under "Records read".
- **Photographs** lists the piece's own photographs in gallery order, main image first, up to 12. The number in the first column is the photograph's place in Admin's Media, the number the facts form gives it ("Photo 1"), when the media are added in that order. A file that is not JPEG, PNG or WebP, or whose name does not match its format, gets the open question "export as JPEG before upload".
- **Claims check** lists each claim word the check reported in the title, subtitle, description or alt text, with the fact that supports it or what replaced it; then each claim word in the records that was kept out of the copy, with what replaced it. It reads "None found" only when both lists are empty.
- **Open questions** are numbered, each naming the field it fills, and removed only when the answer is in the draft. **Blocking** holds the questions for facts the policy's question bank says a publish blocker needs, and any question a blocker still turns on (a claim word kept in the copy, a record that may not describe this piece). **Optional** holds the rest: the facts the bank calls optional or warning-only, and extras such as a known use or more photographs.

## Layout

The Listing details table runs in the facts form's order, and the form's Photographs section, which the Photographs table fills, comes before its SKU field.

```markdown
# <Title>

Status: incomplete | ready to enter
Folder: <absolute path>
Product photographs: <files, in gallery order>
Records read: <each note or document, one per line, with what it supplied>

## Medusa product form

| Field                      | Value                                            |
| -------------------------- | ------------------------------------------------ |
| Title                      |                                                  |
| Subtitle                   |                                                  |
| Handle                     |                                                  |
| Description                |                                                  |
| Item type                  | <product type, such as Hand fan>; SKU code <FAN> |
| New item type's plural     | <such as lamps; blank when the type exists>      |
| Category                   | <Textiles, Home and living, Jewellery or Art>    |
| Collection (arrival batch) |                                                  |
| Sales channel              | ArtisanKatha Storefront                          |
| Shipping profile           | Default Shipping Profile                         |
| Price                      | <whole rupees, such as ₹1,450>                   |
| Stock at the warehouse     | <count; at most 1 for one of a kind>             |
| HS code                    | <HSN>                                            |
| Parcel                     | weight <g>; length × width × height <cm>         |

## Listing details

| Field                                    | Value                                                           |
| ---------------------------------------- | --------------------------------------------------------------- |
| `craft_key`                              |                                                                 |
| `state_code`                             | <code, such as in-wb for West Bengal>                           |
| `district`                               |                                                                 |
| `cluster`                                | <village or cluster, if known>                                  |
| `whats_included.items`                   | <quantity> × <item>, one per line                               |
| `whats_included.excludes`                |                                                                 |
| `is_assorted`                            | true \| false                                                   |
| `assorted_note`                          |                                                                 |
| `stock_nature`                           | one_of_a_kind \| small_batch \| made_to_order                   |
| `dispatch_days_min`, `dispatch_days_max` |                                                                 |
| `cod_eligible`                           | true \| false                                                   |
| `returnable`                             | true \| false                                                   |
| `making_method`                          |                                                                 |
| `loom_type`                              |                                                                 |
| `materials`                              | one key per line                                                |
| `specs`                                  | <key: value unit>, one per line                                 |
| `care_text`                              |                                                                 |
| `gst_rate_class`                         | flat_3 \| flat_5 \| apparel_threshold \| flat_18                |
| SKU                                      | <CRAFT>-<TYPE>- (the form suggests the number), or the live SKU |

## Photographs

| #   | File | `alt` | `shot_type` | `is_actual_piece` | `source` | `licence` | `credit` | `requires_attribution` |
| --- | ---- | ----- | ----------- | ----------------- | -------- | --------- | -------- | ---------------------- |

## Claims check

<words reported, and what supports or replaced each; claim words kept out from the records>

## Open questions

### Blocking

1. <field>: <question>

### Optional

1. <field>: <question>
```

## Example

An excerpt of an incomplete draft; a saved draft keeps every section and row of the layout. Its facts are fictional:

```markdown
# Oval Sabai tray with handles

Status: incomplete
Folder: /Users/owner/intake/sabai-oval-tray
Product photographs: IMG_2041.jpg
Records read: supplier.pdf (page 1: sabai grass, hand plaiting, Jhargram in West Bengal, length 30 cm, width 20 or 28 cm, care, supplier code SP001)

## Listing details

| Field            | Value                                                          |
| ---------------- | -------------------------------------------------------------- |
| `craft_key`      | sabai (open)                                                   |
| `state_code`     | in-wb                                                          |
| `district`       | Jhargram                                                       |
| `cluster`        | (open)                                                         |
| `making_method`  | hand_plaited                                                   |
| `materials`      | sabai_grass                                                    |
| `specs`          | length: 30 cm<br>width: (open)<br>height: (open)               |
| `care_text`      | Wipe with a dry cloth; keep away from moisture and direct sun. |
| `gst_rate_class` | (open)                                                         |
| SKU              | SABAI- (open)                                                  |

## Open questions

### Blocking

1. `craft_key`: is this Sabai work? The photograph and the supplier's list suggest it.
2. Item type: an oval tray? Admin's seeded types include Tray, with the SKU code TRY.
3. Price and stock at the warehouse (supplier code SP001 is the supplier's, not a SKU).
4. HS code and `gst_rate_class`: which HSN code and which GST rate class does the tray take?

### Optional

1. `specs`: is the width 20 cm or 28 cm (the list is smudged), and what is the height? The length already gives the required size.
2. `cluster`: which village or cluster in Jhargram did it come from, if you know?
3. Collection (arrival batch): which batch did this tray arrive with, if any?
```
