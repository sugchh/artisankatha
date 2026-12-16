import { PolicyPage, policyMetadata } from "@/components/information/policy-page"

export const generateMetadata = () => policyMetadata("delivery-and-returns")

export default function DeliveryAndReturnsPage() {
  return <PolicyPage kind="delivery-and-returns" />
}
