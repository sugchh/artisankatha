/**
 * A listing's head: its name as the page's h1, with a sentence about it when there is one, under
 * the name and, from 1,024 px, beside it.
 */
export function PageHead({ name, intro }: { name: string; intro: string | null }) {
  return (
    <div className="mt-4 lg:grid lg:grid-cols-12 lg:items-end lg:gap-x-6">
      <h1 className="text-h1 lg:col-span-7">{name}</h1>
      {intro ? <p className="mt-3 max-w-measure text-lead lg:col-span-5 lg:mt-0">{intro}</p> : null}
    </div>
  )
}
