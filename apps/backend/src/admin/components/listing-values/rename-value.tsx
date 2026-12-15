import { OWN_VALUE_WORDS_MAX, type OwnValue } from "@artisankatha/shared"
import { Button, Drawer, Heading, Input } from "@medusajs/ui"
import { useState, type FormEvent } from "react"

import { focusOn, useAskToLeave } from "../../lib/leave"
import { FIELDS, renameProblem } from "../../lib/listing-values"
import { Field } from "../field"
import { menuIdOf } from "./value-section"

// The form that changes a value's words, in Medusa's Drawer, its pattern for editing a record (ADR
// 0122). Every piece that has the value shows the new words at the page's next load.

export function RenameValue({
  value,
  all,
  saving,
  onRename,
  onClose,
}: {
  value: OwnValue
  all: readonly OwnValue[]
  saving: boolean
  onRename: (words: string) => void
  onClose: () => void
}) {
  const [words, setWords] = useState(value.words)
  const [problem, setProblem] = useState<string>()

  const askToLeave = useAskToLeave()
  const close = async () => {
    if (!saving && (await askToLeave(words !== value.words))) onClose()
  }
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const found = renameProblem(value, words, all)
    if (!found) return onRename(words)
    setProblem(found)
    document.getElementById("lv-rename")?.focus()
  }

  return (
    <Drawer open onOpenChange={(open) => !open && void close()}>
      <Drawer.Content
        onOpenAutoFocus={focusOn("lv-rename")}
        onCloseAutoFocus={focusOn(menuIdOf(value))}
      >
        <form noValidate onSubmit={submit} className="flex flex-1 flex-col overflow-hidden">
          <Drawer.Header>
            <Drawer.Title asChild>
              <Heading>Change the words of a {FIELDS[value.field].one}</Heading>
            </Drawer.Title>
          </Drawer.Header>
          <Drawer.Body className="overflow-y-auto">
            <Field
              id="lv-rename"
              label="Words"
              hint="Every piece that has it shows the new words."
              error={problem}
            >
              {(aria) => (
                <Input
                  id="lv-rename"
                  name="words"
                  autoComplete="off"
                  maxLength={OWN_VALUE_WORDS_MAX}
                  value={words}
                  onChange={(event) => {
                    setWords(event.target.value)
                    setProblem(undefined)
                  }}
                  {...aria}
                />
              )}
            </Field>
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
      </Drawer.Content>
    </Drawer>
  )
}
