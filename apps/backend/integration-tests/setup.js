const { MetadataStorage } = require("@medusajs/framework/mikro-orm/core")

MetadataStorage.clear()

// Made-up Razorpay keys. A developer's .env may hold real test keys, and no test may meet those.
process.env.RAZORPAY_KEY_ID = "rzp_test_notARealKey"
process.env.RAZORPAY_KEY_SECRET = "not-a-real-secret"
