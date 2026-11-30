import { JustInSection } from "@/components/editorial/just-in"
import { Plate } from "@/components/editorial/plate"

// Nothing of this page shows before its reads answer, so it may block (ADR 0048).
export const instant = false

// The home: the plate, then "Just in at the stall". Just in reads the newest pieces before the
// page is sent, with no Suspense boundary round it. So React puts a preload for each of its first
// photographs into the page's <head>, and the first of them, the home's largest paint, starts to
// load before the scripts do (ADR 0047). The space under the last section is the home's section
// step: 48 px on a phone, 64 px from 1,024 px and 96 px from 1,440 px.
export default function Home() {
  return (
    <div className="pb-12 lg:pb-16 xl:pb-24">
      <Plate />
      <JustInSection />
    </div>
  )
}
