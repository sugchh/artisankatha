import {
  CRAFTS,
  GST_RATE_CLASSES,
  INDIAN_STATES,
  LOOM_TYPES,
  asksForLoom,
  resolveFacts,
  takesNoCashOrReturns,
  type ImageNote,
  type ListingValues,
  type ProductDetails,
  type ProductDetailsImageDTO,
  type ProductDetailsVariantDTO,
  type SkuSuggestion,
} from "@artisankatha/shared"
import { Button, Drawer, Heading, Label, RadioGroup, Text } from "@medusajs/ui"
import { useEffect, useState, type FormEvent } from "react"

import {
  PROBLEM_FIELDS,
  blankNote,
  nameOf,
  offered,
  problemsOf,
  stateNameOf,
  type ListingForm,
  type Problems,
} from "../../lib/listing-form"
import {
  Check,
  ChoiceField,
  DaysField,
  LOCKED_NOTE,
  Section,
  TextField,
  Toggle,
  idOf,
} from "./fields"
import { PhotoNote } from "./photo-note"
import { SkuField } from "./sku-field"
import { SpecsSection } from "./specs-section"
import { WhatsIncludedSection } from "./whats-included-section"

// The facts form inside the Listing details widget's drawer (ADR 0113): every fact a piece's page
// reads, in the order the operator takes them from a piece in hand, then each variant's SKU. What
// the form holds is the owner's word (ADR 0112), so a fact has no source to pick and nothing to
// confirm. Before a save the form reads the shared schema and says beside a field what to fix;
// the readiness the save answers says what the store still needs (ADR 0114). Each text field
// stops at the shared schema's cap (FACT_CAPS), so a save is never refused for a length. The form
// tells the widget whether it holds changes, so closing it can ask first, as Admin's own drawers
// do. This file holds the form's state, its save and the order of its sections; the parts are in
// the files beside it, one field for each kind of fact. The stock nature, the making method, the
// materials and the specs are chosen from the listing values, built in or the store's own (ADR
// 0122); a retired one is offered only to the piece that has it.

const STATE_CODES: readonly string[] = INDIAN_STATES.map((state) => state.code)

export function DetailsForm({
  initial,
  values,
  images,
  variants,
  suggestions,
  saving,
  onSave,
  onChanged,
}: {
  initial: ListingForm
  /** The values a fact may hold, the store's own among them. */
  values: ListingValues
  images: readonly ProductDetailsImageDTO[]
  variants: readonly Pick<ProductDetailsVariantDTO, "id" | "title" | "sku">[]
  suggestions: readonly SkuSuggestion[]
  saving: boolean
  onSave: (form: ListingForm) => void
  /** Told whether the form holds anything that differs from what it opened with. */
  onChanged: (changed: boolean) => void
}) {
  const [form, setForm] = useState(initial)
  const [problems, setProblems] = useState<Problems>({})
  const { details } = form
  const [only, ...others] = variants
  const changed = JSON.stringify(form) !== JSON.stringify(initial)
  useEffect(() => onChanged(changed), [changed, onChanged])
  // The shared schema saves a piece made to order with no cash and no returns, whatever the form
  // sends, so the form shows both off and lets neither change.
  const facts = resolveFacts(details, values)
  const locked = takesNoCashOrReturns(facts)

  const setDetails = (change: Partial<ProductDetails>) => {
    setForm((current) => ({ ...current, details: { ...current.details, ...change } }))
    setProblems({})
  }
  // A photograph's note joins the facts the first time the operator changes it.
  const setNote = (image: ProductDetailsImageDTO, position: number, change: Partial<ImageNote>) =>
    setForm((current) => {
      const notes = current.details.image_notes
      const saved = notes.find((note) => note.image_id === image.id)
      const next = { ...(saved ?? blankNote(image.id, position)), ...change }
      const image_notes = saved
        ? notes.map((note) => (note.image_id === image.id ? next : note))
        : [...notes, next]
      return { ...current, details: { ...current.details, image_notes } }
    })
  const setSku = (variantId: string, sku: string) =>
    setForm((current) => ({ ...current, skus: { ...current.skus, [variantId]: sku } }))

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const found = problemsOf(details, values)
    setProblems(found)
    const first = PROBLEM_FIELDS.find((field) => found[field])
    if (first) {
      document.getElementById(idOf(first))?.focus()
      return
    }
    onSave(form)
  }

  const skuField = (variant: (typeof variants)[number], named: boolean) => (
    <SkuField
      key={variant.id}
      variant={variant}
      named={named}
      value={form.skus[variant.id] ?? ""}
      suggestion={suggestions.find((candidate) => candidate.variant_id === variant.id)}
      onChange={(sku) => setSku(variant.id, sku)}
    />
  )

  return (
    <form noValidate onSubmit={save} className="flex flex-1 flex-col overflow-hidden">
      <Drawer.Header>
        <Drawer.Title asChild>
          <Heading>Edit listing details</Heading>
        </Drawer.Title>
      </Drawer.Header>
      <Drawer.Body className="flex flex-col gap-y-8 overflow-y-auto">
        <Text size="small" leading="compact" className="text-ui-fg-subtle">
          Need a value a list doesn't have? Add it in{" "}
          <a
            href="/app/settings/listing-values"
            target="_blank"
            className="text-ui-fg-interactive hover:text-ui-fg-interactive-hover underline"
          >
            Listing values<span className="sr-only"> (opens in a new tab)</span>
          </a>
          , then come back to this form.
        </Text>
        <Section title="Craft">
          <RadioGroup
            name="craft_key"
            value={details.craft_key ?? ""}
            onValueChange={(value) =>
              setDetails({ craft_key: value as ProductDetails["craft_key"] })
            }
            className="grid grid-cols-1 gap-x-2 gap-y-3 md:grid-cols-2"
          >
            {/* A supplier's bill may spell a craft another way, so each shows its other
                spellings. */}
            {CRAFTS.map((craft) => (
              <div key={craft.handle} className="flex items-start gap-x-2">
                <RadioGroup.Item
                  id={`ld-craft-${craft.handle}`}
                  value={craft.handle}
                  aria-describedby={`ld-craft-${craft.handle}-also`}
                />
                <div>
                  <Label htmlFor={`ld-craft-${craft.handle}`} size="small">
                    {craft.name}
                  </Label>
                  <Text
                    id={`ld-craft-${craft.handle}-also`}
                    size="xsmall"
                    className="text-ui-fg-subtle"
                  >
                    {craft.aliases.join(", ")}
                  </Text>
                </div>
              </div>
            ))}
          </RadioGroup>
        </Section>

        <Section title="Origin">
          <ChoiceField
            id={idOf("state_code")}
            name="state_code"
            label="State"
            value={details.state_code}
            options={STATE_CODES}
            wordsOf={stateNameOf}
            onChange={(state_code) => setDetails({ state_code })}
          />
          <TextField
            fact="district"
            label="District"
            value={details.district}
            onChange={(district) => setDetails({ district })}
          />
          <TextField
            fact="cluster"
            label="Cluster"
            hint="The village or cluster in the district, if you know it."
            value={details.cluster}
            onChange={(cluster) => setDetails({ cluster })}
          />
        </Section>

        <WhatsIncludedSection
          included={details.whats_included}
          onChange={(whats_included) => setDetails({ whats_included })}
        />

        <Section title="Assorted design">
          <Toggle
            id={idOf("is_assorted")}
            label="Assorted design"
            checked={details.is_assorted}
            onChange={(is_assorted) => setDetails({ is_assorted })}
          />
          {details.is_assorted ? (
            <TextField
              fact="assorted_note"
              label="Assorted note"
              hint="What the shopper receives, since it differs from the photographs."
              lines="many"
              value={details.assorted_note}
              onChange={(assorted_note) => setDetails({ assorted_note })}
            />
          ) : null}
        </Section>

        <Section title="Stock and dispatch">
          <ChoiceField
            id={idOf("stock_nature")}
            name="stock_nature"
            label="Stock nature"
            value={details.stock_nature}
            options={offered(values.stock_nature, [initial.details.stock_nature])}
            wordsOf={(key) => nameOf(values.stock_nature, key)}
            onChange={(stock_nature) => setDetails({ stock_nature })}
          />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <DaysField
              fact="dispatch_days_min"
              label="Dispatch days, at least"
              value={details.dispatch_days_min}
              error={problems.dispatch_days_min}
              onChange={(dispatch_days_min) => setDetails({ dispatch_days_min })}
            />
            <DaysField
              fact="dispatch_days_max"
              label="Dispatch days, at most"
              value={details.dispatch_days_max}
              error={problems.dispatch_days_max}
              onChange={(dispatch_days_max) => setDetails({ dispatch_days_max })}
            />
          </div>
        </Section>

        <Section title="Cash on delivery and returns">
          <Toggle
            id={idOf("cod_eligible")}
            label="Cash on delivery"
            checked={details.cod_eligible}
            locked={locked}
            onChange={(cod_eligible) => setDetails({ cod_eligible })}
          />
          <Toggle
            id={idOf("returnable")}
            label="Returnable"
            checked={details.returnable}
            locked={locked}
            onChange={(returnable) => setDetails({ returnable })}
          />
          {locked ? (
            <Text id={LOCKED_NOTE} size="small" leading="compact" className="text-ui-fg-subtle">
              A piece made to order can't take cash on delivery or be returned.
            </Text>
          ) : null}
        </Section>

        <Section title="Making">
          <ChoiceField
            id={idOf("making_method")}
            name="making_method"
            label="Making method"
            value={details.making_method}
            options={offered(values.making_method, [initial.details.making_method])}
            wordsOf={(key) => nameOf(values.making_method, key)}
            onChange={(making_method) => setDetails({ making_method })}
          />
          {asksForLoom(facts) ? (
            <ChoiceField
              id={idOf("loom_type")}
              name="loom_type"
              label="Loom type"
              value={details.loom_type}
              options={LOOM_TYPES}
              onChange={(loom_type) => setDetails({ loom_type })}
            />
          ) : null}
        </Section>

        <Section title="Materials">
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {offered(values.material, initial.details.materials).map((material) => (
              <Check
                key={material}
                id={`ld-material-${material}`}
                label={nameOf(values.material, material)}
                checked={details.materials.includes(material)}
                onChange={(checked) =>
                  setDetails({
                    materials: checked
                      ? [...details.materials, material]
                      : details.materials.filter((key) => key !== material),
                  })
                }
              />
            ))}
          </div>
        </Section>

        <SpecsSection
          specs={details.specs}
          values={values.spec}
          saved={initial.details.specs}
          onChange={(specs) => setDetails({ specs })}
        />

        <TextField
          fact="care_text"
          label="Care"
          lines="many"
          value={details.care_text}
          onChange={(care_text) => setDetails({ care_text })}
        />

        <Section title="GST">
          <ChoiceField
            id={idOf("gst_rate_class")}
            name="gst_rate_class"
            label="GST rate class"
            hint="Flat 3, Flat 5 and Flat 18 charge that percent; Flat 3 is for imitation jewellery. Apparel threshold is for clothing and made-up textiles: 5%, or 18% once a piece's price after any discount passes the threshold."
            value={details.gst_rate_class}
            options={GST_RATE_CLASSES}
            onChange={(gst_rate_class) => setDetails({ gst_rate_class })}
          />
        </Section>

        <Section title="Photographs">
          {images.length === 0 ? (
            <Text size="small" leading="compact" className="text-ui-fg-subtle">
              Add the photographs in the product's Media section first.
            </Text>
          ) : null}
          {images.map((image, position) => (
            <PhotoNote
              key={image.id}
              image={image}
              position={position}
              note={
                details.image_notes.find((note) => note.image_id === image.id) ??
                blankNote(image.id, position)
              }
              onChange={(change) => setNote(image, position, change)}
            />
          ))}
        </Section>

        {only && others.length === 0 ? (
          skuField(only, false)
        ) : (
          <Section title="SKU">{variants.map((variant) => skuField(variant, true))}</Section>
        )}
      </Drawer.Body>
      <Drawer.Footer>
        <Drawer.Close asChild>
          <Button type="button" size="small" variant="secondary" disabled={saving}>
            Cancel
          </Button>
        </Drawer.Close>
        <Button type="submit" size="small" isLoading={saving}>
          Save
        </Button>
      </Drawer.Footer>
    </form>
  )
}
