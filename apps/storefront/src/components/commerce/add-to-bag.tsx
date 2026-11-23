import { addToBag } from "@/lib/actions/bag"

// The store's filled button: haldi, a pill, 52 px tall and as wide as its row.
const BUTTON =
  "inline-flex min-h-13 w-full items-center justify-center rounded-pill border border-transparent bg-haldi px-8 py-2 font-bold text-kajal hover:bg-haldi-press active:bg-haldi-press"

/** The buy row of a piece's page: a form that posts the piece's handle, then what the bag holds. */
export function AddToBag({ handle, inBag }: { handle: string; inBag: number }) {
  return (
    <div className="mt-6 max-w-measure">
      <form action={addToBag}>
        <input type="hidden" name="handle" value={handle} />
        <button type="submit" className={BUTTON}>
          Add to bag
        </button>
      </form>
      <p role="status" className="mt-3 min-h-lh font-medium">
        {inBag > 0 ? `${inBag} in your bag` : null}
      </p>
    </div>
  )
}
