// The tests read the safe development values of .env.example, so they run
// the same on a fresh clone and on GitHub, where no .env exists.
process.loadEnvFile(".env.example")

// TEST_TYPE picks the tests, as in Medusa's own projects. A unit test sits beside
// its code in a __tests__ folder and needs no database. An HTTP test starts the
// store on Postgres.
const testMatch = {
  unit: ["**/src/**/__tests__/**/*.unit.spec.ts"],
  "integration:http": ["**/integration-tests/http/*.spec.ts"],
}[process.env.TEST_TYPE]
if (!testMatch) throw new Error("Set TEST_TYPE to unit or integration:http")

module.exports = {
  transform: {
    "^.+\\.[jt]s$": ["@swc/jest", { jsc: { parser: { syntax: "typescript", decorators: true } } }],
  },
  testEnvironment: "node",
  moduleFileExtensions: ["js", "ts", "json"],
  modulePathIgnorePatterns: ["<rootDir>/.medusa/"],
  setupFiles: ["./integration-tests/setup.js"],
  testMatch,
}
