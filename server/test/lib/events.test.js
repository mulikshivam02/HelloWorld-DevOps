const events = require("../../lib/events")
const OTP = require("../../modules/identity/models/OTP")
const { sentMails } = require("../helpers")

describe("lib/events (in-process bus)", () => {
  it("delivers the plan §4 envelope to subscribers after publish returns", async () => {
    const seen = []
    events.subscribe("test.happened", "test-a", async (event) => seen.push(event))

    const published = events.publish("test.happened", { n: 1 }, { producer: "tests", correlationId: "req-1" })
    expect(seen).toHaveLength(0) // asynchronous: the producer does not wait
    await events.flush()

    expect(seen).toEqual([published])
    expect(published).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      type: "test.happened",
      version: 1,
      occurredAt: expect.any(String),
      producer: "tests",
      correlationId: "req-1",
      data: { n: 1 },
    })
  })

  it("isolates a failing listener from the producer and the other listeners", async () => {
    const seen = []
    events.subscribe("test.isolated", "test-failing", async () => {
      throw new Error("listener failed")
    })
    events.subscribe("test.isolated", "test-ok", async (event) => seen.push(event.data))

    expect(() => events.publish("test.isolated", { ok: true })).not.toThrow()
    await events.flush()
    expect(seen).toEqual([{ ok: true }])
  })

  it("subscribing again for the same consumer replaces the handler (no doubled side effects)", async () => {
    const calls = []
    events.subscribe("test.once", "test-consumer", async () => calls.push("first"))
    events.subscribe("test.once", "test-consumer", async () => calls.push("second"))
    events.publish("test.once", {})
    await events.flush()
    expect(calls).toEqual(["second"])
  })

  it("flush also waits for events published by listeners", async () => {
    const seen = []
    events.subscribe("test.first", "test-chain", async () => events.publish("test.second", {}))
    events.subscribe("test.second", "test-chain", async () => seen.push("second"))
    events.publish("test.first", {})
    await events.flush()
    expect(seen).toEqual(["second"])
  })
})

describe("no email from models", () => {
  it("creating an OTP document sends nothing (the old pre-save hook is gone)", async () => {
    await OTP.create({ email: "someone@example.test", otp: "123456" })
    expect(await sentMails()).toHaveLength(0)
  })
})
