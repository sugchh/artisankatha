import {
  FACT_CAPS,
  OWN_VALUE_WORDS_MAX,
  type NewValue,
  type OwnValue,
  type ValueField,
} from "@artisankatha/shared"
import { Button, FocusModal, Heading, Hint, Input, RadioGroup, Text } from "@medusajs/ui"
import { useState, type FormEvent } from "react"

import { focusOn, useAskToLeave } from "../../lib/leave"
import {
  BLANK,
  CLAIMS,
  FIELDS,
  METHODS,
  NATURES,
  valueOf,
  type Behaviour,
  type Draft,
  type DraftProblems,
} from "../../lib/listing-values"
import { Field } from "../field"
import { Check, Section } from "../listing-details/fields"
import { addIdOf } from "./value-section"

// The form that adds a value of the store's own to one fact's list (ADR 0122), in Medusa's
// FocusModal, its pattern for making a record: the value's words, then what it behaves as, which is
// fixed once it is added. What is missing or refused shows under its field before anything is sent.

const CHOICES: Readonly<Partial<Record<ValueField, readonly Behaviour<string>[]>>> = {
  stock_nature: NATURES,
  making_method: METHODS,
}

export function AddValue({
  field,
  others,
  saving,
  onAdd,
  onClose,
}: {
  field: ValueField
  others: readonly OwnValue[]
  saving: boolean
  onAdd: (value: NewValue) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Draft>(BLANK)
  const [problems, setProblems] = useState<DraftProblems>({})
  const { one, example, fixed } = FIELDS[field]
  const choices = CHOICES[field]

  const change = (part: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...part }))
    setProblems({})
  }
  const askToLeave = useAskToLeave()
  const close = async () => {
    if (!saving && (await askToLeave(draft !== BLANK))) onClose()
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const made = valueOf(field, draft, others)
    if ("value" in made) return onAdd(made.value)
    setProblems(made.problems)
    const first = (["words", "behaves_as", "unit"] as const).find((part) => made.problems[part])
    document.getElementById(`lv-${first}`)?.focus()
  }

  return (
    <FocusModal open onOpenChange={(open) => !open && void close()}>
      <FocusModal.Content
        onOpenAutoFocus={focusOn("lv-words")}
        onCloseAutoFocus={focusOn(addIdOf(field))}
      >
        <form noValidate onSubmit={submit} className="flex h-full flex-col overflow-hidden">
          <FocusModal.Header />
          <FocusModal.Body className="flex flex-1 justify-center overflow-y-auto px-6 py-16">
            <div className="flex w-full max-w-[720px] flex-col gap-y-8">
              <div>
                <FocusModal.Title asChild>
                  <Heading>Add a {one}</Heading>
                </FocusModal.Title>
                <FocusModal.Description asChild>
                  <Text size="small" className="text-ui-fg-subtle">
                    {fixed}
                  </Text>
                </FocusModal.Description>
              </div>
              <Field id="lv-words" label="Words" hint={example} error={problems.words}>
                {(aria) => (
                  <Input
                    id="lv-words"
                    name="words"
                    autoComplete="off"
                    maxLength={OWN_VALUE_WORDS_MAX}
                    value={draft.words}
                    onChange={(event) => change({ words: event.target.value })}
                    {...aria}
                  />
                )}
              </Field>
              {choices ? (
                <div className="flex flex-col gap-y-2">
                  <Text id="lv-behaves_as-label" size="small" leading="compact" weight="plus">
                    Behaves as
                  </Text>
                  <RadioGroup
                    name="behaves_as"
                    aria-labelledby="lv-behaves_as-label"
                    value={draft.behaves_as ?? ""}
                    onValueChange={(behaves_as) => change({ behaves_as })}
                    aria-invalid={problems.behaves_as !== undefined}
                    aria-describedby={problems.behaves_as ? "lv-behaves_as-error" : undefined}
                  >
                    {choices.map(({ kind, label, description }, index) => (
                      <RadioGroup.ChoiceBox
                        key={kind}
                        // Medusa's circle shrinks beside a long description on a phone.
                        className="[&>div:first-child]:shrink-0"
                        // The first one takes the focus when none is chosen.
                        id={index === 0 ? "lv-behaves_as" : `lv-behaves_as-${kind}`}
                        value={kind}
                        label={label}
                        description={description}
                      />
                    ))}
                  </RadioGroup>
                  {problems.behaves_as ? (
                    <Hint id="lv-behaves_as-error" variant="error">
                      {problems.behaves_as}
                    </Hint>
                  ) : null}
                </div>
              ) : null}
              {field === "material" ? (
                <Section title="Claim words">
                  <Text size="small" leading="compact" className="text-ui-fg-subtle">
                    Tick a word only if the material is that. Then a piece made of it may say the
                    word in its description.
                  </Text>
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                    {CLAIMS.map(({ claim, label }) => (
                      <Check
                        key={claim}
                        id={`lv-claim-${claim}`}
                        label={label}
                        checked={draft.claims.includes(claim)}
                        onChange={(checked) =>
                          change({
                            claims: checked
                              ? [...draft.claims, claim]
                              : draft.claims.filter((other) => other !== claim),
                          })
                        }
                      />
                    ))}
                  </div>
                </Section>
              ) : null}
              {field === "spec" ? (
                <>
                  <Field
                    id="lv-unit"
                    label="Unit"
                    hint="A new row of the spec starts with it. A size needs one."
                    error={problems.unit}
                  >
                    {(aria) => (
                      <Input
                        id="lv-unit"
                        name="unit"
                        autoComplete="off"
                        maxLength={FACT_CAPS.unit}
                        placeholder="cm"
                        value={draft.unit}
                        onChange={(event) => change({ unit: event.target.value })}
                        {...aria}
                      />
                    )}
                  </Field>
                  <div className="flex flex-col gap-y-2">
                    <Check
                      id="lv-is_size"
                      label="It is a size"
                      checked={draft.is_size}
                      onChange={(is_size) => change({ is_size })}
                    />
                    <Hint>A piece needs at least one size to show on the store.</Hint>
                  </div>
                </>
              ) : null}
            </div>
          </FocusModal.Body>
          <FocusModal.Footer>
            <FocusModal.Close asChild>
              <Button type="button" size="small" variant="secondary" disabled={saving}>
                Cancel
              </Button>
            </FocusModal.Close>
            <Button type="submit" size="small" isLoading={saving}>
              Add
            </Button>
          </FocusModal.Footer>
        </form>
      </FocusModal.Content>
    </FocusModal>
  )
}
