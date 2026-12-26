---
name: ArtisanKatha
description: "An India-only craft store set like a village market stall: an unbleached cotton ground, one loud haldi that fills the action, kajal words, and every photograph in a khadi well."
colors:
  haldi: "#F2B035"
  haldi-press: "#E39B1B"
  neem: "#2F5D3A"
  rani: "#C7336A"
  cotton: "#FFFBF4"
  khadi: "#F4E9D6"
  jute: "#E4D5BC"
  sutli: "#8C7F70"
  dust: "#6B6157"
  kajal: "#221C16"
  haldi-soft: "#FCE7B8"
  neem-soft: "#E3ECDF"
  rani-soft: "#FBE3EA"
typography:
  display:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(2.25rem, max(1.942rem + 1.262vw, 0.904rem + 2.885vw), 3.5rem)"
    fontWeight: 700
    lineHeight: 1.0625
    letterSpacing: "-0.03em"
  h1:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(1.875rem, max(1.721rem + 0.631vw, 1.202rem + 1.442vw), 2.5rem)"
    fontWeight: 700
    lineHeight: 1.0909
    letterSpacing: "-0.02em"
  h2:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(1.5rem, max(1.423rem + 0.315vw, 1.01rem + 0.962vw), 1.875rem)"
    fontWeight: 700
    lineHeight: 1.1875
    letterSpacing: "-0.015em"
  h3:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(1.1875rem, max(1.149rem + 0.158vw, 0.942rem + 0.481vw), 1.375rem)"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  lead:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(1.0625rem, 1.024rem + 0.158vw, 1.125rem)"
    fontWeight: 500
    lineHeight: 1.5556
    letterSpacing: "normal"
  body:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5625
    letterSpacing: "normal"
  body-medium:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 500
    lineHeight: 1.5625
    letterSpacing: "normal"
  body-bold:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.5625
    letterSpacing: "normal"
  button:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "normal"
  small:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.4286
    letterSpacing: "normal"
  small-medium:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.4286
    letterSpacing: "normal"
  small-bold:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 700
    lineHeight: 1.4286
    letterSpacing: "normal"
  label:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 700
    lineHeight: 1.3333
    letterSpacing: "0.08em"
  label-nav:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.3333
    letterSpacing: "0.08em"
  price:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(1.25rem, max(1.173rem + 0.315vw, 1.067rem + 0.481vw), 1.5rem)"
    fontWeight: 700
    lineHeight: 1.1429
    letterSpacing: "normal"
    fontFeature: '"tnum"'
  price-line:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
    lineHeight: 1.5625
    letterSpacing: "normal"
    fontFeature: '"tnum"'
  price-card:
    fontFamily: "Bricolage Grotesque, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(1.0625rem, 1.024rem + 0.158vw, 1.125rem)"
    fontWeight: 700
    lineHeight: "1.5rem"
    letterSpacing: "normal"
    fontFeature: '"tnum"'
  chalk:
    fontFamily: "Kalam, cursive"
    fontSize: "clamp(1.25rem, 1.173rem + 0.315vw, 1.375rem)"
    fontWeight: 700
    lineHeight: 1.1818
    letterSpacing: "normal"
rounded:
  sm: "8px"
  thumb: "12px"
  md: "16px"
  tile: "20px"
  lg: "24px"
  pill: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "6": "24px"
  "8": "32px"
  "11": "44px"
  "12": "48px"
  "13": "52px"
  "14": "56px"
  "16": "64px"
  "24": "96px"
  section: "clamp(3rem, 2.629rem + 1.524vw, 4rem)"
components:
  button-primary:
    backgroundColor: "{colors.haldi}"
    textColor: "{colors.kajal}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "8px 24px"
    height: "{spacing.11}"
  button-primary-hover:
    backgroundColor: "{colors.haldi-press}"
    textColor: "{colors.kajal}"
  button-primary-large:
    backgroundColor: "{colors.haldi}"
    textColor: "{colors.kajal}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "8px 32px"
    height: "{spacing.13}"
  button-primary-disabled:
    backgroundColor: "{colors.khadi}"
    textColor: "{colors.dust}"
  button-neem:
    backgroundColor: "{colors.neem}"
    textColor: "{colors.cotton}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "8px 24px"
    height: "{spacing.11}"
  button-neem-hover:
    backgroundColor: "{colors.kajal}"
    textColor: "{colors.cotton}"
  button-outline:
    textColor: "{colors.kajal}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "8px 24px"
    height: "{spacing.11}"
  button-outline-hover:
    backgroundColor: "{colors.khadi}"
    textColor: "{colors.kajal}"
  button-outline-disabled:
    textColor: "{colors.dust}"
  button-ringed:
    textColor: "{colors.kajal}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "8px 24px"
    height: "{spacing.11}"
  button-ringed-hover:
    backgroundColor: "{colors.khadi}"
    textColor: "{colors.kajal}"
  button-link:
    textColor: "{colors.neem}"
    typography: "{typography.button}"
    rounded: "{rounded.pill}"
    padding: "8px 8px"
    height: "{spacing.11}"
  button-link-hover:
    textColor: "{colors.kajal}"
  button-icon:
    textColor: "{colors.kajal}"
    rounded: "{rounded.pill}"
    size: "{spacing.11}"
  badge-sold-out:
    backgroundColor: "{colors.cotton}"
    textColor: "{colors.kajal}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0px 8px"
    height: "{spacing.6}"
  badge-reserved:
    backgroundColor: "{colors.haldi-soft}"
    textColor: "{colors.kajal}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0px 8px"
    height: "{spacing.6}"
  badge-one-of-a-kind:
    backgroundColor: "{colors.neem-soft}"
    textColor: "{colors.neem}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0px 8px"
    height: "{spacing.6}"
  badge-assorted:
    backgroundColor: "{colors.cotton}"
    textColor: "{colors.kajal}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0px 8px"
    height: "{spacing.6}"
  badge-made-to-order:
    backgroundColor: "{colors.cotton}"
    textColor: "{colors.neem}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0px 8px"
    height: "{spacing.6}"
  badge-arrived:
    backgroundColor: "{colors.rani}"
    textColor: "{colors.cotton}"
    typography: "{typography.label}"
    rounded: "{rounded.sm}"
    padding: "0px 8px"
    height: "{spacing.6}"
  filter-pill:
    backgroundColor: "{colors.cotton}"
    textColor: "{colors.kajal}"
    typography: "{typography.body-medium}"
    rounded: "{rounded.pill}"
    padding: "0px 16px"
    height: "{spacing.11}"
  filter-pill-hover:
    backgroundColor: "{colors.khadi}"
    textColor: "{colors.kajal}"
  filter-pill-on:
    backgroundColor: "{colors.haldi-soft}"
    textColor: "{colors.kajal}"
    typography: "{typography.body-bold}"
  fact-tag:
    backgroundColor: "{colors.khadi}"
    textColor: "{colors.kajal}"
    typography: "{typography.small-medium}"
    rounded: "{rounded.sm}"
    padding: "0px 12px"
    height: "28px"
  input:
    backgroundColor: "{colors.cotton}"
    textColor: "{colors.kajal}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "8px 16px"
    height: "{spacing.13}"
  input-invalid:
    backgroundColor: "{colors.rani-soft}"
    textColor: "{colors.kajal}"
  input-disabled:
    backgroundColor: "{colors.khadi}"
    textColor: "{colors.dust}"
  field-label:
    textColor: "{colors.kajal}"
    typography: "{typography.small-bold}"
  field-help:
    textColor: "{colors.dust}"
    typography: "{typography.small}"
  field-error:
    textColor: "{colors.rani}"
    typography: "{typography.small-bold}"
  notice-success:
    backgroundColor: "{colors.neem-soft}"
    textColor: "{colors.neem}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "16px"
  notice-info:
    backgroundColor: "{colors.khadi}"
    textColor: "{colors.kajal}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "16px"
  notice-warning:
    backgroundColor: "{colors.haldi-soft}"
    textColor: "{colors.kajal}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "16px"
  notice-error:
    backgroundColor: "{colors.rani-soft}"
    textColor: "{colors.kajal}"
    typography: "{typography.body}"
    rounded: "{rounded.sm}"
    padding: "16px"
  piece-card-photo:
    backgroundColor: "{colors.khadi}"
    rounded: "{rounded.md}"
  piece-card-meta:
    textColor: "{colors.dust}"
    typography: "{typography.small}"
  piece-card-name:
    textColor: "{colors.kajal}"
    typography: "{typography.body-medium}"
  piece-card-price:
    textColor: "{colors.kajal}"
    typography: "{typography.price-card}"
  post-card-photo:
    backgroundColor: "{colors.khadi}"
    rounded: "{rounded.thumb}"
  post-card-date:
    textColor: "{colors.dust}"
    typography: "{typography.small}"
  post-card-title:
    textColor: "{colors.kajal}"
    typography: "{typography.h3}"
  post-card-summary:
    textColor: "{colors.dust}"
    typography: "{typography.body}"
  post-card-phone-photo:
    backgroundColor: "{colors.khadi}"
    rounded: "{rounded.thumb}"
    size: "96px"
  post-card-phone-title:
    textColor: "{colors.kajal}"
    typography: "{typography.body-bold}"
  panel:
    backgroundColor: "{colors.khadi}"
    textColor: "{colors.kajal}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "24px"
  price-page:
    textColor: "{colors.kajal}"
    typography: "{typography.price}"
  price-line:
    textColor: "{colors.kajal}"
    typography: "{typography.price-line}"
  price-note:
    textColor: "{colors.dust}"
    typography: "{typography.small}"
  announcement-bar:
    backgroundColor: "{colors.neem}"
    textColor: "{colors.cotton}"
    typography: "{typography.small-medium}"
    padding: "8px 0px"
    height: "40px"
  header:
    backgroundColor: "{colors.cotton}"
    textColor: "{colors.kajal}"
    typography: "{typography.body}"
  header-phone:
    backgroundColor: "{colors.cotton}"
    textColor: "{colors.kajal}"
    typography: "{typography.body}"
    height: "{spacing.14}"
  header-mark:
    backgroundColor: "{colors.haldi}"
    textColor: "{colors.kajal}"
    rounded: "{rounded.pill}"
    size: "44px"
  header-wordmark:
    textColor: "{colors.kajal}"
    typography: "{typography.h3}"
    fontWeight: 700
  header-search:
    backgroundColor: "{colors.cotton}"
    textColor: "{colors.kajal}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    padding: "0px 20px"
    height: "{spacing.13}"
  header-nav-link:
    textColor: "{colors.kajal}"
    typography: "{typography.label-nav}"
    height: "{spacing.11}"
  header-icon:
    textColor: "{colors.kajal}"
    rounded: "{rounded.pill}"
    size: "44px"
  header-bag-count:
    backgroundColor: "{colors.haldi}"
    textColor: "{colors.kajal}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "0px 4px"
    height: "20px"
  header-initial:
    backgroundColor: "{colors.neem}"
    textColor: "{colors.cotton}"
    typography: "{typography.body-bold}"
    rounded: "{rounded.pill}"
    size: "32px"
  header-account-tick:
    backgroundColor: "{colors.neem}"
    textColor: "{colors.cotton}"
    rounded: "{rounded.pill}"
    size: "20px"
  footer:
    backgroundColor: "{colors.khadi}"
    textColor: "{colors.kajal}"
    typography: "{typography.body}"
    padding: "64px 0px 40px"
  footer-heading:
    textColor: "{colors.dust}"
    typography: "{typography.label}"
  footer-sign-off:
    textColor: "{colors.neem}"
    typography: "{typography.chalk}"
  footer-legal:
    textColor: "{colors.dust}"
    typography: "{typography.small}"
  sheet-bottom:
    backgroundColor: "{colors.cotton}"
    textColor: "{colors.kajal}"
    rounded: "{rounded.lg}"
  sheet-right:
    backgroundColor: "{colors.cotton}"
    textColor: "{colors.kajal}"
    rounded: "{rounded.md}"
    width: "27.5rem"
  sheet-grabber:
    backgroundColor: "{colors.jute}"
    rounded: "{rounded.pill}"
    width: "40px"
    height: "5px"
  sheet-title:
    textColor: "{colors.kajal}"
    typography: "{typography.h3}"
  dialog:
    backgroundColor: "{colors.cotton}"
    textColor: "{colors.kajal}"
    rounded: "{rounded.lg}"
    padding: "32px"
    width: "32.5rem"
  dialog-title:
    textColor: "{colors.kajal}"
    typography: "{typography.h2}"
  toast:
    backgroundColor: "{colors.kajal}"
    textColor: "{colors.cotton}"
    typography: "{typography.body-medium}"
    rounded: "{rounded.thumb}"
    padding: "8px 8px 8px 16px"
    height: "{spacing.14}"
  pagination-current:
    backgroundColor: "{colors.kajal}"
    textColor: "{colors.cotton}"
    typography: "{typography.body-bold}"
    rounded: "{rounded.pill}"
    size: "{spacing.11}"
  pagination-link:
    backgroundColor: "{colors.cotton}"
    textColor: "{colors.kajal}"
    typography: "{typography.body-medium}"
    rounded: "{rounded.pill}"
    size: "{spacing.11}"
  pagination-link-hover:
    backgroundColor: "{colors.khadi}"
    textColor: "{colors.kajal}"
  page-loader:
    size: "72px"
  chalk-aside:
    textColor: "{colors.neem}"
    typography: "{typography.chalk}"
  sticker:
    backgroundColor: "{colors.haldi}"
    textColor: "{colors.kajal}"
    typography: "{typography.chalk}"
    rounded: "{rounded.pill}"
    padding: "8px 20px"
---

<!-- Brought from the old repo, artisankatha-labs, in lesson 38. There it was generated from docs/rebuild/05-theme-and-design-system/; here this file is the source of every value. -->

# Design System: ArtisanKatha

## Overview

**Creative North Star: "The Haat Stall"**

A haat is the village market, and the store is one stall in it at nine in the morning: an unbleached cotton dhurrie on the ground (`cotton`), jute sacks and khadi cloth, a heap of turmeric on a steel thali, the shade of a neem tree, a rani-pink garland, kohl on the shopkeeper's eyes. Every colour on the interface is something found there, and only one of them is loud. Haldi does the selling: it fills the one thing a person is meant to press in a view, the mark's disc and the one sticker, and it never writes. The photographs, each set in a khadi well with soft corners, carry every other colour the store sells.

The stall talks in two voices. Bricolage Grotesque says everything, from the shop sign to the small print: bold, tightly tracked headings, piece names, every price, the wordmark, body, navigation, buttons, forms and badges. Now and then a line is chalked on a slate in Kalam, a warm Hinglish aside, at most one in a page's body, never on a fact. A craft's own page names it in its Bengali script beside its English name, in the device's own face. Density is moderate: a calm twelve-column grid, rounded cards in khadi wells, five across on a wide listing, four beside its filters and two on a phone, everything starting on the content's left edge. Corners soften as things grow, and everything a person presses is a pill. The system is flat: grounds and a kajal scrim do the lifting, and the only shadow is one hard kajal offset under one tilted sticker. Motion is quick, then still, and only what a person starts moves. The theme is light only, by decision.

The stall's character is not spent on one big band; it is in a few loud things placed once a view, so each stays loud: the haldi pill that marks the action, the mark with its "क", the tilted sticker, the chalk line. The confirmed rejections are a soft drop shadow, a gradient, blur, true black and white, kraft-paper textures and folk-art ornament, an offset shadow on a button or a card, carousels that move by themselves, text or a badge on a photograph, and AI-generated or stock imagery.

**Source of truth.** This file is the only source of token values: its front matter gives each one, and `apps/storefront/src/app/theme.css` writes the same values, which `theme.test.ts` checks. A value changes here first, and in `theme.css` in the same pull request (ADR 0035). The old repo generated this file from its `docs/rebuild/05-theme-and-design-system/`, so an ADR-NNN, a "05 section" or the sidecar (`.impeccable/design.json`) below names a record of that repo. The owner's Paper file is the visual reference, never a source of values. Haat replaced the earlier Resist system on 2026-10-07 (owner decision 30, ADR-134). It governs the storefront only: Medusa Admin extensions use Medusa's own UI kit and are outside this system.

**Key Characteristics:**

- An unbleached cotton ground with khadi bands, panels and photo wells; the photographs carry the colour.
- Haldi fills the one action in a view, the mark and the sticker, with kajal words; it never writes.
- Neem for links, secondary actions and what is fine; rani for the arrival badge, the last-few dot and errors, and nothing else.
- Kajal for every word and icon; no true black and no white anywhere.
- Bricolage Grotesque for every word, from the shop sign to the small print; one Kalam chalk aside a page; no serif.
- Corners soften as things grow (8 to 24px); everything pressed is a pill.
- Flat, lifted by ground and scrim; one hard 3 by 4px kajal offset under the one sticker.
- Quick, then still: hover and press change colour only, overlays slide in from where they live.
- Light only, by decision.

## Colors

Eleven colours from a village market at nine in the morning, plus sutli for the edge of every control and one pressed step of haldi: thirteen values, with no white and no true black.

### Primary

- **Turmeric on a steel thali** (`haldi`, #F2B035): the one action, and the brand. The primary button (one a view), the mark's disc, the header's bag count badge while the bag holds pieces, the sticker, a checked checkbox, the icon discs of "How the stall works". A fill only: its words are always kajal (8.86:1), and it is never text, an icon or an edge on a light ground. It is also shadcn's `primary` and the payment window's theme colour, which the page hands over at checkout.
- **Turmeric, pressed** (`haldi-press`, #E39B1B): the hover and pressed fill of a haldi control. A state of haldi, not a role of its own; its kajal label holds 7.20:1.

### Secondary

- **Neem shade** (`neem`, #2F5D3A): what is fine, and where to go. The neem button's fill (with a cotton label, 7.41:1), links in running text, the in-stock and delivery lines, success words, the announcement bar, the chalk hand, and the header's initial disc and the account's tick, each with cotton on it.

### Tertiary

- **Garland pink** (`rani`, #C7336A): three things only. The arrival badge (cotton words, 4.95:1), the last-few dot beside a count, and errors: the message under a field, an invalid field's edge, the error summary's edge and icon. Rani text sits on cotton at 14px 700 or larger, and nowhere else.

### Neutral

- **Unbleached cotton** (`cotton`, #FFFBF4): the page ground. The header, every field's fill, drawers, sheets, dialogs, menus, the phone buy bar, the lightbox's controls, and the words on neem, rani and kajal fills. It stands in for white: the system has none.
- **Hand-spun khadi** (`khadi`, #F4E9D6): a flat band laid on the page. The footer, bands, the well behind every photograph but the lightbox's, the Shop by type rail's All types tile, the order summary and other panels, the hover wash on outline controls and menu rows, the `+91` cell, and information notices.
- **Jute sacking** (`jute`, #E4D5BC): hairlines and decoration. Hairlines between and around panels, the header's nav rule, a fact tag's edge, a bottom sheet's grabber, the timeline's dashed connector. Never text, and never the edge of a control, on a light ground; on the lightbox's kajal ground it writes the photograph's place and caption (11.67:1) and edges Close.
- **Jute twine** (`sutli`, #8C7F70): the edge of every control. Fields, the search field, checkboxes, radios and the quantity stepper; unselected filter and outline pills, the sort trigger, ringed icon buttons, page numbers and disabled controls; 3.78:1 on cotton and 3.24:1 on khadi, so every control is always found, past what WCAG asks of a pill whose words name it. Also the scrollbar's thumb, and the phone pager's dots in the gallery and the lightbox, each the only mark of its button.
- **Road dust** (`dust`, #6B6157): secondary words. Craft and district on cards, notes, help text, placeholders, meta, footer headings, breadcrumbs, the legal row, the muted price of a sold piece, a disabled label. It passes 4.5:1 on every ground it meets (5.86:1 on cotton, 5.03:1 on khadi).
- **Lamp-black kohl** (`kajal`, #221C16): every word and icon (16.34:1 on cotton), the focus line, the sticker's offset, the edge of a selected pill, the outline button and the marked type's ring; the ground of the toast, the skip link and the current page number; the scrim at 42 percent and the lightbox's ground. It stands in for true black.

### Washes

- **Turmeric water** (`haldi-soft`, #FCE7B8): what a person chose, and a heads-up. The selected filter pill and sort row, the shopper's term in a search's heading, the free-delivery band while it names what is left, the hold bar, warning notices and the pause notice, a delivery answer without cash on delivery, text selection, and the focus halo. The toast's Undo is the one place it is text, on kajal.
- **Neem leaves in water** (`neem-soft`, #E3ECDF): it worked. A passed delivery check, the free-delivery band once delivery is free, an order placed, success notices, the "One of a kind" badge and fact tag.
- **A pink garland's shadow** (`rani-soft`, #FBE3EA): fix this. The ground of an invalid field, of an error notice and of a delivery answer that cannot reach the PIN, and the failure icon on the kajal toast.

### Named Rules

**The Haldi Fills Rule.** Haldi fills; it never writes. The words on haldi are always kajal, and haldi is never text, an icon or a line on a light ground (1.84:1 on cotton).

**The One Haldi Rule.** One haldi button a view. About alone has two, by the owner's choice (ADR 0175): one under its opening's words and one at its end, both to the newest pieces. With its photographs the two take 900px of the page or more, so a laptop's or a phone's screen shows one at a time. A window taller than that can show both, and so can one of 770px before the page has photographs. The bag's count badge and the mark are the brand and the sticker is a label, so none of them competes; every other action in the view is neem, an outline or a link, and a grid of tiles is one link a tile, never a row of haldi buttons.

**The Rani For Three Rule.** Rani marks the arrival badge, the last-few dot and errors. A pause, a heads-up, "New in", a chalk aside or a price is never rani, and rani text never sits on khadi, rani-soft or haldi-soft (each below 4.5:1).

**The Kohl Not Black Rule.** Kajal stands in for black and cotton for white. Neither true black nor white appears anywhere, and a white drawn on a board is built as cotton.

**The Contract Rule.** The pairs in 05 section 2.2 are the whole colour contract: a foreground and ground pair not in that table is not allowed. Washes say their state in words and an icon too, never by colour alone, and links in running text are always underlined, because hue alone never carries the difference.

**The Browser Surfaces Rule.** Nothing the browser draws keeps its default: text selection is kajal on haldi-soft, the caret is kajal, native controls take haldi as their accent colour, scrollbars are a sutli thumb on a cotton track, the mark that clears a search field is a 20px dust cross, links in running text are neem at 700, underlined 1px at a 4px offset, and the focus ring is the 2px kajal line with its haldi-soft halo (05 section 6.1).

## Typography

**Display and Body Font:** Bricolage Grotesque (with Segoe UI, system-ui, sans-serif)
**Chalk Font:** Kalam (with cursive)

**Character:** Bricolage Grotesque is a grotesque with character in its counters, one variable file cut to 400 to 700, carrying the rupee sign and tabular figures; it sets every word, its headings bold and tightly tracked, so the shop sign and the small print are one voice. Kalam 700 is a hand that reads as written, kept for one aside a page. No web font carries a native script: a craft's own page names it in Bengali beside its English name, in dust, drawn by the device's own face (owner decision 31).

### Hierarchy

- **Display** (Bricolage 700; 36px on a phone, 44px at 1,024px, 56px at 1,440px; line height 1.0625, tracking -0.03em): the plate's headline, About's title, the confirmation's title, the not-found page's title. At most one a page.
- **H1** (Bricolage 700; 30, 34 and 40px; line height 1.0909, tracking -0.02em): page titles: a craft, a listing, a piece's name, the bag, checkout, Help, a policy.
- **H2** (Bricolage 700; 24, 26 and 30px; line height 1.1875, tracking -0.015em): section titles, a craft tile's name below 640px (H3 from 640px), empty-state headings, dialog titles.
- **H3** (Bricolage 600; 19, 20 and 22px; line height 1.25, tracking -0.01em): `h3`, drawer and sheet titles, panel headings; the wordmark at 700.
- **Lead** (Bricolage 500, 17px on a phone and 18px from 1,024px, 28px line): a page's one introductory sentence, the craft passage's summary, an FAQ question; a subtotal at 700 with tabular figures.
- **Body** (Bricolage 400, 16px, 25px line): interface text, field values, footer links. A card's piece name at 500; buttons, links and emphasis at 700, a button's label on a compact 20px line.
- **Small** (Bricolage 400, 14px, 20px line): notes, help text, captions, the craft and district line, breadcrumbs, the legal row, the announcement (at 500). Field labels, stock counts and error messages at 700.
- **Label** (Bricolage 700, 12px, 16px line, tracking 0.08em, capitals): the one capitals style. Badges, footer headings and facet group headings; the header's nav labels at 600.
- **Price** (Bricolage 700; 20, 22 and 24px; line height 1.1429, tabular figures): a piece's price on its page and an order's total. Smaller amounts step down the roles: a subtotal, the buy bar's total and a piece card's price at Lead 700 (the card's on a compact 24px line), a bag line's and a summary line's price at Body 700, all with tabular figures.
- **Chalk** (Kalam 700, 20px on a phone and 22px from 1,024px, line height 1.1818): the chalk aside and the footer's sign-off, in neem.

Each growing size ramps through its phone, 1,024px and 1,440px sizes: one line to 1,024px and a steeper one after it, joined by `max()` inside a clamp.

### Named Rules

**The One Capitals Rule.** Sentence case everywhere. The Label role (12px capitals tracked 0.08em) is the only exception, and its copy is still typed in sentence case and capitalised by the style, so a screen reader reads words, not letters. It never sits above a heading as a kicker or eyebrow.

**The Rupee Rule.** Every amount is the one price element: Bricolage 700 with tabular figures, the rupee sign, Indian grouping, no paise unless the amount has them (₹4,912.63), and no space after the sign (₹750, ₹13,100, ₹1,25,000). A zero is written "Free". The one amount below zero is an amount taken off, a discount or a refund, written with the minus sign U+2212 before the rupee sign (−₹100). A tax document sets its amounts at its one weight, 400, still in tabular figures, and gives every amount its paise (₹2,398.00), so a column lines up on its decimal point.

**The Chalk Is Warmth Rule.** At most one Kalam aside in a page's body, plus the footer's "Phir milenge!", each from a closed list and marked `lang="hi-Latn"`. About's greeting alone is the operator's to type, in Latin letters and any language, so it carries no language mark (ADR 0175). The page reads the same without it. Chalk is never a button, a price, a fact, an error, legal text or an email, and it never carries a name or a count.

Further rules from 05 section 3.6: every role sets its own line height, because Bricolage's vertical metrics are its own (`line-height: normal` is never used); prose blocks are held to the measure (40rem, 640px, about 70 characters at 16/25), never the full content width; headings balance and paragraphs wrap pretty; the only tracking is the headings' negative tracking, the capitals' 0.08em, and 0.06em on digit fields such as a PIN code or a mobile number; nothing is smaller than 12px and only capitals are that small, running text is 14px or larger, and inputs are 16px so phones never zoom; no italic is loaded, and emphasis is Bricolage 700; the four heading roles are fluid between 390 and 1,440px wide; dates are written as people say them, ranges with "to", never a dash; a piece's name is never clamped or truncated.

## Layout

Everything is left-aligned to the content's edge: headings, body, prices and photographs start on the same line, and a card's text sits 12px under its photograph. Only a few things are centred: the announcement bar's sentences and the pause notice, the desktop nav row, a label inside its button and an icon inside its icon button, the "or" between two ways to sign in, the label under a rail tile, the lightbox's dots and caption, the pagination row, and the error page's one stack. Amounts are right-aligned in tabular figures in bag lines, the order summary and the buy bar.

One grid under the stall, drawn at four widths; tablet is a state of the same pages, not a layout of its own. Below 768px: 4 columns, 20px margins, 12px gutters, two cards across, and three from 640px, 20px apart. From 768px: 6 columns, 32px margins, 20px gutters, three cards across. From 1,024px: 12 columns, 40px margins, 24px gutters, five cards across on a listing and in every row of pieces (ADRs 0176 and 0181), the gallery in 6 columns and the buy column in the other 6, in view while the gallery and the piece's record under it scroll. From 1,440px: 12 columns, 64px margins, 24px gutters, the content held to the page container (82rem, 1,312px) and centred, the cards as many across, but four on a listing with the facet panel beside it. Listing rows are 24px apart below 640px, 28px from 640px and 32px from 768px. Nothing switches between the drawn widths but the piece grids, the craft tiles, the plate's photographs, four in one row in place of a phone's three, About's photographs, three columns of two in place of a phone's two columns of three, and a piece's gallery, which takes its thumbnail row at 640px and a 4:5 photograph no taller than 60 percent of the screen until 1,024px, from where it fills its 6 columns (ADR 0183); columns flex. Breakpoints, containers and aspect ratios are in the sidecar.

Spacing runs on a 4px base, tight inside a thing and generous between things. Padding, margin and gap take the named steps first (4, 8, 12, 16, 24, 32, 48, 64, 96px); another multiple of four is used only where a component names it, and no half step exists. Sections are separated by `spacing.section`, 48px on a phone rising to 64px at 1,440px, and the home's sections take 64px between them from 1,024px and 96px from 1,440px. Containers: the page (82rem), the measure for prose (40rem), the bag drawer and toast (27.5rem), the menu (25rem), dialogs (32.5rem).

Control sizes are part of the scale, and they are minimums, never fixed heights, so a label wraps instead of clipping: 44px for buttons, pills, icon buttons (the header's menu, search, Help, account and bag among them), the header's search field, menu rows and nav cells; 48px for the stepper's pill; 52px for fields, a button beside a field, large buttons and every action inside a drawer, sheet or dialog; 56px for accordion rows and the sort sheet's rows. Below 768px a buy bar is pinned to the foot of the screen on a piece's page, the bag and checkout; it takes its own room after the page's end, so it never covers the end of the page at any text size, and its default height joins the page's bottom scroll padding, so a focused element is never entirely hidden behind it.

### Named Rules

**The Left Edge Rule.** If an element does not start on the content's left edge, it is wrong, unless it is on the short list of centred things above.

**The 44 Pixel Rule.** Everything a shopper presses is at least 44 by 44px, even when what is drawn is smaller, and adjacent targets sit at least 8px apart. There is no 36px button.

## Elevation & Depth

The system is flat. Depth comes from three grounds, not from shadow: the page is cotton, and text, fields and cards sit straight on it; panels are khadi (bands, the order summary, photo wells, the footer), flat and never lifted; overlays (a drawer, a sheet, a dialog, the menu) are cotton over a kajal scrim at 42 percent, and the scrim does the lifting. The lightbox covers the page with solid kajal, so a photograph is seen against near-black. The sort menu, the one popover with no scrim, is lifted by its ground and a 1.5px jute edge. There is no `backdrop-filter` and no blur anywhere, and a button or a card is never offset. The focus halo is drawn as a box-shadow, but it is a focus mark, not elevation.

### Shadow Vocabulary

- **Sticker** (`box-shadow: 3px 4px 0 var(--color-kajal)`): a hard kajal offset with no blur, under the one tilted sticker a page may carry, and nowhere else.

### Named Rules

**The Ground Lifts Rule.** Lift with the ground or the scrim, never with a shadow. If a panel, card, menu or overlay casts a shadow, it is wrong.

**The One Offset Rule.** The hard offset belongs to the sticker. Spent once, it stays a sticker; on a button or a card it would be a costume.

## Shapes

The bigger the thing, the softer its corner, and everything a person presses is a pill. Six radii: 8px (`rounded.sm`) for fields, checkboxes, tags and badges, notices, the error summary, small panels and menu rows; 12px (`rounded.thumb`) for thumbnails, About's six photographs, the sort menu, the sort sheet's rows and the toast; 16px (`rounded.md`) for piece cards' photo wells, the tiles of Shop by type and of the home's type rail, the gallery's photographs, panels and the bag drawer's open corners; 20px (`rounded.tile`) for the plate's pair and a card's focus ring; 24px (`rounded.lg`) for hero photographs, large panels and empty states, dialogs, a bottom sheet's top corners and the phone menu's open corners; 999px (`rounded.pill`) for buttons, filter pills, the search field, the stepper, icon buttons, the bag's count badge and the header's initial, the mark's disc, radios, the last-few dot and the sticker. A photograph inside a ring takes the ring's radius less the gap: a 16px ring holds a 12px photograph 3px in.

Edges are 1.5px by default: sutli on every control a person types into, ticks or presses (an unselected pill and a disabled control too), kajal on an outline button or a selected pill, jute between panels and round a fact tag, rani on an invalid field. One pixel is for rules that separate rather than edge (the header's nav rule, the footer's legal row, rows of comparable data). Two pixels is for the focus line, the marked type's ring, the selected thumbnail, a focused field's edge and the error summary's rani edge. Dashed jute marks the end panel and the delivery check's waiting box (1.5px) and the order timeline's connectors (2px). An invalid field changes its edge's colour and its fill, never its width, so nothing shifts, and every filled control carries a transparent 1.5px edge that forced-colours mode paints. One label tilts, statically: the sticker at -6 degrees; a chalk aside stands straight.

### Named Rules

**The Soften As It Grows Rule.** Corners step 8, 12, 16, 20, 24px as things grow. A value a board draws between the steps takes the nearest one.

**The Pill Means Press Rule.** If a person can press it, it is a pill: buttons, filter pills, the search field, the stepper, plain, filled and ringed icon buttons, radios.

**The Open Side Rule.** An overlay rounds only its open side: a bottom sheet its top corners (24px), the phone menu its right corners (24px), a side drawer from 768px its corners away from the screen's edge (16px).

## Components

Every component is written on the tokens. The shadcn primitives (base-nova style, on Base UI) are copied into the storefront and rewired by 05 section 6.3: each takes the radius of its job, the type roles replace the kit's sizes, the kit's focus, dark and shadow classes are deleted, and a disabled control turns khadi and dust inside a sutli edge instead of fading. Motion is quick, then still: hover and press colour changes take 120ms, toasts, fades, the scrim and the header's row 200ms, drawers and bottom sheets 240ms, full-screen overlays 280ms; anything arriving eases out, anything leaving eases in, and exits are no slower than entries. Movement uses only transform and opacity, and colour changes animate only background, border and text colour. Under reduced motion every slide becomes a fade of the same length in its final place; the small loading marks (the spinner and the payment-confirming dots) loop and keep running, and the page loader's ring, the one other loop, stands still. Exact durations and curves are in the sidecar.

### Buttons

Firm, warm and sentence case; a label is written to fit and wraps rather than overflowing.

- **Shape:** a pill (`rounded.pill`), the label in Bricolage 700 at 16/20, centred; a 20px icon sits 8px from the label. Filled variants carry a transparent 1.5px edge.
- **Primary:** haldi fill with a kajal label, at least 44px tall with 24px inline padding. The large size (52px tall, 32px padding) is for Add to bag, Checkout, Pay, Place order, the plate's action, About's two, every action inside a drawer, sheet or dialog, and a section's full-width "see all" on a phone; a button beside a field takes the field's 52px too. One a view.
- **Hover / Focus:** hover and press turn the fill haldi-press over 120ms; nothing moves and no inset shadow appears. Focus is the 2px kajal line hugging the pill with the haldi-soft halo outside it; the fill never changes on focus.
- **Neem:** neem fill with a cotton label; hover and press turn it kajal.
- **Outline:** no fill, a 1.5px kajal edge and a kajal label; hover and press wash khadi.
- **Link:** neem at 700, underlined 1px at a 4px offset; hover and press turn it kajal with a 2px underline. A bag line's "Remove" is the quiet one: Small 500 in dust, underlined, with a 16px trash, 44px tall.
- **Ringed:** no fill, a 1.5px sutli edge and a kajal label; hover and press wash khadi. A quiet action on a card: Change password, an address's Edit, Sign out.
- **Continue with Google:** the large outline button across the column, "Continue with Google" in the store's sans with Google's own G at 20px, 8px before the words. The G and Cloudflare's own check box are the only things drawn in colours that are not the stall's, and the G sits on cotton, never on white.
- **A link drawn as a button** carries no underline: primary, neem, outline and ringed take the global link underline away, so only the link variant is underlined.
- **See all:** a section's way to everything it shows a few of, one component for the home's "See all posts" and a post's "See all Dokra pieces": from 768px a link with a 20px arrow at the heading's right, on its baseline; below 768px a full-width outline pill at the large size, 52px tall, 24px under what the section shows, where a thumb reaches it. Only one of the two shows at a width. "Just in at the stall" draws its own, the same large pill 32px under its grid.
- **Icon:** 44 by 44px whatever the drawing's size, in three looks: plain (no fill or edge), ringed (a 1.5px sutli ring, for the Close of a drawer, sheet or menu), and on kajal (a cotton icon, the toast's Close). Lucide outline icons with round caps: 24px at stroke 1.75 in the header and empty states, 20px at stroke 2 in buttons and fields, 16px at stroke 2.25 in tags, notes and error lines. The accessible name says the action and the thing, never the drawing.
- **Disabled:** khadi fill inside a sutli edge with dust words, 5.03:1 (an outline keeps no fill, its edge sutli and its words dust; a link loses its underline), still focusable, with the reason written beside it. Never opacity and never jute: what a shopper cannot press, they still have to read.
- **Loading:** the label takes its progressive form ("Adding", "Placing order"), a 20px spinner in the label's colour leads it, and the button keeps its width. The delivery check's "Check" stays itself while its answer's place shows "Checking delivery to 700029".

### Badges

- **Style:** a static label, never a link: at least 24px tall, 8px inline padding, `rounded.sm`, the Label role's 12px capitals, on one line, text only; it wraps onto a second line only where the card is narrower than its words, and with the text enlarged a word wider than the card breaks inside it.
- **Looks, in priority order** (the leftmost that applies wins): Sold out (cotton, a 1.5px kajal edge, kajal words); Temporarily reserved (haldi-soft, kajal); One of a kind (neem-soft, neem); Assorted design (cotton, a 1.5px jute edge, kajal); Made to order (cotton, a 1.5px neem edge, neem); Arrived 2 Oct (rani with cotton words, the only rani fill on a card).
- **Placement:** at most one a card, in the card's first line under the photograph, in a slot the server renders so a late badge never shifts the page. Never on the photograph; a piece's own page writes the facts out instead. Every word comes from the store's data, never "Bestseller", "Selling fast", "% off" or a countdown.

### Filter pills and fact tags

- **Filter pill:** at least 44px tall, 16px inline padding, a pill with a 1.5px edge, Body text; the pill itself is the target, and rows wrap with 12px between pills. Off is cotton with a sutli edge at 500, washing khadi on hover. On is haldi-soft with a kajal edge at 700 and a 16px check before the label, so the state is never colour alone. An applied filter above the grid looks the same with a trailing 16px x, and is a link that removes it. A pill with a count sets the count in Small dust, 8px after the name ("Kantha 35").
- **Fact tag:** a fact about a piece in a bag line or the order summary, or an order's pieces to review on the account's orders: at least 28px tall, 12px inline padding, `rounded.sm`, Small at 500, no icon. Khadi with kajal words ("Kantha, Birbhum"); neem-soft with neem ("One of a kind"); cotton with a 1.5px jute edge and dust words ("Made to order, 21 to 28 days"); haldi-soft with kajal, a heads-up ("2 pieces to review"). Filters are pills; facts are tags.

### Piece card

One card for every piece, wherever pieces are listed.

- **Corner Style:** the photo well is `rounded.md` (16px); the card itself has no fill, edge or shadow.
- **Background:** the 4:5 photograph fills a khadi well, so a slow photograph arrives on a warm ground. Nothing sits on it.
- **Shadow Strategy:** none (see Elevation & Depth).
- **Stack:** the photograph; 12px below, a first line at least 24px tall holding the badge slot and the craft and district in Small dust ("Dokra, Bankura"), 8px apart, the craft and district under the badge where the two don't fit side by side, each left out where the card's section already says it: under "Just in at the stall" no arrival badge and no craft and district, on a craft's page no craft and district, on one arrival batch's listing no arrival badge, in a post's "Pieces in this post" no craft and district on a card of a craft the post names, and with neither left the line goes and the name sits 12px under the photograph; 4px below, the name in Body 500 kajal, whole and never clamped; 4px below, the price in Lead 700 on a 24px line with tabular figures and, 12px after it on a small batch at five or fewer, an 8px rani dot and "3 left" in Small 700, 4px apart.
- **Behaviour:** the name link stretches over the whole card, so the card is one tab stop and one target, and its focus ring goes round the whole card 4px out at 20px. Hover, on fine pointers only, underlines the name; nothing else changes: no second photograph, no lift, no heart, no Add button.
- **Similar pieces:** a piece's page ends with them, `spacing.section` under its record and its buy column: an H2, then the newest other pieces of the piece's kinds as piece cards, five at most, laid out as the home's "Just in at the stall": two across below 640px, three from 640px, four from 768px and five from 1,024px, with the fifth hidden where it would stand alone on a second line, below 640px and from 768 to 1,023px (ADR 0181). One similar piece is enough for the section, and with none there is no section. The row mixes crafts and days, so each card keeps its first line. Its photographs wait until they near the screen.

### Post card

One card for every post of the Blog, wherever posts are listed, drawn as a row: its words beside its cover, never under it at the default size (ADR-306). It has two looks.

- **Background:** the post's cover at 4:3 fills a khadi well at `rounded.thumb`, cropped to it, with nothing on it; below 768px a square.
- **The index's row** (the Blog's own list): the cover on the right. From 1,024px the row starts with the page's date column (160px, 180px from 1,440px): the date written out in 700 kajal, the reading time and, 8px under them, the topic line, in Small dust, one to a line; then the title in H3 kajal, whole, with the summary 8px under it in Body dust at the measure; then the cover, 160px (200px from 1,440px), its top level with the title. From 768px the date line (the date in 700 kajal, the reading time, the topic line, 16px apart and wrapping) goes 8px under the summary. Below 768px the title in Body bold, the date and the reading time under it and the topic line under them, no summary, and a 96px square cover, 16px apart. With the text enlarged the cover keeps its width in px, and below 1,024px it goes 12px under the words, the title, any summary and the date line as one block, when the row cannot give them 7rem beside it, which never happens at the default size; from 1,024px the words keep 9rem or more beside it at 200 %, and the date column stays (ADR-320).
- **The photograph-first row** ("From the blog" and a post's More posts): the cover first, then 16px beside it (20px from 1,024px, 24px from 1,440px) the title, in H3 from 1,024px and Body bold below, and under it the date, the reading time and the topic line: one line 8px under the words above it from 1,024px, the date in 700 kajal, and below it the date and reading time with the topic line under them. In More posts the post's summary goes between the title and the line, in Body dust at the measure, 8px under the title from 1,024px and 4px below, at every width (ADR-307); "From the blog" shows none (ADR-304). The section sets the cover's width and its gap. With the text enlarged the cover keeps its width in px while its gap grows with the text, and the words go 12px under it as one block when the row cannot give them 7rem beside it, the room the widest date takes in 700 ("28 September"), which never happens at the default size (ADR-317).
- **Topic line:** the topic and the crafts the post names, by their registry names ("Crafts, Kantha", "Care" for a post naming none), the crafts left out where the card's section already says them, as a piece card's line is, so a craft page's rows name the topic alone.
- **Behaviour:** the title link stretches over the whole row, so the row is one tab stop and one target, its focus ring round the whole row 4px out at 20px; hover underlines the title and nothing else changes. The title is an H2 straight under the Blog's H1 and an H3 under a section's H2. The cover loads lazily: a row is never a page's first photograph.

### Review card and "What buyers said"

One card for every published customer review, on a piece's page and its reviews page.

- **Corner Style:** the card is `rounded.md` (16px), its stall reply `rounded.sm` (8px), a thumbnail `rounded.thumb` (12px).
- **Background:** khadi, with a transparent 1.5px edge for forced colours; the stall reply on cotton inside it, with its own transparent edge. No shadow.
- **Stack:** 20px padding (24px across from 768px), its lines 12px apart: on a review of one of the craft's other pieces, that piece as one neem 700 link, its 48 by 60 thumbnail lazy and 12px from the title, the title breaking inside a word only where enlarged text leaves it no room; the rating's words in Body 700 with "5 out of 5" 8px beside them on the baseline in Small dust, never a star; the buyer's words in Body kajal, whole, their line breaks kept; the byline in Small 700 ("Meera, Kolkata", "A buyer in Kolkata") and, in neem, a 16px check centred on the first line 6px from "Bought this piece, delivered 14 October", side by side 16px apart from 768px and stacked 4px apart below; and when there is one, the stall reply, 12 by 16px padding, "Reply from the stall" in Small 700 over its words 4px under.
- **Groups:** "This piece", then "Other Kantha pieces", each in Body 700 with its count of published reviews 12px beside it in Small dust ("2 reviews"), its cards 16px under it, 12px apart, with no rule between them; a group shows only while it has cards on the page. One component draws the two groups and their spacing on the piece's page and its reviews page alike.
- **The section on a piece's page:** in the record a section under About this piece and its rows, on a sold piece's page too. "What buyers said" is an H2 in the H3 role; from 10 of the piece's own reviews their average under it in Body 700 ("4.6 out of 5 from 20 reviews"); 12px under, "Every review here is from someone who bought that piece from us. We read each one before it goes up." in Body dust at the measure; the piece's own group 32px under, the craft's 40px under that, at most 3 cards between them, the craft's only while the piece has fewer than 3 of its own; 24px under the last card, "Read all 24 reviews" (both groups' whole) as an outline button with a 20px arrow 8px after its words, to the piece's reviews page, filling the column below 768px and as wide as its words from 768px; and 32px under it, "Bought this piece? Review it from your orders once it's delivered.", "your orders" a neem 700 link to the account. Below 3 published reviews between the piece and its craft there is no section and no empty state, and no page of a piece offers a button to write one.

### Review form

Writing a review of one delivered piece, from the account's order page only.

- **The page:** in the account's frame, "Order AK-1042" as a flush neem link after a 20px arrow-left, "Write a review" in H1 16px under it, then 24px under the piece: its photograph at 64 by 80 (72 by 90 from 768px) in a khadi well at `rounded.thumb`, 16px from its title in Body 700 over "Kantha, a craft of Birbhum, West Bengal. Delivered Thursday 15 October." in Small dust, its page's own provenance words and the delivered day.
- **The questions:** at the measure, 32px apart, each labelled in Body 700. "How did you find it?": the five ratings as pills 8px apart in a row that wraps, each a native radio drawn as the pill itself, 44px tall, 20px inline padding, Body 500 kajal in a 1.5px sutli edge on cotton; the chosen one turns its edge kajal on haldi-soft with a 16px check 6px before its words, and the focus ring follows the pill. No star, no number on the pill. "Your review": its hint in Small dust 4px under, then a textarea in the field's look, at least 160px (six lines) tall with 14 by 16px padding, growing only taller, 500 characters at most and no counter. "Show my name as": its hint, then the radio rows, the first name and the order's city first and chosen ("Meera, Kolkata"), then "A buyer in Kolkata"; the city alone for an account with no first name.
- **The note and the button:** the information notice on khadi with a 20px info, "We read each review before it shows on the piece's page. We won't put up one that shares contact details or is abusive."; then "Send review", the large haldi button, across the column on a phone and its own width from 768px.
- **Refusals:** on Send every problem shows at once under its question in the field's error look ("Choose how you found it." between the question and the pills, "Take out the phone number to send your review." under the words), the answers kept and the focus on the first, with no error summary; a problem leaves once its question is answered again. A refusal that is no question's is the danger notice above Send.
- **The thank-you:** in the form's place, a success notice with a 20px check, "Review sent" in Body 700 over "Thank you. It goes up on the piece's page once we've read it."; 16px under it, "To change a review or take it down, ask us on WhatsApp." in Small dust, the link to the stall's WhatsApp with the order's number written in; then "Back to order AK-1042" as an outline pill 24px under; the page shows it again while the review waits.

### Panels

The order summary and the delivery check sit on khadi at `rounded.md`, flat. The order summary is padded 24px with a transparent 1.5px edge for forced colours, 1px jute rules between its lines and its amounts right-aligned, and on the confirmation each refund of the order on a row of its own under the total; the delivery check is padded 20px. Inside the delivery check, a field's error is a rani-soft band, kajal Small 700, 16px rani icon, 12px under the field, as every answer; a plain answer stands on cotton. At checkout the summary is "Your order" with "Edit bag" at its heading's right and its pieces' photographs at 64 by 80; below 1,024px it folds into a khadi bar across the screen: the first two photographs overlapping, the count in Body 700, "Show order" in Small 700 neem with a 16px chevron, and the total in Lead 700. The delivery panel there is neem-soft at `rounded.md`, 20px padding, a 40px neem disc holding a cotton truck, "Standard delivery" with its fee in neem, and the dated window. While a PIN code is checked, its place shows the delivery check's waiting box, as tall as the panel it waits for. With the text enlarged these panels give way instead of running their words out: an amount goes under its label, still at the right; a piece's words go under its photograph, the delivery dates under the truck, the bar's total under its count; and from 1,024px the summary goes under the lines or the form once its column would be narrower than 16rem. On the bag, beside the lines from 1,024px, the summary stays in view while they scroll, on a screen tall enough to hold it; 12px under its Checkout, "Adding a piece to your bag doesn't hold it. We hold your pieces for 10 minutes while you pay." in Small dust; and 24px under the summary (and the cash card while it shows) the stall's promises: free delivery from Medusa's sum, cash on delivery up to the record's limit while it is offered and no card says otherwise, and the free pickup, one a line 12px apart, each after a 16px neem check centred on its first line, in Small kajal. Large panels, such as Help's channel cards, take `rounded.lg`. The end panel after a listing's last card is a 1.5px dashed jute outline at `rounded.lg` with no fill.

### Inputs / Fields

- **Style:** cotton fill, a 1.5px sutli edge, `rounded.sm`, at least 52px tall, 16px inline padding, Body text in kajal; the label above in Small 700, then the control, then help in Small dust and, under it, the error, 8px apart. Labels always show; a placeholder (in dust) is never a label. A field that may be left empty says "Optional" in Small 400 dust after its label, and a field that must be filled carries no mark. Digits (a PIN code, a mobile number) are set at 500 tracked 0.06em.
- **Focus:** the edge becomes the 2px kajal line, drawn over the 1.5px edge so the box keeps its size, with the haldi-soft halo outside it. Hover darkens the edge to dust.
- **Error / Disabled:** an invalid field turns its fill rani-soft and its edge rani at the same width; the message sits under it on cotton, a 16px alert icon and Small 700 in rani, checked on blur once the shopper has changed the field. Disabled and read-only fields sit on khadi inside a sutli edge, disabled with dust words.
- **Sort:** an outline pill in a sutli edge, "Sort" in dust and the current order at 700 with a 20px chevron that turns up while open, when the pill wears the focus ring. From 1440px it opens the sort menu 8px under it: a 240px cotton list in a jute edge at 12px, 44px rows at 8px, the row under the pointer on khadi and the chosen one on haldi-soft at 700 with a check. Below 1440px it opens a bottom sheet titled "Sort" with 56px rows at 12px, each drawn with a radio's mark. Choosing an order closes the list and reorders the page; without scripts the pill is a disclosure of three radios and a "Sort" button.
- **Filters:** from 1440px the facet panel beside the grid: Item type, Craft and Price, each under its 12px capitals name, in 44px checkbox rows with the count right-aligned in Small dust; a value with no pieces stays, disabled, with its "0"; a group of more than six shows six and "Show 8 more". A ticked box applies at once and the page keeps its place. Below 1440px an outline pill in a kajal edge beside Sort ("Filters", a 20px sliders icon and, while filters apply, their number in a 20px kajal disc; half the row each on a phone, or a row each once Sort's words could not show whole in half of it) opens a bottom sheet: "Filters" in H3 with the scope's line ("Kantha, 35 pieces") in Small dust, the same groups in 48px rows (two columns from 768px, three from 1024px), and a footer under a 1px jute rule with "Clear all filters" and the one haldi button naming what it will show, "Show 9 diaries", or "No pieces match", disabled. Without scripts the pill is a disclosure that shows the panel under the toolbar with "Show pieces".
- **Checkbox and radio:** a 22px box (`rounded.sm`) or circle in a 44px label row, 12px from the label. Off is cotton inside a sutli edge. A checked box fills haldi inside a kajal edge with a 16px kajal check, its label at 700; a chosen radio has a 2px kajal edge round a 10px kajal dot. Disabled fills khadi inside the sutli edge and turns the label dust.
- **Textarea:** the field's look and states, at least 160px tall with 14 by 16px padding, growing only taller as its reader drags it; the one built is a review's words.
- **A form's main button:** across the form on a phone and its own width from 768px, the rule Send review set, on every account form: Save changes on Your details, Save address on an address's form and Send the link in Change password, each in its own variant and size. A Cancel after it is a neem link, centred 12px under the button on a phone and 8px after it from 768px.
- **Sign in and its pages:** Sign in, Register, its code step, Forgot and Reset stand in one column the drawer's width, centred in the page, everything on its left edge. A way back is a flush neem link after a 20px arrow-left, above the H1. What a press does next may sit 12px under the main button, in Small dust. Continue with Google comes first, then "or" in Small dust between two 1px jute rules, 24px from each, then the email form.
- **Mobile number:** "+91" sits in its own fixed khadi cell at the field's left, inside the field's edge behind a 1.5px sutli edge of its own, in Body 500; inside an invalid field the cell turns rani-soft with a rani edge.
- **Password field:** a password field holds a 44px plain icon button 4px inside its right edge: a 20px eye, eye-off while the password shows, always named "Show password" with its pressed state.
- **Security check:** Register, Forgot, Change password and cash on delivery run Cloudflare's check, whose own box shows only when it needs the shopper. Under it a status row in the delivery check's small notice box: `rounded.sm`, 12 by 16px padding, a 16px icon 8px from Small kajal words, on their first line. On khadi, a 16px spinner and "Running a quick security check", then a neem `shield-check` and "Security check complete"; on rani-soft, a rani `circle-alert` and the way on when the check can't load ("The security check couldn't load. Reload the page to try again.", at checkout "…, or pay online." while the shopper can).
- **City and state (checkout):** filled in from the PIN code, side by side under the PIN at every width (the PIN 160px, 180px from 768px); the state is a select in the field's look with a 20px chevron 16px from its right, its empty option "Choose state". With the text enlarged the two take a row each once the state could not show "Choose state" whole beside the city, and on a phone the chevron's room stays near its default share, so the chosen state reads whole.
- **Error summary:** after a failed submit on a longer form, a cotton block with a 2px rani edge at `rounded.sm`, a 20px rani alert icon, a heading in Body 700 that counts what to fix ("Fix 2 things to continue") and neem links to each field, worded as the field's own message, takes focus above the form.
- **Payment option card:** the whole card is its radio's label and target: `rounded.md`, 20px padding, the radio 16px from the title (Body 700) and its line under it (Small dust). Unchosen, cotton in a 1.5px jute edge, the radio's sutli edge marking the control; chosen, a 2px kajal edge drawn over that edge so nothing moves, with Pay online's methods as khadi tags ("UPI", "Cards", "Netbanking", "Wallets"); cash on delivery offered carries "No extra fee" in Small 700 neem at the title's right, and not offered sits on khadi with its title in dust and the reason as its line, as Pay online does while it is closed to the shopper (ADR 0195). With neither open, the cards and the button go, and one paragraph under the heading in Body says why Pay online is closed and from when it opens again, then why cash isn't offered (ADR 0204). Once cash on delivery is chosen, the quick security check runs inside its card as a khadi row at `rounded.sm`: a spinner and "Running a quick security check", then a 16px neem shield and "Security check complete". With the text enlarged on a phone, the card's words, the methods and the check go under the radio when they cannot share its row.
- **Saved address card (checkout):** a signed-in shopper's saved addresses come first under "Delivery address", the default chosen as the page opens, each in the payment option card's frame and states: the name in Body 700, and the address in Body 4px under it, on as many lines as it needs and never cut short. "A new address" is the last card; chosen, it opens the address's fields 16px under the cards, then the "Save to my addresses" checkbox row, ticked as it opens.
- **Finished section (phone checkout):** below 768px a section the bag already holds folds to a cotton card in a 1.5px jute edge at `rounded.md`, 16px padding: a 24px neem disc with a cotton check, the section's label in the capitals label ("Contact", "Deliver to"), what the bag holds in Body, and "Change" as a neem link at the right, which opens the section with the focus in its first field.

### Notices

Inline, in the page's flow: a 20px icon, then a title in Body 700 and a line in Small, 12px from the icon, `rounded.sm`, 16px padding, at most the measure wide. Success is neem-soft with neem words and icon; information is khadi with kajal; a warning (a heads-up, a reserved piece, a changed bag) is haldi-soft with kajal and `triangle-alert`, and the pause notice carries its `pause`; an error is rani-soft with kajal words and a rani icon. Kajal words on every wash except neem's own. Made to order is a fact, never a warning. On Sign in, once the store has dropped a session it refused, an information notice above the form says "You've been signed out." over "Sign in again to carry on."; a shopper who was signed out while paying reads "We're checking your payment." over "Sign in to see your order, and don't pay again." there instead; a refusal's notice takes the place of either. A failed Google sign-in is an error notice above Continue with Google, and inside Instagram's or Facebook's browser a warning notice naming the app stands in its place. At checkout, inside those two apps, the same notice stands 16px under the Payment heading and above the ways to pay while paying online is open: "Paying online may not open inside Instagram. Open this page in your browser, or choose cash on delivery.", with cash named only where the bag can have it. What a press of Pay or Place order came to stands 16px under the button in the region a screen reader follows. Each answer there, a refusal and the payment window's words alike, comes into view whole as it appears, at every width: the page moves no further than it has to, in one step with no slide, and the focus stays where it was, but for the words of a press that got no answer, which take it. A press that leaves no way to pay has the focus on the reasons, in the button's place, and after it another PIN code moves neither the page nor the focus. Once the shopper is back from the payment window the focus is on Pay, and "Your bag changed while you paid", whose money goes back, is a warning notice that also describes Pay.

### Price

One component formats every amount in Bricolage 700 with tabular figures. On a piece's page it takes the Price role, followed 8px later on the baseline by "incl. GST" in Small dust; an order's total takes the Price role, its sums ending "Prices include taxes." in Small dust; a subtotal takes Lead 700; a card, a bag line and a summary line take Body 700; a sold piece's price turns dust, and on its page it takes Body 700 with its "incl. GST", so nothing outranks "This piece has found a home". A struck-through earlier price appears only beside a genuine earlier selling price that was recorded, in dust.

### Buy row and buy bar

- **Buy row:** under the price, the stock line: an 8px dot (neem, or rani for the last few) or a 16px icon (the clock of a reserved piece, the house of one that found a home), the lead in Body 700 and its explanation in Small dust (for a temporarily reserved piece ending "Checked at 2:34 pm."), then "Check again", a flush neem link that reads the piece afresh where it stands; 12px below, the dispatch line with a 20px icon in the words' colour. A stock nature of the store's own starts that small text with its words; for a made-to-order piece they follow the dispatch line's lead. Then the stepper, a 48px cotton pill in a sutli edge with 44px buttons and the count 12px after it ("No more available" at 500 kajal at the most), or "Quantity 1" in Small dust for a made-to-order piece; Add to bag large and full width, led by its 20px bag; the service line 12px under it.
- **A sold piece's page:** no aside, no buy row: the stock line leads under the provenance line, the muted price at Body 700 12px under it, then a khadi note at 16px with one sentence and a neem link with its arrow to the craft ("10 other Dokra pieces are still in the stall." / "See more Dokra"), then About this piece and its rows in the same column, with "What buyers said" under them when it shows, then Similar pieces. No craft passage.
- **Buy bar:** below 768px only, sticky to the foot of the screen on cotton under a 1px jute rule, 12px round its one large button plus the safe-area inset, 76px in all, its own room after the page's end. A line over the button (a made-to-order piece's terms, or the chosen option) stays one line, cut short with an ellipsis when it must be. It reads "Add to bag, ₹3,300", a disabled "Temporarily reserved", or an outline "View bag"; a sold piece has none, and it is unseen while a sheet or dialog is open. On the bag it carries the total, "Total" in Small dust with the amount in Lead 700, over Checkout, 108px in all, and the summary's own Checkout gives way to it. At checkout the same total row sits over "Pay ₹1,349" or "Place order": the form's own Pay block, pinned there below 768px and standing in the page from 768px, so there is one Pay at every width; the hold and terms sentence stays in the page above it.
- **Hold bar:** while a payment hold runs, a haldi-soft bar across the screen at the very top of checkout, above the header, sticky as the page scrolls while it keeps the lines it is drawn with and the screen is at least 30em tall (so it scrolls with the page at 200% on a phone), with the header's reduced row pinned right under it, which never hides, over a 1px jute rule, with a 20px kajal clock: from 768px one centred line 56px tall, the clock 8px before "We're holding your pieces for 9:42 while you pay" in Body 500 with the count in 700; below it two lines in a bar 72px tall, its room, 12px above and below, the clock centred 12px before "Holding your pieces for 9:42" in Body 700 over "Nobody else can buy them while you pay." in Small. The count ticks every second in tabular figures and never changes colour; a screen reader hears the clock time beside Pay instead ("We're holding your pieces until 2:32 pm."), with the alerts at two minutes and twenty seconds. Its height joins the page's top scroll padding, and the payment window covers it while open.
- **Bag line:** the photograph in its khadi well, 144 by 180 at 16px from 1,024px and 64 by 80 at 12px below; the name in Body 500 as the way back to the piece, the amount at the right on its baseline with "₹750 each" under it; the craft and district with what's included in Small dust; fact tags; the stock line's mark and lead in Small 700; the returns in Small dust; then the stepper with "1 more available", or "Quantity 1" for a one-of-a-kind or made-to-order piece, and Remove. Lines are rows under 1px jute rules, 32px apart from 1,024px and 24px below, with nothing boxing them.
- **A changed bag:** a line that can't be bought as it stands says what changed in its notice ("Only 1 left now.", "Sold while it waited in your bag."), and one warning notice above the lines says it once ("Two pieces have changed." in Body 700, "Update your bag to carry on to checkout." in Small) with "Update my bag", primary and large: the notice's width on a phone, its label's from 768px with a 192px floor so "Updating" keeps it. It is Checkout's reason until the bag is updated; nothing changes the bag before the press, and the sums stay the cart's own.
- **A bag of many pieces:** more pieces than one online order can have (ADR 0195) puts a second warning notice in the same place, under the changed bag's when both show: "An order paid online can have up to 10 pieces." in Body 700, and in Small how many to take out and order next, with cash on delivery named while it can take the whole bag. It has no button, since only the shopper knows which pieces wait. It is Checkout's reason only when cash can't pay for the bag either.

### Order timeline and the order pages

- **Order timeline:** an ordered list of the order's steps (Placed; for cash on delivery, Confirmed with you; Packed; On its way; At your door), each with its name in Body 700 and, under it in Small dust, the day it was done or the day it is expected ("Tuesday 6 October", "Leaves by Thursday 8 October", "Expected 10 to 12 October"). Markers are 28px: done, a neem disc with a 16px cotton check; now, cotton in a 2px kajal ring round a 10px kajal dot; still to come, cotton in a 2px sutli ring; 2px dashed jute connectors join them, never a filled track, and each state is also a word for a screen reader. Below 768px the list stands on cotton, its markers in a 28px rail with the words 16px beside; from 768px it runs across a khadi panel at `rounded.lg`, 32 by 28px padding. With the text enlarged, from 768px the steps that cannot have their room in the row go under the others, 24px below, each under a step of the first row, as words wrap to a line; a row's last step keeps its connector to the panel's edge. Once the parcel is booked, On its way carries "Track the parcel", a neem link to the courier's own tracking page with a 16px external-link, and under it the AWB and the courier's last scan in Small dust ("In transit, Tuesday 6 October"). The payment-confirming page's three-step tracker on a phone is the same list. The confirmation shows the timeline open; an order's page, on the account or through the order link, folds it under its next step as "Every step", a native disclosure closed by default: "Every step" in Body 700 neem, at least 44px tall and as wide as its words, with a 20px chevron that turns up while open, and the timeline 12px under it; a cancelled order, or one whose parcel comes back, has neither.
- **The confirmation's head:** "Order placed" as a success notice that hugs its words, "Shukriya ji!" in chalk, the order's number in Display, one Lead line naming the pieces, the amount, how it was paid and when it arrives; from 1,024px up to three of the pieces' photographs lean at its right, 144 by 180 inside a 4px cotton frame at `rounded.tile`, turned -5, 3 and -2 degrees and overlapping by 24px, static. A cash-on-delivery order's call sits under it at the measure on haldi-soft at `rounded.tile`, 20px padding ("One quick call first" in H3 after a 24px message-circle, then a Body line), and becomes neem-soft with a 32px neem done disc once the call is recorded ("Thanks for confirming on 7 October." in Body 700, "Keep ₹2,000 ready for the courier."). Then the record: the lines with 64 by 80 photographs and no rule between them, Delivery and Payment side by side from 768px, and "What happens next" with WhatsApp and Email as outline buttons; beside it from 1,024px the summary, the order note and "Keep browsing the stall", the page's one haldi button. With the text enlarged the photographs keep their size while the head's words take the room beside them, the email address breaks rather than widen the notice, the recorded call's words go under its disc, a piece's words go under its photograph and its amount under its words, and on a phone WhatsApp and Email put their icon above their words when the two cannot share a line.
- **Confirming now:** a neem-soft pill at least 40px tall, 16px inline padding, three 8px neem dots that fade in turn (opacity only, the one loop), still once the page stops asking after its minute, and "Confirming now" in Small 700 neem, above the payment-confirming page's heading. While the payment is being confirmed, the bag it was for sits beside the words from 1,024px as "Your bag", and under the help line below 1,024px; a payment that ended without an order shows no bag. From 768px an order note under the words says where the order's email goes ("The email goes to" the account's email); below 768px the tracker's last step names the address instead, so it shows once at each width.
- **An order's page** (the order link's, and the account's in its frame): the order's number in H1, and 4px under it one Small dust line saying when it was placed, how it is paid, its pieces and its total ("Placed Saturday 3 October, cash on delivery. 3 pieces, ₹4,912.63."); no status pill and no aside. 16px under it the next step: a khadi card at `rounded.lg`, 20px padding (32px from 768px), the same khadi at every stage, a cancelled order's too, holding a 56px cotton disc with the order stage's 24px icon (clock, check, truck, circle-check, ban; the truck again while a parcel comes back, and the ban once it is back), the title in H2 saying where the order stands ("Placed", "We'll call to confirm", "Packed", "On its way", "Delivered 11 October", "Coming back to us", "Came back to us", "Cancelled"), a Body line or two at the measure under it (the delivery window, the call, the cash for the courier, the return window, what is owed), and at most one large haldi button: "Track the parcel" to the courier's page in a new tab with a 20px external-link once that page exists, or, on the account alone, "Review your pieces" to "What you ordered" while delivered pieces wait for a review. On a phone the disc, the words and the button stand one under another, the button across the card; from 768px they share a row while the words keep 15rem, and the button goes under them when they cannot. Then "Every step" (Order timeline), and 48px under it the record, one column at every width, its parts 48px apart. "What you ordered" in H3 at the measure: each line's 64 by 80 photograph on khadi at `rounded.thumb` pinned to the top beside its title, 16px from it, the title in Body 500 with the amount at its right on its baseline, and 4px under them in Small dust the option, the count, "made to order" and what is included, without the listing's "not included" notes ("1 piece. One basket with lid."). Then Delivery, Payment and Invoice, three small cards 16px apart, three across while each has 13.5rem (side by side from 768px, one column below), each a 1.5px jute edge at `rounded.md` with 20px padding, its heading in H3 and its contents 12px under it: the address (under "We'll email you the delivery date once your order is packed." while a placed order has no promise); the summary's rows in Body, 4px apart with no rule, each amount at the right (Subtotal, Discount while there is one, Delivery, and on an order edited since it was paid "Pieces taken out" or "Not paid yet"), then the total in Body 700 named as the order stands ("Total paid", "Pay on delivery", "Paid in cash", "Total, cancelled"), what the buyer was charged, then 4px under it each refund on a Body row of its own ("Refund started 31 October" with "−₹100"), then "Prices include taxes." in Small dust; and once issued the invoice's number and day in Small dust ("AK/26-27/000123, issued on 5 October.", a cancelled invoice's line ending ", cancelled.") with "Download invoice" as an outline button 16px under, across the card on a phone; when the invoice can't be read, the page comes back with an error notice above the button, "We couldn't get your invoice" over "Try again in a minute."; until then "We'll issue it when we pack your order." in Small dust, and on an order cancelled before it was packed "No invoice: the order was cancelled before it was packed." On the order link's page the order note follows them. "Need help with this order?" comes last: how to ask for a cancellation or a return as the order stands, each rule said once on the page (the next step's return window is not repeated), then WhatsApp and Email. No "Keep browsing the stall": the next step's button is the page's one haldi button. With the text enlarged a line's words go under its photograph when they cannot have 8rem beside it, the cards go two and one or one under another, and a card's side padding on a phone stays near its share of the screen. Without the order cookie, the order link's page is "Your order" in H1, 24px under it one Body line at the measure saying the link has run out or was opened in another browser and where to go ("Open the link in the newest email about your order, or sign in to see it in Your orders."), then 24px under that "Your orders" and "Help and contact" as neem links, 32px apart, wrapping 8px apart.
- **A delivered line's review:** on the account's order page alone, 12px under a delivered line's words, in their column beside the photograph: "Write a review" as an outline pill, its piece named for a screen reader, where the buyer can write one; "Review sent. It goes up once we've read it." in Small dust beside a 16px clock while it waits; "Your review is up." in Small neem beside a 16px check once published, then "See it", bold, to the piece's page while that page shows the review, the words alone while it doesn't; under a waiting or a published line, 8px under in the words' column past the icon, the buyer's own review as they sent it: the rating's words in Small 700 kajal, "Liked it", over their words in Small kajal at the measure 4px under, whole, their line breaks kept, no number or star beside the rating; once declined, "We couldn't put your review up: it shared contact details." (each reason its own sentence) in Small kajal beside a 16px info, with "Write a review" again as the outline pill 12px under it. Once any of the order's reviews is sent, one line 24px under the pieces, never per line: "To change a review or take it down, ask us on WhatsApp." in Small dust. Each state's icon sits in a box one line of its text high (the `first-line-icon` utility, as the bag's promises and the card's delivered line), so it centres on the first line. The order link's page and the confirmation show none.
- **Order note:** a 1.5px jute edge at `rounded.md`, 16px padding, a 20px kajal icon, then a Body 700 kajal line over a Small dust one: "Come back to this order any time" on the confirmation, "This link works for 7 days from your latest email" on the order link's page, "The email goes to …" while a payment is confirmed. With the text enlarged the lines go under the icon when they cannot share its row.
- **The error page's payment notice:** at every width, 32px under Try again and the way home, an information notice across the page's one stack with its words on the left: "Were you paying?" in Body 700, then "Check your email before you pay again. If your payment reached us, we'll email you about it." A payment app hands a phone back to the browser, and the store can stop answering while a laptop pays, so the notice stops a second payment before the shopper reads the email.

### Navigation

- **Announcement bar:** neem with cotton words in Small 500, at least 40px tall, centred, 8px of block padding so a wrapped line keeps clear of the edges. Up to two sentences from the business record (side by side from 768px, 48px apart, 32px at 768px; one under the other on a phone, since the listings and the empty bag leave free delivery to the bar). No link, rotation, marquee, dismiss control or countdown; hidden when empty, at checkout and on the error page (the pause notice with it), and replaced on every other page by the haldi-soft pause notice while ordering is paused.
- **Header:** cotton. The whole header stands at the page's top, and the announcement bar and the navigation scroll away with the page. The top row hides and returns: it holds the top of the screen until the header's end has scrolled by, then a page scrolled down slides it out of view, and a page scrolled up anywhere brings it back alone, without the navigation. It slides its own height over 200ms, easing in as it leaves and out as it returns; under reduced motion it fades in place over the same 200ms. While a control in it has the keyboard's focus it stays, and checkout's row always stays, so the ways to Help and back to the bag never leave a shopper who is paying. It is a bar across the screen on opaque cotton with a 1px jute rule at its foot at every width, no shadow and no blur, pinned while it keeps the lines it is drawn with and the screen is at least 30em tall (so it scrolls with the page at 200% on a phone, at 150% in a 1,024px window and on a phone on its side), its height added to the root's top scroll padding so focus never lands behind it. What stays in view beside a scrolling page (a piece's buy column, the bag's summary, a craft's words) stops 24px under the row's place and keeps it while the row is out of view. The lockup is one link to the home, at least 44px square: from 768px the mark, then the wordmark "artisankatha" in lowercase Bricolage at H3 and 700, kajal; below 768px the mark alone, in the header, the menu and the footer, the link still named "artisankatha, home". From 1,024px, the row, 12px under its top and over its rule, 68px in all: the lockup with a 40px mark, a pill search field across the middle (cotton, a 1.5px sutli edge, 44px tall, a 20px dust search icon, the placeholder "Search pieces, crafts or districts"), then Help, the account and the bag as icons, 8px apart; then, 8px under the row's rule and 8px over its own, the nav row, centred, seven items in 44px cells in the Label role at 600 (eight while a post is published, the Blog's after Crafts of India; the menu's rows hold it after Jewellery), 32px apart at 1,440px and 24px below it, over a 1px jute rule across the screen. The current section is set at 700 with a 3px kajal underline 8px below the words. From 768px to 1,023px: one 68px row over its rule with the menu button and a 40px mark, then the search icon button that opens the search page, Help, the account and the bag as icons, 8px apart; the nav as a strip that scrolls sideways, 12px from each of its two rules. Below 768px: one 56px row over its rule with the menu button, a 32px mark, then a search icon button that opens the search page, the account and the bag, 4px apart; Help is in the menu, after its crafts over a 1px jute rule: "Help" in the Label role in dust, four 48px rows with a 20px icon (Delivery and returns, Cash on delivery, Where's my order? and Help and contact), and the support hours in Small dust.
- **Search page:** its own field is the header's pill at a field's 52px (48px below 1,024px), across the column on a phone and at the measure from 768px, holding the term, with the short placeholder ("Search pieces"); Enter searches, with no button, and the loader covers the page until the results come; on a phone the header returns with it. Before a query, "Browse by craft" in H3 over the crafts as pills with their counts, then what search covers in Small dust; on a phone this start covers the screen, the field and a 44px "Cancel" in Body 700 at its top (under the field with the text enlarged), the shell invisible under it, and Shop by type last, after what search covers. Results open with the count and the term in the H1, "7 pieces for basket", the term on a haldi-soft highlight at `rounded.thumb` 12px either side, then the crafts found in Body dust beside Sort, or under the pills below 1,440px while Filters shows. No match is its own page: the chalk aside over "Nothing in the stall matches kanta", "Did you mean Kantha?" in Lead, what search covers in Body dust, then "Browse by craft" in H2 over the craft tiles from 768px and the counted pills on a phone.
- **Header icons:** the menu, the search, Help, the account and the bag are 44px plain circles, each a 24px kajal icon with no words at any width, khadi under the pointer, named for a screen reader. The bag has no fill and no edge; while it holds pieces a haldi badge, the count in kajal at 12px and 700 on a 20px pill, sits at the outline's top right, so the one haldi moment stays meaningful, and the link is named "Bag, 2 pieces". At every width the account is the person outline, named "Sign in"; signed in, a 32px neem disc with the first letter of the shopper's first name in cotton at 700, named "Account"; an account with no first name shows the outline with a 20px neem tick badge where the bag's count sits. While the session is read its place is an empty 44px box, never the outline, so a signed-in shopper is never told they are signed out and the icons beside it never move. The menu opens with the account's row, a 48px row over a 1px jute rule above the navigation: signed in, the same mark beside the first name in Body 700, or "Your account", over "Your orders, addresses and details" in Small dust; signed out, "Sign in" with a 20px person icon; empty at its height while the session is read.
- **Checkout's header:** the lockup, then at the right "Secure checkout" in Small 500 with a 20px neem lock (the lock alone on a phone), then Help and "Back to bag" as neem links, Back to bag with its arrow (on a phone a 44px arrow before the lockup, so the row keeps one line), over a 1px jute rule; no search, navigation, announcement bar or footer.
- **Skip link:** a kajal pill with cotton words in Small 700, hidden until focused, its focus line drawn in cotton.
- **Footer:** khadi, 64px above and 40px below (40px and 36px on a phone). A brand column (at most 420px) with the 44px lockup, one blurb in Body, and the sign-off "Phir milenge!" in neem chalk, not rotated, on every page. Two link columns, Help and The stall, under Label-role dust headings (the kinds of piece are the header's navigation; The stall holds Crafts of India, the Blog while a post is published, and About us), links in Body kajal, underlined on hover only, 44px rows on a phone. Then the legal row under a 1px jute rule in Small dust: "© 2026 Nanritam. GSTIN … (SPECTRA). Prices in rupees." and the legal links. No newsletter field, social icons or payment logos.
- **Shop by type:** under the header of the home, the shop, each kind of piece and the search page, in every filtered and sorted state, a navigation of that name in one row that never scrolls: 24px under the header's last rule (on a phone's search start, after the crafts), the item types with pieces for sale, most sold first (pieces sold in the last 90 days; then most held, then by name), as many as fit at the row's own width, up to 12, then All types. That is 2 types at 320px, 3 from 360px, 4 at 430px, 6 at 768px, 8 at 1,024px, 10 at 1,280px and 12 from 1,440px. When one type alone would be left over, it shows in place of All types. Each tile is a 4:5 photograph, 56 by 70px in a 72px item, 8px apart, and from 768px 64 by 80px in an 88px item, 16px apart: the newest piece's, in a khadi well at `rounded.md` with nothing on it, and 8px under it the type's name in Small 500, centred, with room for two lines. A full row spreads the room left over across its gaps, so its first photograph starts on the column line and its last ends on the content's right edge. A tile leads to the shop's listing of its type. When one item type alone filters the shop, its tile is marked: a 2px kajal ring 3px out from the photograph, inside the tile's 4:5 box, and its name at 700; a marked type the row has no place for takes the last place before All types. All types is the same tile on khadi, lucide's layout-grid in kajal at 24px (28px from 768px) over its name at 700. It opens every type A to Z, each as its tile and its name with no count, under "Shop by type" in H2 with a 44px Close: a bottom sheet below 768px, four across, and from 768px a dialog 52rem (832px) wide, seven across. A craft's page has no such row.
- **Breadcrumbs:** Small, parents in dust with a kajal underline on hover and 44px targets, a 16px dust chevron between crumbs, the current page in kajal 700 and not linked; a piece's and a policy's trail ends at the parent, since the H1 names the page. On a phone, the parent alone as one 44px back link with a 16px chevron.
- **Pagination:** server-rendered links, one component for the listings and the Blog's index. Previous and Next are outline pills with a 16px chevron 6px from the word, disabled as a sutli edge with dust words. Page numbers are 44px circles 8px apart: the current one a kajal disc with cotton digits at 700, not linked; the others cotton with a 1.5px sutli edge at 500, washing khadi on hover; a gap is a plain ellipsis. On a phone, "Page 1 of 2" in Small dust over a full-width "Next page" outline pill; on the Blog's index the page numbers stay, between Previous and Next as 44px circles with their chevron alone, named "Previous page" and "Next page" for a screen reader (ADR-306).
- **Dot pager:** a piece's photographs on a phone, below 640px under the gallery, where from 640px its thumbnail row takes over, and in the lightbox wherever its controls stand over and under the photograph: centred, 12px under the gallery's photograph and over the lightbox's caption, one 24px button per photograph named "Photo 2 of 4", the current one marked current. Each button's only mark is its drawn dot: the current a 20 by 6px pill, the others 6px sutli dots. Under the gallery, on cotton, the pill is kajal and a dot turns dust under a pointer; in the lightbox, on its dark backdrop, the pill is cotton, a dot turns jute and the focus line is cotton. A piece with one photograph has none, nor arrows in its lightbox, and swiping is never the only way through. The lightbox has no thumbnails.
- **Gallery caption row:** under the gallery, the photograph's caption in Small dust, and at its right View larger: its words in neem at Bold, underlined as a link, with a 20px Maximize icon in neem 8px before them, in one 44px row; a caption too long to share it puts View larger on a line of its own, at the content's left edge.
- **Lightbox:** the whole screen on kajal, one photograph at a time, whole, in its own shape and with no corner, as large as the screen holds it (ADR 0182). On a screen wider than tall (6 to 5, from 35rem wide and 20rem tall) the photograph takes the screen's height between two 9.5rem sides that hold the controls: its place at the left's top, Previous halfway down and its caption at the foot in Small jute; Close at the right's top, Next halfway down and the zoom at the foot. On any other it takes the screen's width, under a row of its place, the zoom from 768px and Close, and over its dots and its caption, centred.
- **Lightbox zoom:** the photograph shown zooms up to four times, by a click, a pinch or a double tap, and by Zoom out and Zoom in: 44px circles with no edge round a cotton icon, khadi under the pointer with a kajal icon, and a sutli icon at either end. Zoomed, the photograph fills the screen, which scrolls to pan it; a mouse drags it and the arrow keys pan it too, and no words say how. The controls stand on it then, each on kajal of its own, and the dots and the caption wait until it is whole again.

### Overlays

- **Sheets and drawers:** one primitive with three sides, all cotton over the 42 percent kajal scrim with no shadow and no blur. Right, the bag drawer from 768px, at most 27.5rem wide with 16px open corners. Left, the menu: five sixths of a phone's screen with 24px open corners, at most 25rem from 768px with 16px corners. Bottom, below 768px for the bag and Shop by type and below 1440px for the filters and sort: the screen's width, at most 85 percent of its height, 24px top corners, with a 40 by 5px jute grabber centred 8px from the top as a cue, not a control. Each has its title in H3 (Shop by type's in H2) with a 44px Close (ringed in drawers and the menu, plain in a phone's bottom sheet), a scrolling body, and actions pinned under a 1px jute rule, except the bag drawer and its sheet, which set their actions in their flow. A sheet slides in from where it lives over 240ms (280ms for the phone menu) and leaves faster; under reduced motion it fades in place.
- **Dialog:** cotton, `rounded.lg`, at most 32.5rem wide, 32px padding, 24px between parts, centred over the scrim, 16px from each side on a phone, scrolling when the screen is shorter; a 56px haldi-soft disc holding a 24px kajal clock; the title in H2, the first sentence in Body kajal and the second in Body dust, 12px apart; the actions large (side by side from 768px, the primary taking the row's width, stacked full width below); and a footnote in Small dust. It fades in with its scrim over 200ms. The store has two dialogs: Shop by type, 52rem wide, and the payment hold running out ("Your 10 minutes are up", "Try paying again" and "Back to bag"). The second is an alert dialog with no Close: the focus starts on "Try paying again", a press on the scrim does nothing, and Escape goes back to the bag.
- **Toast:** only on the bag. A kajal slip at `rounded.thumb`, at least 56px tall, cotton words in Body 500 (a failure with a title, the connection notice, in 700 over its line in Small, as a notice sets them), at most one action ("Undo", in haldi-soft at 700, underlined), and a cotton Close. With the text enlarged on a phone, Undo and Close go together under the words, still at the slip's end. It rises 8px and fades in over 200ms, and fades out without moving.

### The home's sections

The home opens on what just arrived and closes on how the stall works, each part a section of the one page, and shows each photograph once: the plate chooses first, then "Just in" and the type rail, each taking the newest piece no section before it shows, and a type repeating its newest only when every photograph it carries, ten at most, is shown already. The crafts have a page of their own and no section here (ADR 0177).

- **Type rail:** Shop by type, first on the page and the same row as the shop's, All types included, with no tile marked and no "New in" tile, which the header's navigation leads with. Its tiles show the photographs the other sections leave.
- **The plate:** the newest arrival batch in four of its own photographs, each 4:5 in its khadi well with nothing on it, joined to its words by the maker's thread (ADR 0169). The words come first at every width: the chalk aside, the headline in Display, one Lead sentence, then "See the new batch" as the large primary and, only while the craft holds pieces beyond the batch, the craft's link with its count. From 1,024px one box, 1,312 by 500px once the page container is full, holds both: the words in its left 42 percent, centred over the thread, and the photographs from 44 percent on, at four sizes and four heights, 280, 200, 208 and 168px wide at `rounded.lg` for the first and `rounded.tile` for the rest. The box grows under words that need more room, so the thread never meets them, and it ends on a 1,440 by 900px screen. From 640px to 1,023px the photographs follow the words in one waving row, 184, 160, 160 and 140px wide at 768px, `rounded.md` for all but the first. Below 640px three follow, the first 206px wide at 390px beside two at 128px, under the button at the column's width. A batch with three photographs shows three, and one with fewer the first alone, with no thread. The first photograph is the home's LCP image. The section is the Showcase, which any craft can take on another page: there its heading is an H2, its button a large outline pill, since the haldi is the page's own, and it carries no chalk aside.
- **About's opening:** the page's words and six photographs, each 4:5 at `rounded.thumb` in its khadi well with nothing on it, in columns that don't line up (ADR 0175). The words come first at every width, at most 35rem wide: the greeting in chalk, the title in Display, one Lead sentence, then the large primary, as wide as its words; 12px apart, 20px from 768px, and 8px more over the button. Below 640px the photographs follow 32px under them at the column's width, two columns of three, the right one lower, drawn 135px wide and 16px apart in a box of 286 by 574.25px, the lower column 36px down. From 640px they are three columns of two, the middle one lower, drawn 180px wide and 24px apart in a box of 588 by 528px, the lower column 54px down. Each box takes the width it is given, and its photographs, gaps and step scale with it. From 1,024px the box stands at the column's right, half of it wide, from 540px to 588px, and the words at its left, level with its middle and at least 24px away, 64px from 1,440px. The photographs go down one column and then the next, in the operator's order. With the text enlarged, words that can't have 20rem beside the box go over it. With no photographs the words stand alone, and nothing is held empty for them.
- **"Just in at the stall":** an H2, a line in Body dust naming the districts confirmed among the pieces (absent while none is), "See everything new" at the right (a full-width outline pill under the grid on a phone), then the newest pieces the plate does not show as piece cards without the arrival badge or the craft and district: one row of five from 1,024px (ADR 0176), one of four from 768px, two rows of three from 640px, two by two below it. The empty bag and the not-found page carry its five newest without its link, laid out as Similar pieces (ADR 0181). On the not-found page the row reaches into the first screen, so its first two photographs load at once at low priority, and the others wait: every page carries the not-found page, and React would preload a photograph there at any higher priority on every page.
- **Craft tiles:** the crafts under a search that finds nothing, one link a craft: a square photograph at `rounded.lg` with nothing on it, 12px under it the craft's name in H2, in English alone (a craft's own page carries its native name), then its district and state, and under them its count, in Small dust. Three across from 640px, the photograph at `rounded.md` and the name in H3, 20px apart, and five across from 1,024px; two below 640px. The search page shows them from 768px, and the counted pills below it. The crafts index draws each craft as a row, its square photograph first with nothing on it: 96px at `rounded.thumb` on a phone, 128px from 768px and 160px from 1,024px at `rounded.md`; beside it, 16px away (20px from 768px, 24px from 1,024px), the name in H3, a neem map pin before the district and state in Small dust, the paragraph on the craft in Body, and "See 35 pieces" in Body 700 neem with a 20px arrow. The rows lie under 1px jute rules, 20px above and below their photographs (24px from 1,024px), in one column, and in two 48px apart from 1,024px. With the text enlarged the photographs keep their widths and a row's words go under its photograph when they cannot have 7rem beside it, as the posts' rows do. The menu draws them under its navigation's rows, over a 1px jute rule: "Crafts of India" as a 52px row in Lead 700 with the rows' chevron, to the crafts index, then each craft as a 56px row, its photograph at 40px and `rounded.sm` beside its name in Body 500 over its district in Small dust. Every list of crafts, here, in the menu, on the crafts index, in Filters and on the search page, puts the most sold first: pieces sold in the last 90 days, then most held, then by name. A craft with no piece for sale is in none of them.
- **"From the blog":** while the Blog is on, after "Just in at the stall", the section a craft page also ends with (Posts on a craft page), with "See all posts" added: an H2 with that link and an arrow at its right, leading to the Blog's index (a full-width outline pill under the cards on a phone), then the four newest posts as rows, the photograph first (Post card, the photograph-first row), with no summary, 24px under the heading, at every width: the cover 160px from 1,440px, 140px from 1,024px and 128px from 768px, 24px from the words (20px from 1,024px, 16px below), and below 768px a 96px square; two columns from 768px (24px apart, 48px from 1,024px, 64px from 1,440px), the rows 24px apart (32px from 1,024px), and one column below 768px. With the text enlarged the covers keep their widths and a row's words go under its cover when they cannot have 7rem beside it (ADR-317). With no post published the section is not there.
- **"How the stall works":** a neem band at `rounded.lg`, padded 32px (48px from 1,024px): the H2 in cotton at the left, three statements at the right (stacked below 1,024px), each a 44px haldi disc holding a 24px kajal icon, a title in Lead 700 cotton and a sentence or two in Body cotton. The home's three short statements are read from its content file, each with the day the owner confirmed it; none claims how every piece is made. About's are the operator's, under a heading of their own (ADR 0175). A statement that can't have 10rem beside another, as with the text enlarged, goes under it. No chalk in the band.

### Help and the policies

The information pages are prose at the measure with a few drawn parts, every value read from the business record.

- **Support hours:** one line under Help's lead at every size: a 20px kajal clock and "We answer from 8 am to 8 pm IST, every day." in Body kajal.
- **Channel cards:** under the H2 "Ways to reach us", WhatsApp, Email and Phone, three across from 1,024px and one column below 768px: khadi at `rounded.lg`, padded 32px, a 48px cotton disc holding a 24px kajal icon, the channel's name in H3, its value in Body 700, one line in Small dust on what it suits, and an outline pill ("WhatsApp us"). No contact form.
- **FAQ:** native disclosures drawn as cards 12px apart: each question a 72px row in a 1.5px jute frame at `rounded.md`, the question in Lead 700 with a 20px chevron; an open card fills khadi and shows its answer in Body at the measure. "Where's my order?" is open by default, and one question is open at a time: opening another closes it. One set of questions at every size.
- **Grievance officer:** a panel with a 1.5px jute edge at `rounded.lg`, padded 40px: an H2, one sentence and the link to the grievance policy at the left; Name, Email, Address and Response as a term list at the right (a 120px term column in Body dust).
- **Policy menu:** from 1,024px a 280px side menu beside the prose: "Policies" in the Label role in dust, then a 44px row a policy at `rounded.sm` in Body, the current one haldi-soft at 700 with `aria-current="page"`, and under it a help card (a 1.5px jute edge, `rounded.md`, "Still have a question?", the hours and "Help and contact"). Below 1,024px the same links sit in one disclosure drawn as the select field, which needs no script.
- **Policy prose:** a lead paragraph in Lead, then "Last updated 7 October 2026" in Small dust; H2 sections 48px above and 16px below, each with its own anchor (`#returns`); links in running text neem at 700, underlined. The delivery fees are a khadi table at `rounded.md` (52px rows, the value in 700 at the right, "Free" in neem); what can and cannot be returned is a jute-edged panel of rows, each a 28px disc (neem-soft with a neem tick, or khadi with a dust cross) beside a title in Body 700 and its line in Small dust.

### The Blog's index

`/blog`, seven posts a page, the newest first, as the index boards of the canvas "Blog, Ledger" draw it (ADR-306): a ledger, from 1,024px a date column (160px, 180px from 1,440px) down the page's left, and every post's words starting on the one line beside it. The Blog is there only while a post is published: until then its index and every post are not found, its link is in neither the header's navigation, the menu nor the footer, and the home has no "From the blog" (ADR-271).

- **The head:** the trail ("Home", then Blog as the current item; "Back to Home" on a phone); 16px below (8px on a phone), the chalk aside "Chai ke saath!" with the H1 "Blog" 4px under it, and the intro line in Lead kajal at the measure, 16px under the H1 (12px on a phone); from 1,024px the chalk aside and the H1 stand in the date column with the intro line beside them, the two aligned on their foot.
- **Topic pills:** 24px below, from 1,024px starting on the words' line, filter pills that are links, wrapping 12px apart: "All posts", then each topic with a published post, by the name the operator gave it in Admin and in the operator's order, which Move up and Move down set there, a rename or a move showing at the next request (ADR-285), with its count ("Care 3"); a topic with none has no pill, and its page is not found, as is a topic the store has none of. However many topics there are, the pills wrap. The topic shown, or All posts, is on, with its check, and marked current.
- **The feature:** 32px below (48px from 1,024px), the newest post on the page, the index's row drawn larger: from 1,024px the date column, the title in H1 with the summary 16px under it in Lead at 400 in dust, and the cover at 4:3 at `rounded.md` on the right, 320px (420px from 1,440px), its top level with the title; from 768px the cover is 280px beside the words with the date line under the summary; below 768px the title, in H2, shares its row with the cover as a 112px square at `rounded.thumb`, and the summary, at 500 in dust, and the date line follow under them. With the text enlarged the cover keeps its width, and below 768px and from 1,024px it goes under the words when they cannot have 8rem beside it, 12px under the title on a phone and 24px under the summary from 1,024px (32px from 1,440px), the date column kept; it never does at the default size (ADR-319). Its cover is the page's LCP image; its title link stretches over the whole feature.
- **The list:** one jute hairline under the feature, 56px below it from 1,024px (48px from 768px, 40px on a phone), then the page's six other posts as rows (Post card, the index's row), 40px under the hairline (32px below 1,024px), 40px apart (32px from 768px, 28px on a phone), with no rule between them.
- **Pagination:** the listings' own, 48px below the list (40px below 1,024px), when the posts run past a page: Previous, the page numbers and Next at every width, Previous and Next arrow circles on a phone. A page past the last is not found.

### The Blog's posts

A post is prose at the measure, set out as the post boards of the canvas "Blog, Ledger" draw it (ADR-271, ADR-306). From 768px it stands on columns: the text and, on the right, a margin column for its photographs (220px, 24px apart); from 1,024px a meta column on the left too (160px), the margin column 240px; from 1,440px 180px and 320px, 32px apart.

- **The head:** the trail ending at Blog ("Back to Blog" on a phone), with no current item, since the H1 names the post. From 1,024px: in the meta column the byline in 700 kajal ("By ArtisanKatha Editorial"), the date written out and the reading time ("2 min read") in Small dust, one to a line, and 8px under them the topic, a 44px link in Small 700 neem to the index filtered by it, and after it each craft the post names, by its registry name, a 44px link of the same kind to its craft page, 16px apart and wrapping; beside it the title in H1, balanced, with the summary 16px under it in Lead at 400 in dust. From 768px the byline, the date and the reading time go under the summary as one line, 16px apart and wrapping, over the links. Below 768px the summary is at 500 in dust. No chalk aside.
- **The cover:** one of the post's own photographs, cropped to its khadi well, with nothing on it: from 1,024px at 4:3 at `rounded.md` on the right, 320px (420px from 1,440px), its top level with the title; from 768px 260px beside the words; below 768px a 112px square at `rounded.thumb` sharing its row with the title, 16px apart. With the text enlarged it keeps its width and goes under the words when they cannot have 8rem beside it, as the feature's does (ADR-319). It is the page's LCP image. Its credit is a caption under it in Small dust only when its licence asks for attribution; the stall's own photographs carry none.
- **The body:** 64px under the head (48px from 768px, 32px on a phone): the opening, the text before the first H2, its first paragraph of words in Lead; then a section for each H2, 48px below what precedes it (40px below 1,024px). The H2 sits above its text, 16px apart (12px on a phone), in the text's column at the measure. Paragraphs, lists and links are set as the policy prose sets them.
- **Photographs in the body:** each one of the post's own, placed by the operator's "Add photo" as a line of its own, all at one size, which the layout sets and the operator never chooses (ADR-306): a figure at 4:3 in a khadi well at `rounded.md`, cropped to it, with its optional caption 8px under it in Small dust, never on it. From 768px a section's photographs stand in the margin column beside its text, in their order, the first level with the section's first paragraph and the rest 24px apart; the opening's beside the opening; the next section starts below the taller of the text and its photographs. The margin column keeps its width in px at every text size; with the text enlarged the text keeps 20rem beside it, the room a 360px phone gives the text, and when it cannot, it takes the column's room too and the section's photographs go 24px under its text, in their order and at the column's width, the meta column kept. Each H2, the share row and the sources keep the text's width, so a section with no photograph gives the text the column's room the same way. At the default size nothing goes under (ADR-320). Below 768px each stands where its line is, 240px wide on the text's line, 24px from the words around it.
- **The share row:** once a page, 64px below the text (48px below 1,024px), at the measure in the text's column: "Share this post" in Body 700, then 12px below it the pills, 12px apart and wrapping, each an outline button in words, 16px in and 44px tall, with no brand logos. WhatsApp, Facebook, Pinterest and Email are plain links to each service's own share page or a mail app; the browser's own two show only where it can do them, Share (the phone's share menu) first and Copy link last, which reads "Link copied" for six seconds once it has copied, in the same width. 32px below, "Questions about a piece or how to care for it? Message us on WhatsApp." in Body, the link neem 700 and underlined.
- **Sources:** a post that cites any ends its text with them, the craft page's own list: "Sources" in H3, then "All read on 10 October 2026." in Body once when every source was read that day, and each source on its own line, its title linked in neem 700 and its publisher after it in plain text. 48px below the share row, at the measure in the text's column.
- **Pieces in this post:** after the post, 48px below (64px from 1,024px), across the page's content: "Pieces in this post" in H2, then 24px below it the pieces the operator picked, up to eight in the operator's order, as piece cards, four across from 1,024px and two below 640px, wrapping, so every piece picked shows. From 640 to 1,023px the grid is two or three across, whichever leaves the fuller last row, and three on a tie: four pieces sit two by two rather than three and one alone, and one, two, seven and eight go two across, three, five and six three across. Only those the catalogue shows that can be bought appear: a piece sold or taken off sale drops out with no edit to the post. A card of a craft the post names leaves out its craft and district. When the post names one craft, "See all Dokra pieces" leads to its craft page (See all, under Buttons). None while no piece the post picks can be bought.
- **More posts:** after the post and its pieces, 48px below (64px from 1,024px), across the page's content: the section "From the blog" draws (Posts on a craft page, the home's "From the blog") under its own H2, "More posts", with nothing at its right (ADR-307). 24px below it two other posts as rows, the photograph first (Post card, the photograph-first row), each with its summary under its title: the cover 128px from 768px, 140px from 1,024px and 160px from 1,440px, and below 768px a 96px square. Two across from 768px (24px apart, 48px from 1,024px, 64px from 1,440px), one column below; with the text enlarged a row's words go under its cover when they cannot have 7rem beside it, as "From the blog"'s (ADR-317). Those naming one of the post's crafts come first, then those of its topic, then the newest, each group the newest first, never the post itself; the order is the shared package's. None while the post is the only one published.

### A craft's page

A craft's page opens on its chalk aside, its two names, its summary and its figures in columns 1 to 7, with its story and sources, "About Kantha", in columns 8 to 12 while it has no photograph. From 1,024px the words stay in view while the story scrolls, as a piece's buy column does. Below it the story is an open accordion under them, and the figure of pieces for sale is a link to them.

### Posts on a craft page

A craft page ends, after its pieces, whose listing closes with the end panel, with "From the blog" while a published post names the craft (ADR-271): the section step below the pieces, the H2, then 24px below it the newest posts naming the craft as the home's rows, the photograph first, four at most: the home's "From the blog" without its "See all posts". Their rows name the topic alone, since the page names the craft. A craft no post names has no section and no trace of one.

### A piece's reviews page

`/products/<handle>/reviews`, every published review of the section, 8 a page, the newest first, as the canvas "Reviews section" draws it at 1,440 and 390px (ADR-272, ADR-289). It is there only while the piece's page shows "What buyers said", and is kept out of the index and the sitemap.

- **One column** at the measure (640px) at the content's left, at every size: no grid, no buy column, no trail and no chalk aside.
- **The head:** the way back to the piece, a neem link on its own line with a 20px arrow, named by its title; "What buyers said" in H1, 16px under it (8px on a phone); from 10 of the piece's own reviews their average under it in Body 700; and 12px under, in Body dust, "Every review here is from someone who bought that piece from us. We read each one before it goes up. Newest first."
- **The groups:** the page's review cards in the section's groups, "This piece" 32px under the line and "Other Kantha pieces" 40px under it, each heading an H2 with the group's whole count beside it, each group only while it has cards on the page.
- **Pagination:** the listings' own, 48px under the cards and centred under the column, while the reviews run past a page: Previous, the page numbers and Next from 768px; on a phone "Page 1 of 3" over Previous page and Next page. A page past the last is not found.
- **The end:** 32px under, the closing line of the section, "Bought this piece? Review it from your orders once it's delivered." Nothing to buy and no haldi button.

### The account's frame and Your details

Every account page, Orders, an order's page, the write page, Addresses, an address's form and Your details, sits in one frame (ADR-226, ADR-324).

- **The account nav:** Orders, Addresses and Your details. Below 1,440px a row of pills over the page, 8px apart and 32px above it, wrapping rather than scrolling, the current pill edged in kajal with its words at 700. From 1,440px a 256px sidebar, 64px from the page: pill-shaped links at least 48px tall, 4px apart, each with its 20px icon, the current one on khadi.
- **Sign out, once at every width:** from 1,440px the sidebar's last link, 12px under a jute rule under the nav, drawn as the nav's links are; below 1,440px the last section of Your details, so no account page ends with it. Either is a form posting the sign-out action, which works before any script runs.
- **Your details:** at the measure, "Your details" in H1, then its sections 48px apart, each heading an H2 in the H3 role, as an order page's sections are: "Name and phone", "Email", "How you sign in", "Your data", and last, below 1,440px only, "Sign out": "You're signed in as priya@example.com in this browser." in Body kajal 12px under its heading, the address breaking where it must, and 12px under that the ringed Sign out button at its own width, a quiet action rather than a form's main button. From 1,440px the section is hidden, since the sidebar holds Sign out.
- **How you sign in:** one card per way in, 12px apart, each a 1px jute edge on cotton at `rounded.md`, 20px padding (24px inline from 768px), its parts in a row that wraps, 16px apart: a 24px mark (Google's own G, or a kajal lock), the name in Body 700 over one line in Small dust, and the action at the row's end, under the words once they can't keep 15rem. Google, connected: "Signs you in as priya@example.com." and a 20px neem check before "Connected" in Body. Not yet: "Not used yet. Connect the Google account for priya@example.com." and Connect Google as a ringed button; back from a Google account with another email, or a run that didn't finish, the refusal notice across the card under them, and Connect Google takes the focus. Password, only for an account that has one: "We'll email you a link to choose a new one. Saving it signs you out everywhere else." and Change password as a ringed link. Pressed, the card opens its step across it: "The link goes to" the email in Body 700, the security check, then Send the link as an outline main button with Cancel after it. Once sent, a success notice across the card names the email and the minutes the link works.

### The account's orders

The account's first page, in the account's frame: "Your orders" in H1, the orders 32px under it, ten at a time and newest first, with "Show older orders" centred under them while older ones follow (ADR-226, ADR-329).

- **One even card per order,** the same at every stage and width: a 1px jute edge on cotton at `rounded.md`, 20px padding (24px inline from 768px), 12px between cards. In one row, 16px apart (24px from 768px): the photo slot, the words, and a 20px dust chevron-right centred on the card; with the text enlarged the photo slot, the chevron and a phone's side padding keep their px sizes, and the words go under the photo slot when they cannot have 8rem beside it, as an order page's lines do.
- **The photo slot:** pinned to the card's top, one photograph at 4:5, 64 by 80px (72 by 90px from 768px), in a khadi well at `rounded.thumb`: the first piece that has one, decorative, or an empty well. Every card has it, so the photographs and the words line up from card to card.
- **The words,** one column, 4px apart: "Order AK-1042" in H3 with "3 pieces, ₹4,912.63" in Small dust on its baseline 12px after it; the order stage's 20px icon 8px before one sentence in Body 500 kajal ("On its way, reaching you 7 to 11 October.", "Delivered on Sunday 11 October.", "Coming back to us.", "Cancelled."); then in Small dust the first piece with how many more, counted in pieces, and the day it was placed ("Sky Blue Floral Diary and 2 more, placed Tuesday 28 October.").
- **An order that can't be shown** keeps its place: the same card with its number in H3 and, 4px under it in Small dust, "We can't show this order just now. Message us with its number, and we'll help." It has no photo slot, no chevron and no link.
- **Pieces to review:** 8px under the words while delivered pieces wait for a review, a haldi-soft fact tag, "1 piece to review" or "2 pieces to review", a declined review counted, as the order's next step counts them. Nothing while none waits.
- **One link:** "Order AK-1042" stretches over the card, one tab stop with its ring round the card, the title underlining under the pointer. No View order button, and "Download invoice" is the order page's alone.

### The account's addresses

The addresses checkout offers first, in the account's frame (ADR 0136).

- **The page:** "Addresses" in H1, "Checkout offers these first, with the default chosen for you." in Body dust 8px under it, and "Add an address" as an outline button with a 20px plus at the heading's right, under it when the row can't hold both. 32px under, one card per address, two across from 768px and 16px apart, the default first: a 1px jute edge on cotton at `rounded.md`, 20px padding (24px inline from 768px), its parts 16px apart. The default carries a khadi tag over the address, at least 28px tall, a 16px check 6px before "Default" in Small 500. The address in Body kajal, the name in 700 and each line under it, breaking where it must. At the card's foot: Edit as a ringed link, then Make default as a neem link button on every card but the default, and at the right a 44px plain bin, named for the address it deletes. The bin is a native disclosure: open, it washes khadi and "Delete this address?" in Body stands 8px under it with "Yes, delete" as an outline button. 24px under the cards, "If you change or delete an address, your past orders keep the address they went to." in Small dust. With no address, the empty state's panel: "No addresses yet" and "Add the address you send parcels to.", and the heading's button is the page's one action.
- **An address's form:** "Addresses" as a flush neem link after a 20px arrow-left, "Add an address" or "Edit the address" in H1 16px under it, and the form 32px under that at the measure: the checkout's address fields in their order, the mobile number under the names, the city and state filled in from the PIN code. 24px under them a 44px check row, "Make this my default address", its words in 700 while ticked; where the box would change nothing, a Body dust line in its place: "Your first address becomes your default, which checkout chooses for you." or "This is your default address, which checkout chooses for you." 32px under, Save address as a large main button with Cancel after it. A refused save keeps every field, and the error summary takes the focus above the form.

### The loader and empty states

Every page shows the loader until all of it is ready (ADR 0159): the mark at 72px, alone in the middle of what the screen has left under the header, with no words. A screen reader hears "Loading". Its disc and क stand still while the ring's 20 stitches sew themselves round clockwise from 12 o'clock, once in 2s: each stitch comes up from 20% to full in 0.1s, a tenth of a second after the one before it, holds until half the round has gone, and falls back in 0.1s. Under reduced motion the ring stands whole and still. The header stays, and the footer starts below the screen; the checkout's loader has the checkout's reduced header and no footer. A search shows the loader too, on the search page itself and from any other (ADR 0165). A sort, a filter or another option of a piece keeps the page in place while the new one comes. There are no skeletons.

An empty state is a panel with a 1px jute edge at `rounded.lg`, 40px padding (24px on a phone), left-aligned in the page's column: an optional 64px khadi disc holding a 24px icon, the page's chalk aside where it has one, the heading in H2 (the empty bag's is its page's one H1), one sentence at the measure, one action, and the empty bag's link to the crafts beside it. For a day after an order whose page the browser never showed, a success notice with a 20px circle-check stands 24px over the empty bag's panel: "Your last order, AK-1042, is placed." in Body 700 over "See your order", a link in Small.

### The mark, the sticker and the chalk (signature)

- **The mark:** the haldi disc, a ring of running stitches (kantha) and the Devanagari "क" of Yatra One, all in kajal: one inline SVG, the क the font's own outline, so no font carries it. Three cuts by size: from 48px the full mark (27 stitches); from 24 to 47px a heavier cut (20 stitches, a slightly larger क), which every lockup draws, and the page loader at 72px; under 24px the क alone on the disc, which `icon.svg` and the 16px favicon carry. Sizes: 44px (the footer from 768px), 40px (the header from 768px and the phone footer), 32px (the phone header and the menu). From 768px the wordmark sits beside it, 12px away at 44px, 10px at 40px and 8px at 32px; below 768px the mark stands alone. The favicon, the app icons and the emails' header carry it too (ADR-249).
- **The sticker:** the one tilted label a page may carry: a haldi pill padded 8px by 20px, the page's chalk aside in kajal Kalam, rotated -6 degrees as a static tilt, over the hard 3 by 4px kajal offset. Not a link and not focusable. In the first release only the not-found page carries one ("Arre!").
- **The chalk aside:** Kalam 700 at 22/26 in neem, marked `lang="hi-Latn"`, straight wherever it sits, one string a page state from a closed list ("Ek dum fresh!" over the home's newest batch, "Achha chunaav!" on a piece's page that can still be bought, "Aaiye, dekhiye!" over a craft's name on its page, "Thaila khaali hai" over the empty bag, "Kuch nahi mila" over a search with no match, "Shukriya ji!" over the order's number on the confirmation, "Chai ke saath!" over the Blog's index).
- **The maker's thread:** one neem line that starts under a showcase's words, runs behind its photographs and never over them, and ends in the craft's own tool. It is drawn as the craft is made: kantha's is a running stitch from a knot to a kajal needle, 15px stitches 10px apart, and dokra's the wax wire wound round a model before it is cast, from its loops to a coil. Every other craft, and a batch of several, has the stitch of the mark's ring from a knot to a knot, until a line of its own is drawn. It is 3.5px wide from 1,024px, and 3px with 12px stitches 8px apart below it, at every size of the drawing. It stands still, it is hidden from a screen reader, and only a showcase has it.

### Emails

- **The email frame:** one frame for every email, light only, kajal on cotton, every word in the system sans (no Bricolage, no chalk), since a mail app loads neither face: a column of at most 600px, padded 40px above and 32px at the sides, 16px at the sides on a phone; the 40px mark beside the lowercase wordmark in 20px 700; 32px under them the heading at 30px 700, then the body's paragraphs 12px apart, links neem and underlined; 40px under them a 1px jute rule, and 24px under it the footer in Small dust: "Questions? Reply to this email or WhatsApp us on" the number, which stays on one line, then the support hours. A long address or link breaks rather than widen the column.
- **The code email:** the code email's six digits stand alone in a khadi box at `rounded.md`, padded 16 by 24px, 32px 700 with 8px between the digits: never a link, and never in the subject or the preview.
- **The order emails:** the confirmation, the shipped email, the cancelled email and the operator's alert carry the order in one khadi panel at `rounded.md`, padded 20 by 24px (16px all round on a phone), 24px under the opening paragraph. Each line: the piece's photograph 64px wide at `rounded.thumb`, pinned to the top, in its own shape until the store can crop it, or an empty 64px slot when it has none; 16px from it the title in Body 500, with the line's amount at the right in Body 700 with tabular figures, which never breaks; 4px under the title one Small dust line with the option, the count, "made to order" and what is included. Lines sit 16px apart. In the confirmation a 1px jute hairline follows 16px under the last line, then 16px under it the sums in Body, 4px apart, each amount at the right: Subtotal, Discount while there is one, Delivery ("Free" at nought), "Pieces taken out" or "Not paid yet" on an order edited since it was paid, Total in Body 700, then "Prices include taxes." in Small dust. The shipped email's, the cancelled email's and the alert's panels hold the lines alone; the cancelled email's sits under its opening paragraphs, with no subheadings. The refund email has no panel: a refund can be part of an order, so one paragraph names the amount, the order and where it goes, with a cash refund's UTR. The body goes on under subheadings at 18px 700, 28px above and 8px over their words ("Delivery", "Payment", "What happens next"; the shipped email's "Your order and invoice", Payment there only for cash on delivery; the alert's "Deliver to"), the address as the parcel's label reads it. Each email ends its body with its one haldi pill, 24px under the last paragraph or the panel: kajal words at 16px 700, 48px tall with 28px at the sides, "See your order" in the confirmation, the cancelled email and the refund email, "Track your parcel" in the shipped email and "Open the order in Admin" in the alert. Under the order link in a shopper's email, "The link works for 7 days. After that, sign in to see it in Your orders." in Small dust: 8px under the "See your order" pill, as the body's last line, or 4px under the shipped email's "See your order", a neem Body 700 link, before its pill. The alert links to Admin and has no such line.
- **The tax invoice:** an A4 PDF with 48pt margins in Bricolage Grotesque 400 alone, in black, labels and notes at 60% opacity, and no colour of the store's, since it is printed: the title 18pt with "Original for recipient" under it, the trade name 12pt, a declared piece's name 10.5pt, Body 9pt, labels and notes 7.5pt, line height 1.3, tabular figures, every amount with its paise. The total sits under a 0.5pt rule at 10.5pt. Each section counts its own pages ("Page 1 of 2") in the bottom margin, and the parcel's Legal Metrology declaration takes a page of its own after the invoice. A credit note is drawn the same: "Credit note" at 18pt with no copy line, its details naming the invoice it corrects with that invoice's date and the reason, its lines counting only the pieces that came back, and no declaration. A cancelled invoice keeps its number and its lines, says Cancelled in its details and in every page's running head, and has no declaration.

### Named Rules

**The Nothing On The Photograph Rule.** Badges, names, prices, hearts and actions sit below the photograph in fixed slots. Every photograph of a piece is drawn at 4:5 in its khadi well, cropped round its middle, wherever it stands: a card, the gallery and its thumbnails, Shop by type, the bag, an order (ADR 0183). A photograph taken at 4:5 is seen whole there, and the lightbox shows each one whole, in its own shape, with its controls on it only while it is zoomed. A craft's own photographs keep their shapes.

**The Stated Not Urged Rule.** Stock is written in digits from real counts ("3 left", never above five), with a rani dot and no pressure. The payment hold the shopper started is the only clock on the site.

**The Colour Only Press Rule.** Pressed and hovered states change colour only, in 120ms. Nothing lifts, sinks, bounces or grows when a person presses it.

## Do's and Don'ts

### Do:

- **Do** fill the one action in a view with haldi (`haldi`, #F2B035), and set its words in kajal.
- **Do** keep rani for the arrival badge, the last-few dot and errors.
- **Do** put every photograph in a khadi well with its radius (16px on a card), and keep badges, names, prices and actions below it. The lightbox alone shows a photograph in its own shape, on its near-black ground, with no corner.
- **Do** edge every control (fields, checkboxes, radios, the stepper, pills and ringed icon buttons) in sutli at 1.5px, and lift every drawer, sheet and dialog with the kajal scrim at 42 percent.
- **Do** use the one hard offset (3 by 4px kajal) under the one tilted sticker, and nowhere else.
- **Do** round what you press into a pill, and soften corners as things grow (8, 12, 16, 20, 24px).
- **Do** set the craft and district first on a card, in Small dust, before the name.
- **Do** set every price in Bricolage 700 with tabular figures: ₹1,250, ₹13,100, with "incl. GST" after a piece's price on its page.
- **Do** underline every link in running text, in neem, 1px at a 4px offset.
- **Do** keep every control at 44px or more, every field at 52px, and the focus ring on every one: a 2px kajal line with a haldi-soft halo.
- **Do** give an icon its words, on screen or for a screen reader, and the colour of the words beside it.
- **Do** mark the chalk `lang="hi-Latn"` and a craft page's Bengali name `lang="bn"`.
- **Do** set an explicit line height on every text role.
- **Do** read 05 before changing a value, change it there, and regenerate this file.

### Don't:

- **Don't** write in haldi on a light ground, or set rani text on khadi, rani-soft or haldi-soft.
- **Don't** use white or true black anywhere: cotton is the lightest colour and kajal the darkest.
- **Don't** use a soft drop shadow, a blurred shadow, a gradient, gradient text or `backdrop-filter`; lift with the ground or the scrim instead.
- **Don't** offset a button or a card; the offset belongs to the sticker.
- **Don't** put a badge, words, a button or a heart on a photograph.
- **Don't** fill an icon to show that it is on, use a wordless main action, or draw haldi lines on a light ground.
- **Don't** put more than one chalk aside in a page's body, a name or a count in chalk, or chalk on a button, a price, a fact, an error or a policy.
- **Don't** write "Selling fast", "Hurry" or "Sirf N bache", or run any clock but the payment hold.
- **Don't** strike through a price that was never charged.
- **Don't** use a kicker or eyebrow above a heading (the "Confirming now" pill is a status, not a kicker), section numbers, dots between meta, or an em dash.
- **Don't** use a Tailwind default colour, `text-sm`, `rounded-full`, `shadow-md`, `ease-in-out` or `dark:`. They are removed from the theme, and the lint rejects them.
- **Don't** use `animate-pulse`, `animate-ping` or `animate-bounce`, draw a skeleton, lift a card on hover, animate a section's entrance, or stage an orchestrated motion moment.
- **Don't** remove the outline with `outline-none`, or draw a second ring with `ring-*`.
- **Don't** draw a progress bar with a filled track: the order timeline is dots and dashed jute.
- **Don't** clamp or truncate a piece's name.
- **Don't** add a dark theme; the store is light only, by decision.
- **Don't** use AI-generated or stock imagery, or kraft paper, mandalas, paisley or folk-art textures as decoration.
