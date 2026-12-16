import { PolicyPage, policyMetadata } from "@/components/information/policy-page"

export const generateMetadata = () => policyMetadata("terms")

export default function TermsPage() {
  return <PolicyPage kind="terms" />
}
