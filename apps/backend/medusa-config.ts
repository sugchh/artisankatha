import { CUSTOMER_SESSION_DAYS, EMAIL_CODE, GOOGLE_CALLBACK_PATH } from "@artisankatha/shared"
import { defineConfig } from "@medusajs/framework/utils"

import { config } from "./src/config/env"
import { PASSWORD_HASH } from "./src/lib/password-hash"
import { EVENT_TRIES } from "./src/lib/tries"
import { UPLOAD_LIMITS } from "./src/lib/upload-limits"
import type { EmailOtpOptions } from "./src/modules/email-otp/service"
import type { FileOptions } from "./src/modules/files/service"

// Every setting comes from src/config/env.ts, the one place that reads them (ADR 0021).
// medusa build loads this file too, in the build phase, where no setting exists: it only
// compiles, opens no database, and gets Medusa's defaults.

// Cash on delivery, the store's own provider, which needs no setting (ADR 0100).
const cod = { resolve: "./src/modules/cod", id: "cod" }

// GST, the store's own tax provider, which needs no setting either (ADR 0117).
const gst = { resolve: "./src/modules/gst", id: "gst" }

// Delivery through Shiprocket, the store's own fulfilment provider (ADR 0141). Setting the module's
// providers replaces Medusa's default, its manual provider, which booked no courier (ADR 0007):
// nothing in the store uses that one any more, and setup-store moves Standard delivery off it.
const shiprocket = { resolve: "./src/modules/shiprocket", id: "shiprocket" }

// Razorpay as a way to pay. A backend without its keys has none, and takes cash only.
const razorpay =
  config.phase === "run" && config.razorpay
    ? [{ resolve: "./src/modules/razorpay", id: "razorpay", options: { ...config.razorpay } }]
    : []

// Google sign-in for shoppers (ADR 0134): Medusa's own provider. It sends the shopper to Google,
// and Google sends them back to the storefront's callback, which hands Medusa Google's code. A
// backend without the client has no Google provider.
const google =
  config.phase === "run" && config.google
    ? [
        {
          resolve: "@medusajs/medusa/auth-google",
          id: "google",
          options: {
            clientId: config.google.clientId,
            clientSecret: config.google.clientSecret,
            callbackUrl: new URL(GOOGLE_CALLBACK_PATH, config.storefrontUrl).href,
          },
        },
      ]
    : []

// Where the store keeps its files, through its own provider over Medusa's two (ADR 0214). A photograph
// goes to R2 when its settings are set (ADR 0115). Without them, or with FILE_STORAGE=local as in the
// tests, it goes to the backend's own folder served under /static, as on GitHub. Medusa serves /static
// either way, so a photograph saved there before R2 still shows. What Admin exports stays on the
// backend, whatever the settings say.
const files =
  config.phase === "run"
    ? [
        {
          resolve: "@medusajs/medusa/file",
          options: {
            providers: [
              {
                resolve: "./src/modules/files",
                id: "files",
                options: {
                  ...(config.s3 && {
                    s3: {
                      file_url: config.s3.fileUrl,
                      access_key_id: config.s3.accessKeyId,
                      secret_access_key: config.s3.secretAccessKey,
                      region: config.s3.region,
                      bucket: config.s3.bucket,
                      endpoint: config.s3.endpoint,
                      // Medusa puts the prefix right before the file's name: the slash makes it a folder.
                      prefix: `${config.s3.prefix}/`,
                      // A photograph's address never changes: Medusa adds a new id to every file's name.
                      cache_control: "public, max-age=31536000, immutable",
                      // R2 keeps no access list on an object and refuses the ACL header, so none is sent.
                      acl: false,
                      // The AWS SDK adds a CRC32 checksum to every upload by default, a kind R2 takes for
                      // a multipart upload only. A checksum goes only where an operation needs one.
                      additional_client_config: {
                        requestChecksumCalculation: "WHEN_REQUIRED",
                        responseChecksumValidation: "WHEN_REQUIRED",
                      },
                    },
                  }),
                } satisfies FileOptions,
              },
            ],
          },
        },
      ]
    : []

// Email through Amazon SES, the store's own provider for Medusa's Notification module (ADR 0127).
// A backend without SES's settings keeps Medusa's default module, and a send fails with Medusa's
// "no provider" error. Setting the module replaces Medusa's default, so Admin's own notices (the
// channel `feed`) keep their local provider here.
const email =
  config.phase === "run" && config.email
    ? [
        {
          resolve: "@medusajs/medusa/notification",
          options: {
            providers: [
              {
                resolve: "@medusajs/medusa/notification-local",
                id: "local",
                options: { name: "Local Notification Provider", channels: ["feed"] },
              },
              {
                resolve: "./src/modules/email",
                id: "email",
                options: {
                  channels: ["email"],
                  ses: config.email,
                  storefrontUrl: config.storefrontUrl,
                },
              },
            ],
          },
        },
      ]
    : []

// Events, workflows and locks, in the Redis the store already runs (ADR 0164): Medusa's own modules,
// which replace the ones it keeps in the backend's memory. An event that waits as the backend stops
// runs once it starts again, and a script waits for a lock the backend holds.
const inRedis =
  config.phase === "run"
    ? [
        {
          resolve: "@medusajs/medusa/event-bus-redis",
          options: {
            redisUrl: config.redisUrl,
            // Medusa's default is one event at a time, and an email that waits for Amazon would
            // hold up a payment's webhook behind it.
            workerOptions: { concurrency: 10 },
            // Medusa's default tries an event once, and keeps one that failed for good for ever. A
            // delivery from Razorpay can hold a buyer's email and phone, so it goes with the first
            // failure after a week, or once 1,000 newer ones have failed.
            jobOptions: { ...EVENT_TRIES, removeOnFail: { age: 7 * 24 * 60 * 60, count: 1000 } },
          },
        },
        {
          resolve: "@medusajs/medusa/workflow-engine-redis",
          options: {
            redis: {
              redisUrl: config.redisUrl,
              // Medusa's default runs every scheduled job of the store one after the other, so a long
              // one would hold back the job that finishes late payments. Two run side by side, and
              // each job takes a lock of its own against itself.
              jobWorkerOptions: { concurrency: 2 },
            },
          },
        },
        {
          resolve: "@medusajs/medusa/locking",
          options: {
            providers: [
              {
                // The store's own, over Medusa's Redis one: it takes several keys in turn (ADR 0167).
                resolve: "./src/modules/locking",
                id: "locking",
                is_default: true,
                options: { redisUrl: config.redisUrl },
              },
            ],
          },
        },
      ]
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
            // A shopper's token lasts as long as the session cookie that holds it, and nothing
            // renews it (ADR 0094). The setting is every account's, so an Admin sign-in's token
            // lasts as long too: the dashboard trades it at once for its own 10-hour session.
            jwtExpiresIn: `${CUSTOMER_SESSION_DAYS}d`,
            // Medusa's own sign-in route signs in only an account the sign-in already names, so
            // Admin's route refuses a shopper's password, right or wrong. The shop's sign-in is the
            // store's own route, which answers the Admin's email itself (ADR 0093).
            requireActorAssociation: { emailpass: true },
            // Shoppers sign in with a password or Google, and Admin users with a password alone, as
            // Medusa's own default keeps them. Medusa lets a kind of account the list doesn't name
            // use every provider, which refuseOtherSignIns closes for Google (ADR 0134).
            authMethodsPerActor: { customer: ["emailpass", "google"], user: ["emailpass"] },
            // A shopper's password sign-in names the account only once the emailed code is
            // confirmed (ADR 0130). An Admin user is never asked for one.
            authVerificationsPerActor: {
              customer: [{ entity_type: EMAIL_CODE.entity_type, auth_provider: "emailpass" }],
            },
          },
        }
      : undefined,
  // Admin's upload box refuses a larger file before it sends it. Medusa's default is 1 MB, smaller
  // than a phone's photograph, so it takes the store's own limit, which the upload middleware holds.
  admin: { maxUploadFileSize: UPLOAD_LIMITS.bytes_per_file },
  modules: [
    // The store's own catalog module: a piece's facts (ADR 0109). It needs no setting, so it
    // loads in both phases.
    { resolve: "./src/modules/catalog" },
    // The store's own checkout module: the payment attempt and its hold (ADR 0137). It needs no
    // setting either.
    { resolve: "./src/modules/checkout" },
    // The store's own invoicing module: GST invoices and their numbers (ADR 0140). No setting
    // either.
    { resolve: "./src/modules/invoicing" },
    // The store's own logistics module: an order's shipments through Shiprocket (ADR 0141). No
    // setting either.
    { resolve: "./src/modules/logistics" },
    // The store's own pages module: each save of a page the operator edits in Admin (ADR 0175). No
    // setting either.
    { resolve: "./src/modules/pages" },
    // The store's own refunds module: the refunds that wait for the operator (ADR 0200). No setting
    // either.
    { resolve: "./src/modules/refunds" },
    // The store's own accounts module: the accounts that were closed (ADR 0217). No setting either.
    { resolve: "./src/modules/accounts" },
    { resolve: "@medusajs/medusa/fulfillment", options: { providers: [shiprocket] } },
    { resolve: "@medusajs/medusa/payment", options: { providers: [cod, ...razorpay] } },
    { resolve: "@medusajs/medusa/tax", options: { providers: [gst] } },
    {
      resolve: "@medusajs/medusa/auth",
      options: {
        providers: [
          {
            resolve: "@medusajs/medusa/auth-emailpass",
            id: "emailpass",
            // Each new password's scrypt hash (ADR 0089).
            options: { hashConfig: { ...PASSWORD_HASH } },
          },
          ...google,
        ],
        // Register's emailed code, sent straight through SES and never as a notification, so the
        // code is in no row (ADR 0130).
        ...(config.phase === "run" && {
          verification: {
            providers: [
              {
                resolve: "./src/modules/email-otp",
                id: EMAIL_CODE.provider,
                options: {
                  hash_secret: config.otpHashSecret,
                  ses: config.email,
                  storefront_url: config.storefrontUrl,
                } satisfies EmailOtpOptions,
              },
            ],
          },
        }),
      },
    },
    ...inRedis,
    ...files,
    ...email,
  ],
})
