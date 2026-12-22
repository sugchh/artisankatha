// The tests read the safe development values of .env.example, so they run
// the same on a fresh clone and on GitHub, where no .env exists.
process.loadEnvFile(".env.example")

// TEST_TYPE picks the tests, as in Medusa's own projects. A unit test sits beside
// its code in a __tests__ folder and needs no database. An HTTP test starts the
// store on Postgres.
const tests = {
  unit: { testMatch: ["**/src/**/__tests__/**/*.unit.spec.{ts,tsx}"] },
  // Two files at a time, each in a new worker (ADR 0028). Each file starts Medusa, and part
  // of the memory a start takes stays in the process after the file ends. A limit below any
  // worker's memory makes Jest start a new worker after every file.
  "integration:http": {
    testMatch: ["**/integration-tests/http/*.spec.ts"],
    maxWorkers: 2,
    workerIdleMemoryLimit: "1MB",
    // Each file starts with its worker's Redis database empty (ADR 0164).
    setupFilesAfterEnv: ["./integration-tests/empty-redis.ts"],
    // The fake services, such as the fake SES, run once for the whole run (ADR 0127).
    globalSetup: "./integration-tests/fakes-start.mjs",
    globalTeardown: "./integration-tests/fakes-stop.mjs",
  },
}[process.env.TEST_TYPE]
if (!tests) throw new Error("Set TEST_TYPE to unit or integration:http")

module.exports = {
  // React PDF and unpdf ship ES modules only: Jest keeps import() as tsc and ts-node do (ADR 0140).
  transform: {
    "^.+\\.[jt]s$": [
      "@swc/jest",
      {
        jsc: { parser: { syntax: "typescript", decorators: true } },
        module: { ignoreDynamic: true },
      },
    ],
    // An email's templates are React (ADR 0127). JSX is parsed in .tsx files only, since in a .ts
    // file a type in angle brackets would read as an element.
    "^.+\\.tsx$": [
      "@swc/jest",
      {
        jsc: {
          parser: { syntax: "typescript", tsx: true },
          transform: { react: { runtime: "automatic" } },
        },
        module: { ignoreDynamic: true },
      },
    ],
  },
  testEnvironment: "node",
  moduleFileExtensions: ["js", "ts", "tsx", "json"],
  modulePathIgnorePatterns: ["<rootDir>/.medusa/"],
  setupFiles: ["./integration-tests/setup.js"],
  ...tests,
}
