import { defineConfig } from "@medusajs/framework/utils"

import { config } from "./src/config/env"

// Every setting comes from src/config/env.ts, the one place that reads them (ADR 0021).
// medusa build loads this file too, in the build phase, where no setting exists: it only
// compiles, opens no database, and gets Medusa's defaults.

// Razorpay as a way to pay. A backend without its keys has none, and takes cash only.
const razorpay =
  config.phase === "run" && config.razorpay
    ? [{ resolve: "./src/modules/razorpay", id: "razorpay", options: { ...config.razorpay } }]
    : []

module.exports = defineConfig({
  projectConfig:
    config.phase === "run"
      ? {
          databaseUrl: config.databaseUrl,
          redisUrl: config.redisUrl,
          http: {
            storeCors: config.storeCors,
            adminCors: config.adminCors,
            authCors: config.authCors,
            jwtSecret: config.jwtSecret,
            cookieSecret: config.cookieSecret,
          },
        }
      : undefined,
  modules: [{ resolve: "@medusajs/medusa/payment", options: { providers: razorpay } }],
})
