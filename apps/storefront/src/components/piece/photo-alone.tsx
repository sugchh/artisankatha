"use client"

import type { ReactNode } from "react"

import { GalleryCaption } from "@/components/piece/gallery-caption"
import { useLightbox } from "@/components/piece/use-lightbox"
import type { GalleryPhoto } from "@/lib/product"

/**
 * The island over a piece's one photograph, a figure as a gallery of more is: the photograph,
 * drawn by the server, then its caption and View larger on one row, both of which open the
 * lightbox, which has nothing to step to. No row, dots, thumbnails or status, since there is no
 * other photograph (ADR 0070).
 */
export function PhotoAlone({
  photo,
  title,
  children,
}: {
  /** The photograph's words: its address and alt text for the lightbox, and its caption. */
  photo: GalleryPhoto
  title: string
  /** The photograph as the server draws it in its 4:5 box. */
  children: ReactNode
}) {
  const { viewLarger, photo: photoButton, lightbox } = useLightbox([photo], title)
  return (
    <>
      <figure className="flex flex-wrap items-start justify-between gap-x-4">
        <button {...photoButton(0)}>{children}</button>
        {viewLarger(0)}
        <GalleryCaption photos={[photo]} shown={0} />
      </figure>
      {lightbox}
    </>
  )
}
