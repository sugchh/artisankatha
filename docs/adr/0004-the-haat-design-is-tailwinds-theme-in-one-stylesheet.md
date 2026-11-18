---
status: accepted
---

# The Haat design is Tailwind's theme, in one stylesheet

The storefront is styled with Tailwind CSS 4.3.5, through its PostCSS plugin. The colours, text sizes, corners and widths of the Haat design are theme variables in one file, `apps/storefront/src/app/theme.css`, which the root layout imports. Bricolage Grotesque, the stall's typeface, is one font file that the storefront serves itself. The owner chose the release and the typeface's arrival on 18 November 2026.

## Considered options

- Tailwind CSS 4.3.3, the old repo's release. It is two patch releases behind 4.3.5.
- Plain CSS with custom properties and no Tailwind. Each page would write its own rules for spacing and widths, and the old repo's components, which use Tailwind's class names, would be harder to compare with.
- Tailwind's own colours and sizes beside the Haat names. A page could then use a colour that the design doesn't have.
- The typeface from Google Fonts. Each shopper's browser would ask a third party for the file.
- The system's typeface until round 2. The home page would not look like the stall, and the speed numbers would leave the font out.
- A dark theme. The Haat design is light only, by the owner's decision.

## Consequences

- A colour, a text size, a corner size and a breakpoint exist only under their Haat names, such as `bg-cotton`, `text-kajal`, `text-h1`, `rounded-pill` and `md:`. Tailwind writes no CSS for a class outside the theme, such as `bg-red-500` or `text-sm`, and gives no warning. A class that needs no theme variable, such as `rounded-full`, still works. A check that fails on such classes comes in round 2.
- `theme.test.ts` reads the colours from `theme.css`. It holds five pairs of words and ground to the contrast that the Haat design gives, and it fails when haldi could pass as a colour for words. A changed colour fails the check before a shopper sees it.
- The page declares `color-scheme: light`, so the browser draws its own controls and scrollbars light as well.
- The storefront supports the browsers that Tailwind CSS 4 supports: Chrome 111, Safari 16.4 and Firefox 128, or newer.
- The font file loads with `display: optional`. A browser that doesn't have the file in time keeps the fallback for that page view, so no text moves. The fallback is Arial, scaled to Bricolage's measurements.
- Kalam, the hand of the chalk aside, isn't loaded yet. It arrives with the first chalk aside.
- Tailwind and its plugin are development dependencies. They run in the build, and the browser gets one stylesheet of about 8 KB.
