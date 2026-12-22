import { PageLoader } from "@/components/feedback/page-loader"

// The checkout's loader keeps the checkout's reduced header, with no bar, navigation or footer.
export default function CheckoutLoading() {
  return <PageLoader checkout />
}
