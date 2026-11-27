import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "fs/promises"
import os from "os"
import path from "path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { isAuthEnabled, isEmailAllowed, safeCallbackPath, sanitizeUserId } from "@/lib/auth-config"
import { resolveGuard } from "@/lib/auth-guard"
import { LEGACY_MARKER, migrateLegacyWorkspace, storagePaths } from "@/lib/user-storage"

const FULL_ENV = { AUTH_SECRET: "s", AUTH_GOOGLE_ID: "id", AUTH_GOOGLE_SECRET: "secret" }

describe("isAuthEnabled", () => {
  it("is on only when all three values are set", () => {
    expect(isAuthEnabled(FULL_ENV)).toBe(true)
    expect(isAuthEnabled({ ...FULL_ENV, AUTH_SECRET: "" })).toBe(false)
    expect(isAuthEnabled({ ...FULL_ENV, AUTH_GOOGLE_ID: undefined })).toBe(false)
    expect(isAuthEnabled({})).toBe(false)
  })

  it("is off when AUTH_DISABLED is true", () => {
    expect(isAuthEnabled({ ...FULL_ENV, AUTH_DISABLED: "true" })).toBe(false)
    expect(isAuthEnabled({ ...FULL_ENV, AUTH_DISABLED: "false" })).toBe(true)
  })
})

describe("isEmailAllowed", () => {
  it("allows everyone when no list is set", () => {
    expect(isEmailAllowed("a@x.com", {})).toBe(true)
  })

  it("ignores case and spaces", () => {
    const env = { ALLOWED_EMAILS: " Me@Example.com , you@example.com " }
    expect(isEmailAllowed("me@example.com", env)).toBe(true)
    expect(isEmailAllowed(" YOU@example.COM ", env)).toBe(true)
  })

  it("turns away anyone else, and missing emails", () => {
    const env = { ALLOWED_EMAILS: "me@example.com" }
    expect(isEmailAllowed("other@example.com", env)).toBe(false)
    expect(isEmailAllowed(null, env)).toBe(false)
    expect(isEmailAllowed("", env)).toBe(false)
  })
})

describe("sanitizeUserId", () => {
  it("keeps letters, digits, underscore and dash", () => {
    expect(sanitizeUserId("1234567890_ab-CD")).toBe("1234567890_ab-CD")
  })

  it("drops path traversal characters", () => {
    expect(sanitizeUserId("../../etc/passwd")).toBe("etcpasswd")
    expect(sanitizeUserId("a/b\\c.d")).toBe("abcd")
  })

  it("refuses ids with nothing usable", () => {
    expect(sanitizeUserId("../..")).toBeNull()
    expect(sanitizeUserId("")).toBeNull()
    expect(sanitizeUserId(undefined)).toBeNull()
    expect(sanitizeUserId(42)).toBeNull()
  })
})

describe("safeCallbackPath", () => {
  it("keeps same-origin paths and rejects the rest", () => {
    expect(safeCallbackPath("/kanban?x=1")).toBe("/kanban?x=1")
    expect(safeCallbackPath("https://evil.example")).toBe("/")
    expect(safeCallbackPath("//evil.example")).toBe("/")
    expect(safeCallbackPath("/\\evil.example")).toBe("/")
    expect(safeCallbackPath("/signin")).toBe("/")
    expect(safeCallbackPath(undefined)).toBe("/")
  })
})

describe("storagePaths", () => {
  const base = path.join(path.sep, "data")

  it("uses the legacy paths when auth is off", () => {
    const paths = storagePaths({ kind: "local" }, base)
    expect(paths.workspaceFile).toBe(path.join(base, "workspace.json"))
    expect(paths.mediaDir).toBe(path.join(base, "media"))
  })

  it("uses the person's own folder when auth is on", () => {
    const paths = storagePaths({ kind: "user", id: "abc123", email: "a@x.com" }, base)
    expect(paths.workspaceFile).toBe(path.join(base, "users", "abc123", "workspace.json"))
    expect(paths.mediaDir).toBe(path.join(base, "users", "abc123", "media"))
  })

  it("never lets an id leave the users folder", () => {
    const paths = storagePaths({ kind: "user", id: "../../x", email: null }, base)
    expect(paths.root).toBe(path.join(base, "users", "x"))
    expect(() => storagePaths({ kind: "user", id: "../..", email: null }, base)).toThrow()
  })
})

describe("migrateLegacyWorkspace", () => {
  let base: string

  beforeEach(async () => {
    base = await mkdtemp(path.join(os.tmpdir(), "lifespace-test-"))
    await writeFile(path.join(base, "workspace.json"), '{"legacy":true}')
    await mkdir(path.join(base, "media"))
    await writeFile(path.join(base, "media", "pic.png"), "png")
  })

  afterEach(async () => {
    await rm(base, { recursive: true, force: true })
  })

  const owner = { kind: "user", id: "owner1", email: "Owner@Example.com" } as const
  const other = { kind: "user", id: "other1", email: "other@example.com" } as const
  const env = { OWNER_EMAIL: "owner@example.com" }

  async function present(file: string) {
    return stat(file).then(
      () => true,
      () => false,
    )
  }

  it("moves the legacy workspace and media to the owner", async () => {
    expect(await migrateLegacyWorkspace(owner, base, env)).toBe("moved")
    const paths = storagePaths(owner, base)
    expect(await readFile(paths.workspaceFile, "utf8")).toBe('{"legacy":true}')
    expect(await readFile(path.join(paths.mediaDir, "pic.png"), "utf8")).toBe("png")
    expect(await present(path.join(base, "workspace.json"))).toBe(false)
    expect(await present(path.join(base, "media"))).toBe(false)
    expect(await present(path.join(base, LEGACY_MARKER))).toBe(true)
  })

  it("does not give the legacy data to someone who is not the owner", async () => {
    expect(await migrateLegacyWorkspace(other, base, env)).toBe("not-target")
    expect(await present(storagePaths(other, base).workspaceFile)).toBe(false)
    expect(await present(path.join(base, "workspace.json"))).toBe(true)
  })

  it("does not give it to a second account after it has moved", async () => {
    await migrateLegacyWorkspace(owner, base, env)
    expect(await migrateLegacyWorkspace(other, base, {})).toBe("not-needed")
    expect(await present(storagePaths(other, base).workspaceFile)).toBe(false)
  })

  it("does not move again on a second run", async () => {
    await migrateLegacyWorkspace(owner, base, env)
    await writeFile(path.join(base, "workspace.json"), '{"newer":true}')
    expect(await migrateLegacyWorkspace(owner, base, env)).toBe("not-needed")
    expect(await readFile(storagePaths(owner, base).workspaceFile, "utf8")).toBe('{"legacy":true}')
  })

  it("falls back to the first allowed email, then to the first person in", async () => {
    const allowed = { ALLOWED_EMAILS: "owner@example.com,other@example.com" }
    expect(await migrateLegacyWorkspace(owner, base, allowed)).toBe("moved")
  })

  it("gives it to the first person in when nothing is configured", async () => {
    expect(await migrateLegacyWorkspace(other, base, {})).toBe("moved")
  })

  it("leaves local mode alone", async () => {
    expect(await migrateLegacyWorkspace({ kind: "local" }, base, env)).toBe("not-needed")
    expect(await present(path.join(base, "workspace.json"))).toBe(true)
  })
})

describe("resolveGuard", () => {
  const noSession = async () => null

  it("lets everyone in with the legacy paths when auth is off", async () => {
    const guard = await resolveGuard(noSession, {}, "/data")
    expect(guard.ok).toBe(true)
    if (guard.ok) expect(guard.paths.workspaceFile).toBe(path.join("/data", "workspace.json"))
  })

  it("returns 401 JSON when auth is on and there is no session", async () => {
    const guard = await resolveGuard(noSession, FULL_ENV, "/data")
    expect(guard.ok).toBe(false)
    if (!guard.ok) {
      expect(guard.response.status).toBe(401)
      expect(await guard.response.json()).toEqual({ error: "unauthorized" })
    }
  })

  it("returns 401 when the session lookup throws", async () => {
    const guard = await resolveGuard(
      async () => {
        throw new Error("bad cookie")
      },
      FULL_ENV,
      "/data",
    )
    expect(guard.ok).toBe(false)
  })

  it("returns 401 when the email is not on the allowlist", async () => {
    const session = async () => ({ user: { id: "u1", email: "nope@example.com" } })
    const guard = await resolveGuard(session, { ...FULL_ENV, ALLOWED_EMAILS: "me@example.com" }, "/data")
    expect(guard.ok).toBe(false)
  })

  it("scopes a valid session to the user's folder", async () => {
    const session = async () => ({ user: { id: "u1", email: "me@example.com" } })
    const guard = await resolveGuard(session, { ...FULL_ENV, ALLOWED_EMAILS: "ME@example.com" }, "/data")
    expect(guard.ok).toBe(true)
    if (guard.ok) expect(guard.paths.workspaceFile).toBe(path.join("/data", "users", "u1", "workspace.json"))
  })
})
