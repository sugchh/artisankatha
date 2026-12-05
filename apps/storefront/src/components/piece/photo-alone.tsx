"use client"

import type { ReactNode } from "react"

import { useLightbox } from "@/components/piece/use-lightbox"
import { flushLink } from "@/components/ui/button-variants"

/**
 * The island over a piece's one photograph: the photograph, drawn by the server, and "View larger"
 * under it both open the lightbox, which has nothing to step to. No row, dots, thumbnails or
 * status, since there is no other photograph (ADR 0070).
 */
export function PhotoAlone({
  photo,
  title,
  children,
}: {
  /** The photograph's address, for the lightbox to draw. */
  photo: string
  title: string
  /** The photograph as the server draws it in its square. */
  children: ReactNode
}) {
  const { opens, photo: photoButton, lightbox } = useLightbox([photo], title)
  return (
    <>
      <button {...photoButton(0)}>{children}</button>
      <button {...opens(0)} className={`${flushLink} mt-2 noscript:hidden`}>
        View larger
      </button>
      {lightbox}
    </>
  )
}
