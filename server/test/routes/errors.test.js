// Errors thrown inside route handlers must become JSON responses, not crashes.
// (Express 4 does not catch rejected promises from async handlers on its own.)
const { api, bearer } = require("../helpers")
const { createStudent } = require("../factories")

describe("error handling", () => {
  it("500 JSON instead of a process crash when a handler throws outside its own try/catch", async () => {
    // capturePayment reads courses.length before its try block.
    const student = await createStudent()
    const res = await api().post("/api/v1/payment/capturePayment").set(bearer(student)).send({})
    expect(res.status).toBe(500)
    expect(res.body).toEqual({ success: false, message: "Internal server error" })
  })

  it("400 JSON for a malformed JSON body", async () => {
    const res = await api()
      .post("/api/v1/auth/login")
      .set("Content-Type", "application/json")
      .send('{"email": ')
    expect(res.status).toBe(400)
    expect(res.body.success).toBe(false)
    expect(typeof res.body.message).toBe("string")
  })

  it("the server keeps serving after such an error", async () => {
    const student = await createStudent()
    await api().post("/api/v1/payment/capturePayment").set(bearer(student)).send({})
    const res = await api().get("/")
    expect(res.status).toBe(200)
  })
})
