const { MetadataStorage } = require("@medusajs/framework/mikro-orm/core")

MetadataStorage.clear()

// Made-up Razorpay keys. A developer's .env may hold real test keys, and no test may meet those.
process.env.RAZORPAY_KEY_ID = "rzp_test_notARealKey"
process.env.RAZORPAY_KEY_SECRET = "not-a-real-secret"
process.env.RAZORPAY_WEBHOOK_SECRET = "not-a-real-webhook-secret"

// A storefront address that fetch refuses to open: port 9 is one of the Fetch standard's bad
// ports. A change a test makes then never reaches a storefront that runs on this machine, such as
// your own npm run dev. The revalidate spec answers for the storefront at this address itself.
process.env.STOREFRONT_INTERNAL_URL = "http://127.0.0.1:9"

// Photographs go to the backend's own folder, whatever R2's settings in your .env say: no test
// writes to a real bucket (ADR 0115). A blank value wouldn't hold: Medusa's loadEnv fills it from
// .env.
process.env.FILE_STORAGE = "local"
