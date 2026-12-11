// CORS: only the origins in CLIENT_URL may make credentialed cross-origin calls (§1.8).
const request = require("supertest")

const { api } = require("../helpers")
const { createApp } = require("../../app")

describe("CORS", () => {
  it("allows the CLIENT_URL origin with credentials", async () => {
    const res = await api().get("/").set("Origin", "http://helloworld.test")
    expect(res.headers["access-control-allow-origin"]).toBe("http://helloworld.test")
    expect(res.headers["access-control-allow-credentials"]).toBe("true")
  })

  it("answers a preflight from the CLIENT_URL origin", async () => {
    const res = await api()
      .options("/api/v1/auth/login")
      .set("Origin", "http://helloworld.test")
      .set("Access-Control-Request-Method", "POST")
    expect(res.status).toBe(204)
    expect(res.headers["access-control-allow-origin"]).toBe("http://helloworld.test")
  })

  it("does not allow any other origin (no wildcard)", async () => {
    const res = await api().get("/").set("Origin", "http://evil.test")
    expect(res.headers["access-control-allow-origin"]).toBeUndefined()
  })

  it("accepts a comma-separated list of origins", async () => {
    const previous = process.env.CLIENT_URL
    process.env.CLIENT_URL = "http://helloworld.local, http://localhost:3000/"
    try {
      const app = createApp()
      for (const origin of ["http://helloworld.local", "http://localhost:3000"]) {
        const res = await request(app).get("/").set("Origin", origin)
        expect(res.headers["access-control-allow-origin"]).toBe(origin)
      }
    } finally {
      process.env.CLIENT_URL = previous
    }
  })
})
