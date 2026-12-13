import { CUSTOMER_SESSION_DAYS } from "@artisankatha/shared"
import { defineConfig } from "@medusajs/framework/utils"

import { config } from "./src/config/env"

// Every setting comes from src/config/env.ts, the one place that reads them (ADR 0021).
// medusa build loads this file too, in the build phase, where no setting exists: it only
// compiles, opens no database, and gets Medusa's defaults.

// Cash on delivery, the store's own provider, which needs no setting (ADR 0100).
const cod = { resolve: "./src/modules/cod", id: "cod" }

// Razorpay as a way to pay. A backend without its keys has none, and takes cash only.
const razorpay =
  config.phase === "run" && config.razorpay
    ? [{ resolve: "./src/modules/razorpay", id: "razorpay", options: { ...config.razorpay } }]
    : []

// Each new password's scrypt hash: an OWASP line with the memory of Medusa's default, 32 MiB, and
// three times its work (ADR 0089). A hash keeps its own settings, so an older one still checks.
const PASSWORD_HASH = { logN: 15, r: 8, p: 3 }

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
            // A shopper's token lasts as long as the session cookie that holds it, and nothing
            // renews it (ADR 0094). The setting is every account's, so an Admin sign-in's token
            // lasts as long too: the dashboard trades it at once for its own 10-hour session.
            jwtExpiresIn: `${CUSTOMER_SESSION_DAYS}d`,
            // Medusa's own sign-in route signs in only an account the sign-in already names, so
            // Admin's route refuses a shopper's password, right or wrong. The shop's sign-in is the
            // store's own route, which answers the Admin's email itself (ADR 0093).
            requireActorAssociation: { emailpass: true },
          },
        }
      : undefined,
  modules: [
    // The store's own catalog module: a piece's facts (ADR 0109). It needs no setting, so it
    // loads in both phases.
    { resolve: "./src/modules/catalog" },
    { resolve: "@medusajs/medusa/payment", options: { providers: [cod, ...razorpay] } },
    {
      resolve: "@medusajs/medusa/auth",
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/auth-emailpass",
            id: "emailpass",
            options: { hashConfig: PASSWORD_HASH },
          },
        ],
      },
    },
  ],
})
