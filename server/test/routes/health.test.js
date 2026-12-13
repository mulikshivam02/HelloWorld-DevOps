// Probes, request ids and event correlation ids.
const mongoose = require("mongoose")

const events = require("../../lib/events")
const { api, flushEvents } = require("../helpers")

describe("probes", () => {
  it("GET /healthz is 200 while the process serves HTTP", async () => {
    const res = await api().get("/healthz")
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ status: "ok" })
  })

  it("GET /readyz is 200 while MongoDB is connected", async () => {
    const res = await api().get("/readyz")
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ status: "ready" })
  })

  it("GET /readyz is 503 while MongoDB is not connected", async () => {
    const dbName = mongoose.connection.name
    await mongoose.disconnect()
    try {
      const res = await api().get("/readyz")
      expect(res.status).toBe(503)
      expect(res.body).toEqual({ status: "not ready" })
    } finally {
      await mongoose.connect(process.env.MONGO_TEST_URI, { dbName })
    }
  })

  it("keeps GET / as before", async () => {
    const res = await api().get("/")
    expect(res.body).toEqual({ success: true, message: "Your server is up and running ..." })
  })
})

describe("request ids", () => {
  it("generates an x-request-id when none is sent", async () => {
    const res = await api().get("/healthz")
    expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/)
  })

  it("echoes a well-formed incoming x-request-id", async () => {
    const res = await api().get("/healthz").set("x-request-id", "req-abc_123")
    expect(res.headers["x-request-id"]).toBe("req-abc_123")
  })

  it.each([["bad id with spaces"], ["x".repeat(200)], ["<script>"]])(
    "replaces a malformed incoming x-request-id (%s)",
    async (incoming) => {
      const res = await api().get("/healthz").set("x-request-id", incoming)
      expect(res.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/)
    }
  )

  it("is the correlationId of events published while handling the request", async () => {
    const seen = []
    events.subscribe("otp.requested", "test-correlation", async (event) => seen.push(event))

    await api()
      .post("/api/v1/auth/sendotp")
      .set("x-request-id", "req-otp-1")
      .send({ email: "someone@example.test" })
    await flushEvents()

    expect(seen).toHaveLength(1)
    expect(seen[0]).toMatchObject({ producer: "identity", correlationId: "req-otp-1" })
  })
})
