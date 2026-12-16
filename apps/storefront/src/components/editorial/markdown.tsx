import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown"

import { PolicyBlock } from "@/components/information/policy-blocks"
import { contentParts } from "@/lib/business-settings"
import { sectionAnchor } from "@/lib/content"

// The Markdown of a content file, drawn on the server by react-markdown, so no script for it
// reaches the browser. Raw HTML in a file is dropped. A link keeps its address only on the list
// below, which is stricter than react-markdown's own. An image is drawn as its alt text, since every
// photograph of the store goes through Photograph. So the security policy holds whatever a file
// says. The words are prose at the measure: paragraphs 16 px apart and list items 8 px, a section's
// h2 48 px below what comes before it, with an anchor made from its words, and an h3 24 px. A link
// is neem and underlined as every link in running text is, at 700, and breaks when it is wider than
// its line. The business settings are written out before the Markdown is read, and a policy's drawn
// parts stand where their lines stood (lib/business-settings.ts).
const SAFE_SCHEMES = new Set(["http", "https", "mailto", "tel"])

/** A link's address, or none: a scheme on the list, or a path or fragment on this site, never `//`. */
function safeUrl(url: string): string | null {
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1]?.toLowerCase()
  if (scheme !== undefined) return SAFE_SCHEMES.has(scheme) ? url : null
  return url.startsWith("//") || url.startsWith("\\") ? null : url
}

type HastElement = NonNullable<ExtraProps["node"]>

/** The words inside an element. */
function textOf(node: HastElement | HastElement["children"][number]): string {
  if (node.type === "text") return node.value
  return "children" in node ? node.children.map(textOf).join("") : ""
}

const anchorOf = (node: HastElement | undefined) => (node ? sectionAnchor(textOf(node)) : undefined)

const PROSE = "mt-4 max-w-measure text-body text-kajal first:mt-0"
const LIST = "mt-4 max-w-measure pl-6 text-body text-kajal marker:text-dust first:mt-0"

const components: Components = {
  p: ({ children }) => <p className={PROSE}>{children}</p>,
  h2: ({ node, children }) => (
    <h2 id={anchorOf(node)} className="mt-12 scroll-mt-6 text-h2 text-kajal first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }) => <h3 className="mt-6 text-h3 text-kajal first:mt-0">{children}</h3>,
  ul: ({ children }) => <ul className={`${LIST} list-disc`}>{children}</ul>,
  ol: ({ children }) => <ol className={`${LIST} list-decimal`}>{children}</ol>,
  li: ({ children }) => <li className="mt-2 first:mt-0">{children}</li>,
  a: ({ href, children }) => (
    <a href={href} className="font-bold wrap-anywhere">
      {children}
    </a>
  ),
  blockquote: ({ children }) => <blockquote className={PROSE}>{children}</blockquote>,
  img: ({ alt }) => alt ?? null,
}

/** A content file's body as the store's prose, with a policy's drawn parts among it. */
export function Markdown({ body }: { body: string }) {
  return contentParts(body).map((part, index) =>
    typeof part === "string" ? (
      <ReactMarkdown key={index} skipHtml urlTransform={safeUrl} components={components}>
        {part}
      </ReactMarkdown>
    ) : (
      <PolicyBlock key={index} block={part.block} />
    )
  )
}
