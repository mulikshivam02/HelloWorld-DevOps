// Characterization tests for /api/v1/payment/*. Razorpay is the in-memory test double.
const crypto = require("crypto")
const http = require("http")
const request = require("supertest")
const Razorpay = require("razorpay")

const User = require("../../models/User")
const Course = require("../../models/Course")
const CourseProgress = require("../../models/CourseProgress")
const { app, api, bearer, sentMails } = require("../helpers")
const { createStudent, createInstructor, createCourse, enroll } = require("../factories")

const sign = (orderId, paymentId) =>
  crypto
    .createHmac("sha256", process.env.RAZORPAY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest("hex")

// Creates a Razorpay order through capturePayment, like the frontend does.
async function capture(student, courses) {
  const res = await api()
    .post("/api/v1/payment/capturePayment")
    .set(bearer(student))
    .send({ courses: courses.map((c) => String(c._id)) })
  return res.body.data
}

const verifyBody = (order, courses, paymentId = "pay_test_1") => ({
  razorpay_order_id: order.id,
  razorpay_payment_id: paymentId,
  razorpay_signature: sign(order.id, paymentId),
  courses: courses.map((c) => String(c._id)),
})

describe("POST /api/v1/payment/capturePayment", () => {
  it("200 creates a Razorpay order for the total price in paise", async () => {
    const { course: a } = await createCourse({ price: 100 })
    const { course: b } = await createCourse({ price: 250 })
    const student = await createStudent()

    const res = await api()
      .post("/api/v1/payment/capturePayment")
      .set(bearer(student))
      .send({ courses: [String(a._id), String(b._id)] })

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      success: true,
      data: { id: expect.stringMatching(/^order_/), amount: 35000, currency: "INR" },
    })
    expect(Razorpay.__create).toHaveBeenCalledWith({
      amount: 35000,
      currency: "INR",
      receipt: expect.any(String),
    })
  })

  it("200 success:false for an empty course list", async () => {
    const student = await createStudent()
    const res = await api().post("/api/v1/payment/capturePayment").set(bearer(student)).send({ courses: [] })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: false, message: "Please Provide Course ID" })
  })

  it("200 success:false for an unknown course", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    await Course.deleteOne({ _id: course._id })
    const res = await api()
      .post("/api/v1/payment/capturePayment")
      .set(bearer(student))
      .send({ courses: [String(course._id)] })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: false, message: "Could not find the Course" })
  })

  it("200 success:false when already enrolled", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    await enroll(student, course)
    const res = await api()
      .post("/api/v1/payment/capturePayment")
      .set(bearer(student))
      .send({ courses: [String(course._id)] })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: false, message: "Student is already Enrolled" })
  })

  it("500 when Razorpay fails", async () => {
    Razorpay.__create.mockRejectedValueOnce(new Error("razorpay down"))
    const student = await createStudent()
    const { course } = await createCourse()
    const res = await api()
      .post("/api/v1/payment/capturePayment")
      .set(bearer(student))
      .send({ courses: [String(course._id)] })
    expect(res.status).toBe(500)
    expect(res.body).toEqual({ success: false, message: "Could not initiate order." })
  })

  it.each(["Draft", "Archived"])("200 success:false for a %s course (D7)", async (status) => {
    const student = await createStudent()
    const { course } = await createCourse({ status })
    const res = await api()
      .post("/api/v1/payment/capturePayment")
      .set(bearer(student))
      .send({ courses: [String(course._id)] })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: false, message: "This course is not available for purchase" })
    expect(Razorpay.__create).not.toHaveBeenCalled()
  })

  it("401 for an instructor", async () => {
    const instructor = await createInstructor()
    const res = await api().post("/api/v1/payment/capturePayment").set(bearer(instructor)).send({ courses: [] })
    expect(res.status).toBe(401)
  })
})

describe("POST /api/v1/payment/verifyPayment", () => {
  it("200 enrolls the student after a valid signature and emails them", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    const order = await capture(student, [course])

    const res = await api()
      .post("/api/v1/payment/verifyPayment")
      .set(bearer(student))
      .send(verifyBody(order, [course]))

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: true, message: "Payment Verified" })
    expect((await Course.findById(course._id)).studentsEnroled.map(String)).toEqual([String(student._id)])
    const user = await User.findById(student._id)
    expect(user.courses.map(String)).toEqual([String(course._id)])
    expect(user.courseProgress).toHaveLength(1)
    expect(await CourseProgress.countDocuments({ userId: student._id, courseID: course._id })).toBe(1)

    const mails = await sentMails()
    expect(mails).toEqual([
      expect.objectContaining({ to: student.email, subject: `Successfully Enrolled into ${course.courseName}` }),
    ])
  })

  it("200 success:false when a field is missing", async () => {
    const student = await createStudent()
    const res = await api().post("/api/v1/payment/verifyPayment").set(bearer(student)).send({})
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: false, message: "Payment Failed" })
  })

  it("200 success:false and no enrollment for a bad signature", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    const order = await capture(student, [course])
    const res = await api()
      .post("/api/v1/payment/verifyPayment")
      .set(bearer(student))
      .send({ ...verifyBody(order, [course]), razorpay_signature: "0".repeat(64) })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: false, message: "Payment Failed" })
    expect((await Course.findById(course._id)).studentsEnroled).toHaveLength(0)
  })

  it("BUG §1.6: replaying the same verification enrolls twice and emails twice", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    const order = await capture(student, [course])
    const body = verifyBody(order, [course])

    await api().post("/api/v1/payment/verifyPayment").set(bearer(student)).send(body)
    await api().post("/api/v1/payment/verifyPayment").set(bearer(student)).send(body)

    expect((await Course.findById(course._id)).studentsEnroled).toHaveLength(2)
    expect(await CourseProgress.countDocuments({ userId: student._id, courseID: course._id })).toBe(2)
    expect(await sentMails()).toHaveLength(2)
  })

  it("BUG: enrolls whatever courses the client lists, not the courses that were paid for", async () => {
    const student = await createStudent()
    const { course: cheap } = await createCourse({ price: 1 })
    const { course: expensive } = await createCourse({ price: 5000 })
    const order = await capture(student, [cheap])

    const res = await api()
      .post("/api/v1/payment/verifyPayment")
      .set(bearer(student))
      .send(verifyBody(order, [expensive]))

    expect(res.body).toEqual({ success: true, message: "Payment Verified" })
    expect((await Course.findById(expensive._id)).studentsEnroled.map(String)).toEqual([String(student._id)])
  })

  // Over HTTP the second response throws inside the async handler (an unhandled
  // rejection that crashes the process under Express 4), so this pins the bug by
  // calling the controller with a response object that records every reply.
  it("BUG §1.6: replies twice (500, then 200 'Payment Verified') when a paid course no longer exists", async () => {
    const { verifyPayment } = require("../../controllers/payments")
    const student = await createStudent()
    const { course } = await createCourse()
    const order = await capture(student, [course])
    await Course.deleteOne({ _id: course._id })

    const replies = []
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code
        return this
      },
      json(body) {
        replies.push({ status: this.statusCode, body })
        return this
      },
    }
    await verifyPayment({ body: verifyBody(order, [course]), user: { id: String(student._id) } }, res)

    expect(replies).toEqual([
      { status: 500, body: { success: false, error: "Course not found" } },
      { status: 200, body: { success: true, message: "Payment Verified" } },
    ])
  })
})

describe("POST /api/v1/payment/sendPaymentSuccessEmail", () => {
  // The handler never responds (BUG §1.7), so these tests use their own server and
  // close its connections afterwards.
  let server
  beforeEach(() => {
    server = http.createServer(app).listen(0)
  })
  afterEach(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  })

  it("400 when a field is missing", async () => {
    const student = await createStudent()
    const res = await request(server)
      .post("/api/v1/payment/sendPaymentSuccessEmail")
      .set(bearer(student))
      .send({ orderId: "order_1" })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: "Please provide all the details" })
  })

  it("BUG §1.7: emails the receipt but never sends a response", async () => {
    const student = await createStudent()
    await expect(
      request(server)
        .post("/api/v1/payment/sendPaymentSuccessEmail")
        .set(bearer(student))
        .send({ orderId: "order_1", paymentId: "pay_1", amount: 49900 })
        .timeout(750)
    ).rejects.toThrow(/Timeout/)

    const mails = await sentMails()
    expect(mails).toEqual([expect.objectContaining({ to: student.email, subject: "Payment Received" })])
    expect(mails[0].html).toContain("499")
  })

  test.failing("responds 200 after emailing the receipt", async () => {
    const student = await createStudent()
    const res = await request(server)
      .post("/api/v1/payment/sendPaymentSuccessEmail")
      .set(bearer(student))
      .send({ orderId: "order_1", paymentId: "pay_1", amount: 49900 })
      .timeout(750)
    expect(res.status).toBe(200)
  })
})
