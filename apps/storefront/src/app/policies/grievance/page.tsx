import { PolicyPage, policyMetadata } from "@/components/information/policy-page"

export const generateMetadata = () => policyMetadata("grievance")

export default function GrievancePage() {
  return <PolicyPage kind="grievance" />
}
