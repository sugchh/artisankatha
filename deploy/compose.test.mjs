import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"

// The production project, the Mac's layer on it (ADR 0146) and the image check's (ADR 0162), as
// Compose reads them, and the files of the two images they run. No run reads deploy/.env, so a test
// never sees, nor prints, a real value: --env-file names an empty file or one of the test's own, and
// the shell's own settings are left out.

const SHA = "0123456789abcdef0123456789abcdef01234567"
const REPO = path.dirname(import.meta.dirname)
const PRODUCTION = ["-f", "compose.prod.yml"]
const MAC = [...PRODUCTION, "-f", "compose.mac.yml"]
const IMAGE_CHECK = [...PRODUCTION, "-f", "compose.images.yml"]
const PROFILES = ["--profile", "migrate", "--profile", "seed"]
const LONG_RUNNING = ["backend", "caddy", "postgres", "redis", "storefront"]
/** Where each data store's image keeps its data. */
const DATA = { postgres: "/var/lib/postgresql/data", redis: "/data" }
/** The store's own images, whose Dockerfiles hold their healthchecks. */
const DOCKERFILES = { backend: "apps/backend/Dockerfile", storefront: "apps/storefront/Dockerfile" }

const read = (file) => readFileSync(path.join(REPO, file), "utf8")

/** Docker's own settings and nothing else: no setting of the store from the shell. */
function dockerEnv(extra = {}) {
  const kept = Object.entries(process.env).filter(
    ([name]) => ["PATH", "HOME", "USER", "TMPDIR"].includes(name) || name.startsWith("DOCKER_")
  )
  return { ...Object.fromEntries(kept), ...extra }
}

function compose(files, args, envFile = "/dev/null", digests = {}) {
  return execFileSync("docker", ["compose", ...files, "--env-file", envFile, ...args], {
    cwd: import.meta.dirname,
    env: dockerEnv({ IMAGE_TAG: SHA, ...digests }),
    encoding: "utf8",
  })
}

/** The project as Compose runs it, every profile's services included. */
const config = (files, envFile, digests) =>
  JSON.parse(compose(files, [...PROFILES, "config", "--format", "json"], envFile, digests))

/**
 * Each service's settings as the files write them: a name with no value is null, and ${…} stays as
 * written. Compose lists a merged service's settings as NAME=value lines here, so they are read back
 * into one object.
 */
function writtenSettings(files) {
  const { services } = JSON.parse(
    compose(files, [...PROFILES, "config", "--no-interpolate", "--format", "json"])
  )
  return Object.entries(services).map(([name, { environment = {} }]) => {
    const lines = Array.isArray(environment)
      ? environment.map((line) => (line.includes("=") ? line.split(/=(.*)/s) : [line, null]))
      : Object.entries(environment)
    return [name, Object.fromEntries(lines)]
  })
}

/** The services `up` starts: none behind a profile. */
const startedByUp = (files) => compose(files, ["config", "--services"]).split("\n").filter(Boolean)

/** The names a module's `const <name> = [ … ]` or `z.object({ … })` lists, read from its source. */
function namesIn(file, pattern) {
  const block = read(file).match(pattern)?.[1]
  assert.ok(block, `${file} no longer has ${pattern}`)
  return [...block.matchAll(/^ {2}"?([A-Z][A-Z0-9_]*)"?[:,]/gm)].map(([, name]) => name)
}
const SHAPE = /\nconst Shape = z\.object\(\{\n([\s\S]*?)\n\}\)/
const BACKEND_SHAPE = namesIn("apps/backend/src/config/env.ts", SHAPE)
const FAKES = namesIn(
  "apps/backend/src/config/env.ts",
  /\nconst FAKE_ADDRESSES = \[\n([\s\S]*?)\n\]/
)
const STOREFRONT_SHAPE = namesIn("apps/storefront/src/lib/env.ts", SHAPE)

// What the backend reads and the file deliberately never passes: the image sets NODE_ENV, PORT,
// MEDUSA_DISABLE_TELEMETRY and GIT_SHA, a production-mode process refuses the tests' fakes, and
// FILE_STORAGE would keep photographs out of R2.
const BACKEND_NOT_PASSED = [
  "NODE_ENV",
  "PORT",
  "MEDUSA_DISABLE_TELEMETRY",
  "GIT_SHA",
  "FILE_STORAGE",
  ...FAKES,
]
// The image sets NODE_ENV and GIT_SHA, and next build writes the public values into it.
const STOREFRONT_NOT_PASSED = STOREFRONT_SHAPE.filter(
  (name) => ["NODE_ENV", "GIT_SHA"].includes(name) || name.startsWith("NEXT_PUBLIC_")
)
const BACKEND_SERVICES = ["backend", "migrate", "seed"]
/** The app whose image each of the store's own services runs. */
const APPS = { backend: "backend", migrate: "backend", seed: "backend", storefront: "storefront" }
/** The digests a release gives for the store's two images, as the server's .env holds them. */
const DIGESTS = {
  BACKEND_DIGEST: `sha256:${"b".repeat(64)}`,
  STOREFRONT_DIGEST: `sha256:${"5".repeat(64)}`,
}
/**
 * The store's own image of an app, given a release's digests or none: production's from GitHub's
 * registry, and the Mac's and the image check's built there.
 */
const OURS = {
  production: (app, digests) => {
    const digest = digests[`${app.toUpperCase()}_DIGEST`]
    return `ghcr.io/sugchh/artisankatha-${app}:${SHA}${digest ? `@${digest}` : ""}`
  },
  "the Mac": (app) => `artisankatha-${app}:mac-${SHA}`,
  "the image check": (app) => `artisankatha-${app}:images-${SHA}`,
}

// The settings the files may write a value for: none of them a secret. Every other name has no
// value in the file, so Compose reads it from the .env.
const WRITTEN_SETTINGS = new Set([
  "LOG_LEVEL",
  "DATABASE_URL",
  "REDIS_URL",
  "STOREFRONT_URL",
  "ADMIN_URL",
  "STORE_CORS",
  "ADMIN_CORS",
  "AUTH_CORS",
  "STOREFRONT_INTERNAL_URL",
  "APP_ENV",
  "MEDUSA_BACKEND_URL",
  "POSTGRES_USER",
  "POSTGRES_DB",
  "REDISCLI_AUTH",
  // Each app's own of the .env's two.
  "SENTRY_DSN",
  "STOREFRONT_HOST",
  "STOREFRONT_ORIGIN",
  "WWW_HOST",
  "API_HOST",
  "ADMIN_HOST",
])

for (const [label, files] of [
  ["production", PRODUCTION],
  ["the Mac", MAC],
  ["the image check", IMAGE_CHECK],
]) {
  test(`${label}: only Caddy publishes a port, on 127.0.0.1:8080`, () => {
    const published = Object.entries(config(files).services).flatMap(([name, service]) =>
      (service.ports ?? []).map((port) => `${name} ${port.host_ip}:${port.published}`)
    )
    assert.deepEqual(published, ["caddy 127.0.0.1:8080"])
  })

  test(`${label}: the store's images are IMAGE_TAG's, by the digests given if any, and every other is pinned by its digest`, () => {
    for (const digests of [DIGESTS, {}]) {
      for (const [name, { image }] of Object.entries(config(files, undefined, digests).services)) {
        if (APPS[name]) assert.equal(image, OURS[label](APPS[name], digests), name)
        else assert.match(image, /@sha256:[0-9a-f]{64}$/, `${name} runs ${image}`)
      }
    }
  })

  test(`${label}: no secret has a value in the file`, () => {
    for (const [name, settings] of writtenSettings(files)) {
      for (const [setting, value] of Object.entries(settings)) {
        if (value === null) continue
        assert.ok(WRITTEN_SETTINGS.has(setting), `${name} is given ${setting} in the file`)
        assert.doesNotMatch(value, /:\/\/[^:/]*:[^@$]+@/, `${name}'s ${setting} holds a password`)
      }
    }
  })

  test(`${label}: the backend gets every setting it reads but the image's, the fakes and FILE_STORAGE`, () => {
    const expected = BACKEND_SHAPE.filter((name) => !BACKEND_NOT_PASSED.includes(name)).sort()
    const { services } = config(files)
    for (const name of BACKEND_SERVICES.filter((name) => services[name])) {
      assert.deepEqual(Object.keys(services[name].environment).sort(), expected, name)
      assert.equal(services[name].environment.LOG_LEVEL, "info", name)
    }
  })

  test(`${label}: the storefront gets every setting it reads at run time`, () => {
    const expected = STOREFRONT_SHAPE.filter((name) => !STOREFRONT_NOT_PASSED.includes(name))
    const { environment } = config(files).services.storefront
    assert.deepEqual(Object.keys(environment).sort(), expected.sort())
  })

  test(`${label}: up never starts a one-shot, and every service it starts has a healthcheck`, () => {
    assert.deepEqual(startedByUp(files).sort(), LONG_RUNNING)
    const { services } = config(files)
    for (const name of LONG_RUNNING) {
      const { healthcheck } = services[name]
      assert.ok(healthcheck, `${name} has no healthcheck`)
      assert.notEqual(healthcheck.disable, true, `${name}'s healthcheck is off`)
      // Without a test of its own, a healthcheck runs the image's.
      if (!healthcheck.test) {
        assert.ok(DOCKERFILES[name], `${name}'s healthcheck has no test`)
        assert.match(
          read(DOCKERFILES[name]),
          /^HEALTHCHECK /m,
          `${name}'s image has no healthcheck`
        )
      }
    }
  })

  test(`${label}: the one-shots run the image the backend runs, by its digest, or built as the backend's is`, () => {
    const { services } = config(files, undefined, DIGESTS)
    const image = ({ image, pull_policy, build }) => ({ image, pull_policy, build })
    for (const name of BACKEND_SERVICES.filter((name) => services[name])) {
      assert.deepEqual(image(services[name]), image(services.backend), name)
    }
  })

  test(`${label}: Postgres's and Redis's data are on named volumes, since the next down loses an anonymous volume or the container's own files`, () => {
    const { services, volumes } = config(files)
    for (const [name, target] of Object.entries(DATA)) {
      const mount = services[name].volumes?.find((volume) => volume.target === target)
      assert.equal(mount?.type, "volume", `${name}'s ${target} is not on a volume`)
      assert.ok(volumes?.[mount.source], `${name}'s ${target} is not on a named volume`)
    }
  })

  test(`${label}: the backend gets a minute to stop, so the event it runs can finish`, () => {
    assert.equal(config(files).services.backend.stop_grace_period, "1m0s")
  })

  test(`${label}: every service runs under an init, gains no privileges and has a memory limit`, () => {
    for (const [name, service] of Object.entries(config(files).services)) {
      assert.equal(service.init, true, `${name} runs without an init`)
      assert.ok(
        service.security_opt?.some((option) => /^no-new-privileges([:=]true)?$/.test(option)),
        `${name} may gain privileges`
      )
      assert.ok(Number(service.mem_limit) > 0, `${name} has no memory limit`)
    }
  })
}

for (const [label, files] of [
  ["production", PRODUCTION],
  ["the Mac", MAC],
]) {
  test(`${label}: the edge's hosts are the addresses the backend links to`, () => {
    const { backend, caddy } = config(files).services
    const storefront = new URL(backend.environment.STOREFRONT_URL)
    assert.equal(caddy.environment.STOREFRONT_HOST, storefront.hostname)
    assert.equal(caddy.environment.STOREFRONT_ORIGIN, storefront.origin)
    assert.equal(caddy.environment.WWW_HOST, `www.${storefront.hostname}`)
    assert.equal(caddy.environment.API_HOST, `api.${storefront.hostname}`)
    assert.equal(caddy.environment.ADMIN_HOST, new URL(backend.environment.ADMIN_URL).hostname)
    assert.equal(backend.environment.STORE_CORS, storefront.origin)
    assert.equal(backend.environment.ADMIN_CORS, new URL(backend.environment.ADMIN_URL).origin)
  })
}

test("production's project name never changes: Compose names its volumes after it", () => {
  assert.equal(config(PRODUCTION).name, "artisankatha-production")
})

test("production: Compose names the images of the services one depends on with its own, and switch.sh's check of a digest keeps the service's own alone", () => {
  // The filter check_digest puts Compose's list through, as switch.sh writes it.
  const filter = read("deploy/switch.sh").match(/config --images "\$1" \| (grep [^)]*)\)/)?.[1]
  assert.ok(filter, "switch.sh no longer filters the images Compose names")
  const { services } = config(PRODUCTION, undefined, DIGESTS)
  // What deploy.test.mjs's stand-in for Docker names: each service's own image, and the images of
  // the services it depends on.
  const NAMED = { backend: ["postgres", "redis"], storefront: ["backend", "postgres", "redis"] }
  for (const [service, others] of Object.entries(NAMED)) {
    const named = compose(PRODUCTION, ["config", "--images", service], undefined, DIGESTS)
    assert.deepEqual(
      named.trim().split("\n").sort(),
      [service, ...others].map((name) => services[name].image).sort(),
      service
    )
    const kept = execFileSync("bash", ["-c", filter, "check_digest", service], {
      input: named,
      encoding: "utf8",
    })
    assert.equal(kept, `${OURS.production(service, DIGESTS)}\n`, service)
  }
})

test("production logs to journald, under each container's name", () => {
  for (const [service, { logging }] of Object.entries(config(PRODUCTION).services)) {
    assert.deepEqual(logging, { driver: "journald", options: { tag: "{{.Name}}" } }, service)
  }
})

test("the Mac's project name never changes, so its volumes are never production's or the dev stack's", () => {
  assert.equal(config(MAC).name, "artisankatha-mac")
})

test("the Mac runs as APP_ENV=test, logging to Docker's local driver", () => {
  const { services } = config(MAC)
  for (const [service, { logging }] of Object.entries(services)) {
    // journald's tag left behind would stop the local driver from starting the container.
    assert.deepEqual(logging, { driver: "local" }, service)
  }
  for (const service of [...BACKEND_SERVICES, "storefront"]) {
    assert.equal(services[service].environment.APP_ENV, "test", service)
  }
})

test("the Mac's seed runs only under its own profile, with the seed's folder read-only", () => {
  const { seed } = config(MAC).services
  assert.deepEqual(seed.profiles, ["seed"])
  assert.deepEqual(
    seed.volumes.map(({ source, target, read_only }) => [source, target, read_only]),
    [[path.join(REPO, "apps/backend/seed"), "/app/apps/backend/seed", true]]
  )
})

test("the Mac builds both of the store's images from this commit, with every argument each Dockerfile declares and the storefront's public values from its .env, and never pulls or pushes either", () => {
  const folder = mkdtempSync(path.join(tmpdir(), "deploy-env-"))
  const envFile = path.join(folder, ".env")
  writeFileSync(
    envFile,
    "NEXT_PUBLIC_MEDIA_URL=https://media.example.test\nNEXT_PUBLIC_TURNSTILE_SITE_KEY=0xSITEKEY\n"
  )
  try {
    const { services } = config(MAC, envFile)
    for (const [name, app] of Object.entries(APPS)) {
      const { image, pull_policy, build } = services[name]
      // With no registry's name in it, a push can send the image nowhere.
      assert.doesNotMatch(image, /\//, name)
      assert.equal(pull_policy, "never", name)
      assert.equal(build?.context, REPO, name)
      assert.equal(build.dockerfile, DOCKERFILES[app], name)
      const declared = [...read(DOCKERFILES[app]).matchAll(/^ARG (\w+)/gm)].map(([, arg]) => arg)
      assert.deepEqual(Object.keys(build.args).sort(), declared.sort(), name)
      assert.equal(build.args.GIT_SHA, SHA, name)
    }
    const { backend, storefront } = services
    const { args } = storefront.build
    assert.equal(args.NEXT_PUBLIC_SITE_URL, backend.environment.STOREFRONT_URL)
    assert.equal(args.NEXT_PUBLIC_MEDIA_URL, "https://media.example.test")
    assert.equal(args.NEXT_PUBLIC_TURNSTILE_SITE_KEY, "0xSITEKEY")
    // Nobody who opens the Mac's store is a visitor of the live one.
    assert.equal(args.NEXT_PUBLIC_CF_BEACON_TOKEN, "")
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test("the image check's project name is its own, so it can never meet production's or the Mac's containers and volumes", () => {
  assert.equal(config(IMAGE_CHECK).name, "artisankatha-images")
})

test("the image check: every container is on a network with no way out, and Caddy alone is on a second one, which its port is published from", () => {
  const { services, networks } = config(IMAGE_CHECK)
  const open = Object.keys(networks).filter((name) => !networks[name].internal)
  const joined = (service) => Object.keys(services[service].networks).sort()
  assert.deepEqual(open, ["edge"])
  for (const service of Object.keys(services)) {
    assert.deepEqual(
      joined(service),
      service === "caddy" ? ["default", "edge"] : ["default"],
      service
    )
  }
})

test("the image check runs as APP_ENV=test, logging to Docker's local driver", () => {
  const { services } = config(IMAGE_CHECK)
  for (const [service, { logging }] of Object.entries(services)) {
    assert.deepEqual(logging, { driver: "local" }, service)
  }
  for (const service of [...BACKEND_SERVICES, "storefront"]) {
    assert.equal(services[service].environment.APP_ENV, "test", service)
  }
})

test("the image check's seed runs only under its own profile, with the seed's folder read-only", () => {
  const { seed } = config(IMAGE_CHECK).services
  assert.deepEqual(seed.profiles, ["seed"])
  assert.deepEqual(
    seed.volumes.map(({ source, target, read_only }) => [source, target, read_only]),
    [[path.join(REPO, "apps/backend/seed"), "/app/apps/backend/seed", true]]
  )
})

test("the image check's hosts are four names under localhost, on port 8080, and the backend links to them", () => {
  const { backend, caddy } = config(IMAGE_CHECK).services
  assert.deepEqual(caddy.environment, {
    STOREFRONT_HOST: "storefront.localhost",
    STOREFRONT_ORIGIN: "http://storefront.localhost:8080",
    WWW_HOST: "www.localhost",
    API_HOST: "api.localhost",
    ADMIN_HOST: "admin.localhost",
  })
  const { STOREFRONT_URL, ADMIN_URL, STORE_CORS, ADMIN_CORS, AUTH_CORS } = backend.environment
  assert.equal(STOREFRONT_URL, "http://storefront.localhost:8080")
  assert.equal(ADMIN_URL, "http://admin.localhost:8080/app")
  assert.equal(STORE_CORS, "http://storefront.localhost:8080")
  assert.equal(ADMIN_CORS, "http://admin.localhost:8080")
  assert.equal(AUTH_CORS, "http://admin.localhost:8080")
})

test("the image check builds both of the store's images from this commit, with every argument each Dockerfile declares and public values of its own, and never pulls or pushes either", () => {
  const { services } = config(IMAGE_CHECK)
  for (const [name, app] of Object.entries(APPS)) {
    const { image, pull_policy, build } = services[name]
    // With no registry's name in it, a push can send the image nowhere.
    assert.doesNotMatch(image, /\//, name)
    assert.equal(pull_policy, "never", name)
    assert.equal(build?.context, REPO, name)
    assert.equal(build.dockerfile, DOCKERFILES[app], name)
    const declared = [...read(DOCKERFILES[app]).matchAll(/^ARG (\w+)/gm)].map(([, arg]) => arg)
    assert.deepEqual(Object.keys(build.args).sort(), declared.sort(), name)
  }
  assert.deepEqual(services.storefront.build.args, {
    GIT_SHA: SHA,
    NEXT_PUBLIC_SITE_URL: "http://storefront.localhost:8080",
    NEXT_PUBLIC_MEDIA_URL: "http://media.localhost:9000",
    // Cloudflare's test key, and no visitor count's token.
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
    NEXT_PUBLIC_CF_BEACON_TOKEN: "",
  })
  assert.deepEqual(services.backend.build.args, { GIT_SHA: SHA })
})

test("both images start from one base, the Node release .nvmrc names, pinned by its digest", () => {
  const [backend, storefront] = Object.values(DOCKERFILES).map(
    (file) => read(file).match(/^FROM (\S+) AS base$/m)?.[1]
  )
  assert.equal(storefront, backend)
  const release = read(".nvmrc").trim().replaceAll(".", "\\.")
  assert.match(backend ?? "", new RegExp(`^node:${release}-[\\w.-]+@sha256:[0-9a-f]{64}$`))
})

test("neither image's build reads an env file: both ignore files leave out every .env", () => {
  for (const file of Object.values(DOCKERFILES)) {
    const lines = read(`${file}.dockerignore`)
      .split("\n")
      .map((line) => line.trim())
    assert.ok(lines.includes("**/.env*"), `${file}.dockerignore lets an env file in`)
    const back = lines.filter((line) => line.startsWith("!") && line.includes(".env"))
    assert.deepEqual(back, [], `${file}.dockerignore lets an env file back in`)
  }
})
