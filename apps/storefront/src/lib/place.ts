/**
 * A piece's craft and district, "Dokra, Bankura", as its card, the bag's drawer and a bag line name
 * them. A catalogue card holds both, and so does a product answer's craft with its facts.
 */
export function craftAndDistrict({
  craft,
  district,
}: Readonly<{ craft: Readonly<{ name: string }>; district: string }>): string {
  return `${craft.name}, ${district}`
}
