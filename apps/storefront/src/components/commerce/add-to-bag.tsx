import { rowButton } from "@/components/ui/button-variants"
import { addToBag } from "@/lib/actions/bag"

/** The buy row of a piece's page: a form that posts the piece's handle, then what the bag holds. */
export function AddToBag({ handle, inBag }: { handle: string; inBag: number }) {
  return (
    <div className="mt-6 max-w-measure">
      <form action={addToBag}>
        <input type="hidden" name="handle" value={handle} />
        <button type="submit" className={rowButton()}>
          Add to bag
        </button>
      </form>
      <p role="status" className="mt-3 min-h-lh font-medium">
        {inBag > 0 ? `${inBag} in your bag` : null}
      </p>
    </div>
  )
}
