/**
 * An information page's lead under its h1, in plain text: a content file's has its business settings
 * written out already (plainText).
 */
export function Lead({ text }: { text: string }) {
  return <p className="mt-4 max-w-measure text-lead text-kajal">{text}</p>
}
