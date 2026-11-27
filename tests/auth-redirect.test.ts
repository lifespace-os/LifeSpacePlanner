import { describe, expect, it } from "vitest"
import { signInRedirectUrl } from "@/lib/auth-redirect"

describe("signInRedirectUrl", () => {
  it("returns an absolute URL on the request origin", () => {
    const url = signInRedirectUrl("https://planner.example.com/kanban?x=1", "/kanban", "?x=1")
    expect(url.href).toBe("https://planner.example.com/signin?callbackUrl=%2Fkanban%3Fx%3D1")
  })

  it("does not throw for the root path and is never relative", () => {
    const url = signInRedirectUrl(new URL("http://127.0.0.1:3000/"), "/", "")
    expect(url.href).toBe("http://127.0.0.1:3000/signin?callbackUrl=%2F")
    expect(() => new URL(url.href)).not.toThrow()
  })
})
