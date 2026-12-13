// Errors thrown inside route handlers must become JSON responses, not crashes.
// (Express 4 does not catch rejected promises from async handlers on its own.)
const crypto = require("crypto")
const Razorpay = require("razorpay")

const { api, bearer } = require("../helpers")
const { createStudent } = require("../factories")

// verifyPayment has no try/catch of its own: a Razorpay failure propagates.
async function verifyWhileRazorpayIsDown() {
  Razorpay.__fetch.mockRejectedValueOnce(new Error("razorpay down"))
  const student = await createStudent()
  const signature = crypto
    .createHmac("sha256", process.env.RAZORPAY_SECRET)
    .update("order_x|pay_x")
    .digest("hex")
  return api()
    .post("/api/v1/payment/verifyPayment")
    .set(bearer(student))
    .send({ razorpay_order_id: "order_x", razorpay_payment_id: "pay_x", razorpay_signature: signature })
}

describe("error handling", () => {
  it("500 JSON instead of a process crash when a handler throws", async () => {
    const res = await verifyWhileRazorpayIsDown()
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
    await verifyWhileRazorpayIsDown()
    const res = await api().get("/")
    expect(res.status).toBe(200)
  })
})
