import { formatIndianMobile, whatsAppHref } from "@artisankatha/shared"
import {
  Body,
  Column,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Link,
  Preview,
  Row,
  Section,
  Text,
} from "react-email"
import type { CSSProperties, ReactNode } from "react"

import { linkStyle } from "./parts"
import { EMAIL_COLOURS, EMAIL_FONTS } from "./theme"

// The frame every email shares: the store's mark, a PNG on the storefront, beside the wordmark in
// bold, then the template's heading and body, then a footer that says how to ask, from the
// business record. Light only, kajal on cotton, the system sans for every word, and no chalk,
// since a mail app loads neither face (DESIGN.md, The Chalk Is Warmth Rule). React escapes every
// value, so data renders as text.

export type EmailBusiness = Readonly<{
  trade_name: string
  support: Readonly<{ email: string; whatsapp: string; hours: string }>
}>

export type EmailFrame = Readonly<{
  business: EmailBusiness
  /** The mark's PNG on the storefront, at EMAIL_MARK_PATH. */
  markUrl: string
}>

type EmailLayoutProps = Readonly<{
  preheader: string
  heading: string
  frame: EmailFrame
  children: ReactNode
}>

const FRAME_CLASS = "frame"

// A phone narrows the frame's sides to the store's 16 px gutter, on the one cell that holds the
// padding. A mail app that drops the rule keeps the wider sides. iOS Mail's own links on a time or
// a number keep the line's colour.
const STYLE = [
  `@media (max-width: 480px) { .${FRAME_CLASS} { padding: 32px 16px !important; } }`,
  "a[x-apple-data-detectors] { color: inherit !important; text-decoration: none !important; }",
].join(" ")

const body: CSSProperties = {
  margin: 0,
  backgroundColor: EMAIL_COLOURS.cotton,
  color: EMAIL_COLOURS.kajal,
  fontFamily: EMAIL_FONTS.sans,
  fontSize: "16px",
  lineHeight: "25px",
  // A long address or link breaks rather than widen the column on a phone.
  overflowWrap: "anywhere",
  wordBreak: "break-word",
}
const container: CSSProperties = { maxWidth: "600px" }
const frameCell: CSSProperties = { padding: "40px 32px" }
// The wordmark and the heading name their colour and face, which Outlook doesn't take from the
// body.
const wordmark: CSSProperties = {
  margin: 0,
  color: EMAIL_COLOURS.kajal,
  fontFamily: EMAIL_FONTS.sans,
  fontSize: "20px",
  lineHeight: "25px",
  fontWeight: 700,
  letterSpacing: "-0.01em",
}
const headingStyle: CSSProperties = {
  margin: "32px 0 12px",
  color: EMAIL_COLOURS.kajal,
  fontFamily: EMAIL_FONTS.sans,
  fontSize: "30px",
  lineHeight: "33px",
  letterSpacing: "-0.02em",
  fontWeight: 700,
}
// React Email's Hr draws its own grey top border: the jute one takes its place.
const rule: CSSProperties = { margin: "40px 0 24px", borderTop: `1px solid ${EMAIL_COLOURS.jute}` }
const footer: CSSProperties = {
  margin: 0,
  color: EMAIL_COLOURS.dust,
  fontSize: "14px",
  lineHeight: "20px",
}

export function EmailLayout({ preheader, heading, frame, children }: EmailLayoutProps) {
  return (
    <Html lang="en-IN">
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="format-detection" content="telephone=no, date=no, address=no, email=no" />
        <meta name="color-scheme" content="light" />
        <meta name="supported-color-schemes" content="light" />
        <style>{STYLE}</style>
      </Head>
      <Preview>{preheader}</Preview>
      {/* React Email's Body says "en" unless told: the page's language goes on it too. */}
      <Body lang="en-IN" style={body}>
        <Container style={container}>
          {/* The padding sits on this cell of ours, which the phone rule reaches. */}
          <table role="presentation" width="100%" border={0} cellPadding={0} cellSpacing={0}>
            <tbody>
              <tr>
                <td className={FRAME_CLASS} style={frameCell}>
                  <Masthead name={frame.business.trade_name} markUrl={frame.markUrl} />
                  <Heading as="h1" style={headingStyle}>
                    {heading}
                  </Heading>
                  {children}
                  <Hr style={rule} />
                  <Footer support={frame.business.support} />
                </td>
              </tr>
            </tbody>
          </table>
        </Container>
      </Body>
    </Html>
  )
}

/** The mark beside the wordmark: the trading name in lowercase, as the store's lockup writes it. */
function Masthead({ name, markUrl }: { name: string; markUrl: string }) {
  return (
    <Section>
      <Row>
        <Column style={{ width: "50px", verticalAlign: "middle" }}>
          {/* The wordmark beside it names the store, so the mark has no words of its own. */}
          <Img src={markUrl} alt="" width="40" height="40" style={{ display: "block" }} />
        </Column>
        <Column style={{ verticalAlign: "middle" }}>
          <Text style={wordmark}>{name.toLowerCase()}</Text>
        </Column>
      </Row>
    </Section>
  )
}

/**
 * How to ask: reply, or WhatsApp the number, which stays on one line to be read and dialled whole.
 */
function Footer({ support }: { support: EmailBusiness["support"] }) {
  return (
    <Text style={footer}>
      Questions? Reply to this email or WhatsApp us on{" "}
      <Link href={whatsAppHref(support.whatsapp)} style={{ ...linkStyle, whiteSpace: "nowrap" }}>
        {formatIndianMobile(support.whatsapp)}
      </Link>
      , {support.hours}.
    </Text>
  )
}
