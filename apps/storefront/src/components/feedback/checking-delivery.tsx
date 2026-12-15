import { SMALL_NOTICE_BOX } from "@/components/ui/notice"
import { Spinner } from "@/components/ui/spinner"

/**
 * The delivery check's waiting box (DESIGN.md, Buttons, Loading): "Checking delivery to 700029"
 * after a spinner, in dust inside a dashed jute edge, in the place the answer takes. The place says
 * how tall it is, so nothing under it moves when the answer lands.
 */
export function CheckingDelivery({
  pincode,
  height,
}: Readonly<{ pincode: string; height: string }>) {
  return (
    <p
      className={`${SMALL_NOTICE_BOX} border-dashed border-jute text-dust [&>svg]:size-5 ${height}`}
    >
      <Spinner />
      <span className="min-w-0 grow basis-32 wrap-anywhere">{`Checking delivery to ${pincode}`}</span>
    </p>
  )
}
