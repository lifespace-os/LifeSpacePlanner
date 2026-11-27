import { describe, expect, it } from "vitest"
import { stableUserId } from "@/lib/auth-config"
import { storagePaths } from "@/lib/user-storage"

const BASE = "/data"

function fileFor(account: { providerAccountId?: unknown } | null, email = "a@x.com") {
  const id = stableUserId(account)
  if (!id) return null
  return storagePaths({ kind: "user", id, email }, BASE).workspaceFile
}

describe("stable user id", () => {
  it("opens the same folder for the same Google account on every sign-in", () => {
    // Auth.js gives each OAuth sign-in a new random user.id; only the account id is stable.
    const first = fileFor({ providerAccountId: "108234567890123456789" })
    const second = fileFor({ providerAccountId: "108234567890123456789" })
    expect(first).toBe("/data/users/108234567890123456789/workspace.json")
    expect(second).toBe(first)
  })

  it("opens different folders for different Google accounts", () => {
    expect(fileFor({ providerAccountId: "111" })).not.toBe(fileFor({ providerAccountId: "222" }))
  })

  it("refuses a sign-in with no usable account id", () => {
    expect(stableUserId(null)).toBeNull()
    expect(stableUserId(undefined)).toBeNull()
    expect(stableUserId({})).toBeNull()
    expect(stableUserId({ providerAccountId: "" })).toBeNull()
    expect(stableUserId({ providerAccountId: "../.." })).toBeNull()
  })
})
