import { plainText } from "@/lib/business-settings"

/** An information page's lead under its h1, with the business settings it names written out. */
export function Lead({ text }: { text: string }) {
  return <p className="mt-4 max-w-measure text-lead text-kajal">{plainText(text)}</p>
}
