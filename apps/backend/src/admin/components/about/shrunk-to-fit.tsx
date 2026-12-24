import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"

/**
 * Holds a page drawn `width` px wide, and shrinks it to the room there is. It is never enlarged: in
 * a wider room it stands in the middle at its own size. `--zoom` is how small it is, for what must
 * be as large on the screen however small the page is.
 */
export function ShrunkToFit({ width, children }: { width: number; children: ReactNode }) {
  const room = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  useLayoutEffect(() => {
    const box = room.current
    if (!box) return
    const fit = () => setZoom(Math.min(1, box.clientWidth / width))
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(box)
    return () => watch.disconnect()
  }, [width])
  return (
    <div ref={room}>
      <div className="mx-auto" style={{ width, zoom, "--zoom": zoom } as CSSProperties}>
        {children}
      </div>
    </div>
  )
}
