import { defineConfig, loadEnv } from "@medusajs/framework/utils"

loadEnv(process.env.NODE_ENV || "development", process.cwd())

/** Reads one setting from the environment, and stops the start when it is missing. */
function setting(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(`${name} is not set. Copy .env.example to .env in apps/backend.`)
  }
  return value
}

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: setting("DATABASE_URL"),
    redisUrl: setting("REDIS_URL"),
    http: {
      storeCors: setting("STORE_CORS"),
      adminCors: setting("ADMIN_CORS"),
      authCors: setting("AUTH_CORS"),
      jwtSecret: setting("JWT_SECRET"),
      cookieSecret: setting("COOKIE_SECRET"),
    },
  },
})
