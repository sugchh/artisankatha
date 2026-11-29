import path from "node:path"

// Where the browser tests' stack answers: the addresses in both apps' .env.example. The config
// starts the stack on them, and a journey that talks to the backend itself reads them here.
export const STOREFRONT = "http://localhost:3000"
export const BACKEND = "http://localhost:9000"

/** The backend's start writes the publishable key into this file, and the storefront's reads it. */
export const KEY_FILE = path.join(__dirname, "..", "test-results", "publishable-key")
