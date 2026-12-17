import { MedusaService } from "@medusajs/framework/utils"

import PaymentAttempt from "./models/payment-attempt"

// The generated reads and writes of `payment_attempt`, and nothing else (ADR 0137).
export default class CheckoutModuleService extends MedusaService({ PaymentAttempt }) {}
