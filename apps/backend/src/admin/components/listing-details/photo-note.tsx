import {
  FACT_CAPS,
  IMAGE_SOURCES,
  SHOT_TYPES,
  type ImageNote,
  type ProductDetailsImageDTO,
} from "@artisankatha/shared"
import { Input, Textarea } from "@medusajs/ui"

import { Field } from "../field"
import { Check, Choice } from "./fields"

// One photograph's note in the facts form (ADR 0114): beside the photograph, its alt text, what it
// shows, whose it is and under which licence, and whether the licence asks for its credit to show.

/** The note of one photograph: its alt text, what it shows, and whose it is under which licence. */
export function PhotoNote({
  image,
  position,
  note,
  onChange,
}: {
  image: ProductDetailsImageDTO
  position: number
  note: ImageNote
  onChange: (change: Partial<ImageNote>) => void
}) {
  const photo = `Photo ${position + 1}`
  const id = (part: string) => `ld-photo-${part}-${image.id}`
  return (
    <div className="flex flex-col gap-y-4">
      <div className="flex items-start gap-x-3">
        <img
          src={image.url}
          alt=""
          className="bg-ui-bg-subtle size-16 shrink-0 rounded-md object-cover"
        />
        <div className="flex-1">
          <Field id={id("alt")} label={`${photo} alt text`}>
            {(aria) => (
              <Textarea
                id={id("alt")}
                name={id("alt")}
                maxLength={FACT_CAPS.alt}
                placeholder="What the photograph shows"
                value={note.alt}
                onChange={(event) => onChange({ alt: event.target.value })}
                {...aria}
              />
            )}
          </Field>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field id={id("shot")} label={`${photo} shot`}>
          {(aria) => (
            <Choice
              id={id("shot")}
              name={id("shot")}
              value={note.shot_type}
              options={SHOT_TYPES}
              onChange={(shot_type) => onChange({ shot_type })}
              {...aria}
            />
          )}
        </Field>
        <Field id={id("source")} label={`${photo} source`}>
          {(aria) => (
            <Choice
              id={id("source")}
              name={id("source")}
              value={note.source}
              options={IMAGE_SOURCES}
              onChange={(source) => onChange({ source })}
              {...aria}
            />
          )}
        </Field>
      </div>
      <Check
        id={id("actual")}
        label={`${photo} shows the actual piece`}
        checked={note.is_actual_piece}
        onChange={(is_actual_piece) => onChange({ is_actual_piece })}
      />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Field id={id("licence")} label={`${photo} licence`}>
          {(aria) => (
            <Input
              id={id("licence")}
              name={id("licence")}
              maxLength={FACT_CAPS.licence}
              value={note.licence ?? ""}
              onChange={(event) => onChange({ licence: event.target.value })}
              {...aria}
            />
          )}
        </Field>
        <Field id={id("credit")} label={`${photo} credit`}>
          {(aria) => (
            <Input
              id={id("credit")}
              name={id("credit")}
              maxLength={FACT_CAPS.credit}
              value={note.credit ?? ""}
              onChange={(event) => onChange({ credit: event.target.value })}
              {...aria}
            />
          )}
        </Field>
      </div>
      <Check
        id={id("attribution")}
        label={`${photo} licence requires attribution`}
        checked={note.requires_attribution}
        onChange={(requires_attribution) => onChange({ requires_attribution })}
      />
    </div>
  )
}
