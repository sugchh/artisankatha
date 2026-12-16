import { BUSINESS, type CatalogProductDTO } from "@artisankatha/shared"
import Link from "next/link"
import type { ReactNode } from "react"

import { POLICY_LINKS } from "@/components/layout/navigation"
import { AccordionSummary } from "@/components/ui/accordion-summary"
import {
  COUNTRY_OF_ORIGIN,
  SELLER_DETAIL_TERMS as TERMS,
  TAX_NOTE,
  netQuantity,
} from "@/lib/declaration"
import { factRow, factTerm, factValue, tallLink, tallSmallLink } from "@/lib/layout"
import { policySentences, type ProductVariant } from "@/lib/product"
import { phoneText } from "@/lib/seller"

// The two closed rows under "About this piece" (DESIGN.md, A piece's page), each a native
// disclosure between jute rules: "Delivery and returns", from the piece's own facts and the
// business record, and "Seller details", what the Legal Metrology Rules ask for beside a piece,
// with who to complain to. Their words are in the page's HTML whether a row is open or not.
function Row({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group border-b-1 border-jute">
      <AccordionSummary>{title}</AccordionSummary>
      <div className="max-w-measure pb-6">{children}</div>
    </details>
  )
}

/** A seller's fact: its term in a 200 px column from 768 px, 120 px on a phone, and its value. */
function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className={`${factRow} gap-x-3`}>
      <dt className={`${factTerm} md:basis-50`}>{term}</dt>
      <dd className={factValue}>{children}</dd>
    </div>
  )
}

export function PieceRecord({
  piece: { product, facts },
  variant,
  price,
}: {
  piece: Pick<CatalogProductDTO, "product" | "facts">
  variant: Pick<ProductVariant, "sku">
  /** The variant's price as the page writes it. */
  price: string
}) {
  const policy = policySentences(facts)
  const { support, grievance_officer: officer } = BUSINESS
  return (
    <div className="mt-6 border-t-1 border-jute">
      <Row title="Delivery and returns">
        <p>{policy.returns}</p>
        <p className="mt-4">{policy.cod}</p>
        <p className="mt-4">
          You can cancel {BUSINESS.cancellation_rule}. Contact us to cancel, or read{" "}
          <Link
            href={POLICY_LINKS["delivery-and-returns"].href}
            className={`${tallLink} font-bold`}
          >
            Delivery and returns
          </Link>
          .
        </p>
      </Row>
      <Row title="Seller details">
        <p>{BUSINESS.legal_maker_line}</p>
        <dl className="mt-4 grid gap-y-3 text-small">
          <Fact term={TERMS.generic_name}>{product.type.value}</Fact>
          <Fact term={TERMS.net_quantity}>{netQuantity(facts)}</Fact>
          <Fact term={TERMS.mrp}>
            <span className="font-bold tabular-nums">{price}</span> {TAX_NOTE}
          </Fact>
          <Fact term={TERMS.country_of_origin}>{COUNTRY_OF_ORIGIN}</Fact>
          <Fact term={TERMS.consumer_care}>
            {support.email}, {phoneText(support.phone)}, {support.hours}
          </Fact>
          <Fact term={TERMS.grievance_officer}>
            <Link href={POLICY_LINKS.grievance.href} className={tallSmallLink}>
              {officer.name}
            </Link>
            , {officer.designation}, {officer.email}
          </Fact>
          {variant.sku ? <Fact term={TERMS.sku}>{variant.sku}</Fact> : null}
        </dl>
      </Row>
    </div>
  )
}
