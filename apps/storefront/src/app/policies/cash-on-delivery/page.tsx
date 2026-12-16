import { PolicyPage, policyMetadata } from "@/components/information/policy-page"

export const generateMetadata = () => policyMetadata("cash-on-delivery")

export default function CashOnDeliveryPage() {
  return <PolicyPage kind="cash-on-delivery" />
}
