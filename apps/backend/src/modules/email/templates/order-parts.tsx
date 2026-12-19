import {
  ORDER_EMAIL_LINK_DAYS,
  PRICES_INCLUDE_TAXES,
  addressLines,
  formatINR,
  formatWindowWithWeekdays,
  lineWords,
  pieces,
  summaryRows,
  type DeliveryPromise,
} from "@artisankatha/shared"
import { Button, Column, Heading, Hr, Img, Link, Row, Section, Text } from "react-email"
import { Fragment, type CSSProperties, type ReactNode } from "react"

import type { OrderEmailData } from "./order-data"
import { PANEL_CLASS, linkStyle, paragraph, small, text } from "./parts"
import { EMAIL_COLOURS, EMAIL_RADII } from "./theme"

// The parts the order emails are made of, as the old store's email boards draw them (ADR 0139):
// bold subheadings, the order's lines and its sums in a khadi panel with a jute hairline before the
// totals, the delivery address as the parcel's label reads it, the window in the emails' words,
// one haldi pill for the email's main action, and the order's signed link with how long it works
// (ADR 0145). A line reads as on the order's page: the photograph in a 64 px slot, the title in
// Body 500 with its words in one Small line under it, and the amount in Body 700 at the right.

type Items = OrderEmailData["items"]

/** The order's pieces, every line's quantity counted: "3 pieces". */
export function orderPieces(items: Items): string {
  return pieces(items.reduce((sum, item) => sum + item.quantity, 0))
}

/** What a preheader names: the one line's title, or the pieces counted. */
export function orderSummary(items: Items): string {
  return items.length === 1 ? items[0]!.title : orderPieces(items)
}

/** When the parcel should come: "should reach you between Saturday 24 and Tuesday 27 October". */
export function shouldReachYou(promise: DeliveryPromise): string {
  return `should reach you ${formatWindowWithWeekdays(promise.window_start, promise.window_end)}`
}

const subheading: CSSProperties = {
  ...text,
  margin: "28px 0 8px",
  fontSize: "18px",
  lineHeight: "26px",
  letterSpacing: "-0.01em",
  fontWeight: 700,
}

/** A section's heading inside the body. */
export function Subheading({ children }: { children: ReactNode }) {
  return (
    <Heading as="h2" style={subheading}>
      {children}
    </Heading>
  )
}

const panel: CSSProperties = {
  backgroundColor: EMAIL_COLOURS.khadi,
  borderRadius: EMAIL_RADII.md,
  padding: "20px 24px",
}

/**
 * The khadi panel that holds an order's lines and sums. Its padding sits on the cell, the one place
 * Outlook keeps it, which the frame's phone rule narrows through its class.
 */
export function Panel({ children }: { children: ReactNode }) {
  return (
    <table
      role="presentation"
      width="100%"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      style={{ margin: "24px 0 12px", borderCollapse: "separate" }}
    >
      <tbody>
        <tr>
          <td className={PANEL_CLASS} style={panel}>
            {children}
          </td>
        </tr>
      </tbody>
    </table>
  )
}

// React Email's Button keeps its padding in Outlook. Its words sit on a 19.2 px line, 120 % of
// 16 px, so 14.4 px above and below make the pill 48 px tall.
const pill: CSSProperties = {
  ...text,
  backgroundColor: EMAIL_COLOURS.haldi,
  borderRadius: EMAIL_RADII.pill,
  fontSize: "16px",
  fontWeight: 700,
  padding: "14.4px 28px",
}

/** The email's one haldi pill, in kajal words, for its main action. */
export function Action({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Section style={{ margin: "24px 0 8px" }}>
      <Button href={href} style={pill}>
        {children}
      </Button>
    </Section>
  )
}

/**
 * The order's signed link and how long it opens the order (ADR 0145): the email's pill, or a neem
 * link at 700 where the pill is another action's, with one Small line under it that says where the
 * order is once the link has run out. Every order is an account's, so it stays in Your orders.
 */
export function EmailOrderLink({ href, pill = true }: { href: string; pill?: boolean }) {
  return (
    <>
      {pill ? (
        <Action href={href}>See your order</Action>
      ) : (
        <Text style={{ ...paragraph, margin: "0 0 4px" }}>
          <Link href={href} style={{ ...linkStyle, fontWeight: 700 }}>
            See your order
          </Link>
        </Text>
      )}
      <Text style={small}>
        {`The link works for ${ORDER_EMAIL_LINK_DAYS} days. After that, sign in to see it in Your orders.`}
      </Text>
    </>
  )
}

const body: CSSProperties = { ...text, margin: 0, fontSize: "16px", lineHeight: "25px" }
const title: CSSProperties = { ...body, fontWeight: 500 }
const lineWordsStyle: CSSProperties = { ...small, margin: "4px 0 0" }
// An amount keeps its figures in columns and on one line: the frame lets a long word break
// anywhere, which must never split a number.
const figures: CSSProperties = {
  textAlign: "right",
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
  overflowWrap: "normal",
  wordBreak: "normal",
}
const lineAmount: CSSProperties = { ...body, ...figures, fontWeight: 700 }
// The amount's cell hugs its amount, so the words take the rest of the row.
const amountCell: CSSProperties = { width: "1%", whiteSpace: "nowrap", paddingLeft: "16px" }
// React Email's Hr draws its own grey top border: the jute one takes its place.
const hairline: CSSProperties = {
  margin: "16px 0",
  borderTop: `1px solid ${EMAIL_COLOURS.jute}`,
}

/**
 * The order's lines inside the panel, 16 px apart: the photograph at the top of its 64 px slot,
 * which stays empty for a line without one, so every title starts on one edge; the title, its
 * words under it, and the line's amount.
 */
export function EmailItems({ items }: { items: Items }) {
  return (
    <>
      {items.map((item, index) => {
        // The space between lines sits on the cells, where Outlook keeps it.
        const cell = (style: CSSProperties): CSSProperties => ({
          verticalAlign: "top",
          paddingTop: index > 0 ? "16px" : 0,
          ...style,
        })
        return (
          <Row key={index}>
            <Column width="64" style={cell({ width: "64px" })}>
              {item.image_url ? (
                // The title beside it names the piece. Only its width is set, so a photograph of
                // any shape keeps it.
                <Img
                  src={item.image_url}
                  alt=""
                  width="64"
                  style={{ display: "block", borderRadius: EMAIL_RADII.thumb }}
                />
              ) : null}
            </Column>
            <Column style={cell({ paddingLeft: "16px" })}>
              <Text style={title}>{item.title}</Text>
              <Text style={lineWordsStyle}>{lineWords(item)}</Text>
            </Column>
            <Column style={cell(amountCell)}>
              <Text style={lineAmount}>{formatINR(item.total_paise)}</Text>
            </Column>
          </Row>
        )
      })}
    </>
  )
}

/**
 * The sums under the lines, after a jute hairline: the rows that add up, the discount's only when
 * there is one and delivery as "Free" at nought, then the total and the tax line.
 */
export function EmailTotals({ totals }: { totals: OrderEmailData["totals"] }) {
  const rows = [
    ...summaryRows(totals).map(({ label, amount }) => ({ label, amount, weight: 400 })),
    { label: "Total", amount: formatINR(totals.total_paise), weight: 700 },
  ]
  return (
    <>
      <Hr style={hairline} />
      {rows.map(({ label, amount, weight }) => (
        <Row key={label}>
          <Column style={{ paddingBottom: "4px" }}>
            <Text style={{ ...body, fontWeight: weight }}>{label}</Text>
          </Column>
          <Column style={{ ...amountCell, paddingBottom: "4px" }}>
            <Text style={{ ...body, ...figures, fontWeight: weight }}>{amount}</Text>
          </Column>
        </Row>
      ))}
      <Text style={small}>{PRICES_INCLUDE_TAXES}</Text>
    </>
  )
}

/** The delivery address as the parcel's label reads it, one paragraph of lines. */
export function EmailAddress({ address }: { address: OrderEmailData["address"] }) {
  return (
    <Text style={paragraph}>
      {addressLines(address).map((line, index) => (
        <Fragment key={index}>
          {index > 0 ? <br /> : null}
          {line}
        </Fragment>
      ))}
    </Text>
  )
}
