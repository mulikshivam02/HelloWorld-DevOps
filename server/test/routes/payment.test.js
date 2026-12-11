// Tests for /api/v1/payment/*. Razorpay is the in-memory test double.
const crypto = require("crypto")
const Razorpay = require("razorpay")

const User = require("../../modules/identity/models/User")
const Course = require("../../modules/course/models/Course")
const CourseProgress = require("../../modules/enrollment/models/CourseProgress")
const Enrollment = require("../../modules/enrollment/models/Enrollment")
const { api, bearer, sentMails, flushEvents } = require("../helpers")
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

const verify = (student, body) =>
  api().post("/api/v1/payment/verifyPayment").set(bearer(student)).send(body)

describe("POST /api/v1/payment/capturePayment", () => {
  it("200 creates a Razorpay order for the total price, recording buyer and courses in its notes", async () => {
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
      notes: { userId: String(student._id), courseIds: `${a._id},${b._id}` },
    })
  })

  it.each([[[]], [undefined], ["not-a-list"]])("200 success:false for courses=%j", async (courses) => {
    const student = await createStudent()
    const res = await api().post("/api/v1/payment/capturePayment").set(bearer(student)).send({ courses })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: false, message: "Please Provide Course ID" })
  })

  it("200 success:false for more than 10 courses (they must fit in the order notes)", async () => {
    const student = await createStudent()
    const ids = Array.from({ length: 11 }, () => "6600000000000000000000aa")
    const res = await api().post("/api/v1/payment/capturePayment").set(bearer(student)).send({ courses: ids })
    expect(res.body).toEqual({ success: false, message: "You can buy at most 10 courses at once" })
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
  const enrolledCourseIds = async (student) =>
    (await Enrollment.find({ userId: student._id, status: "active" })).map((e) => String(e.courseId))

  it("200 enrolls the student after a valid signature and emails enrollment + receipt", async () => {
    const student = await createStudent()
    const { course } = await createCourse({ price: 499 })
    const order = await capture(student, [course])

    const res = await verify(student, verifyBody(order, [course]))

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: true, message: "Payment Verified" })
    const enrollment = await Enrollment.findOne({ userId: student._id, courseId: course._id })
    expect(enrollment).toMatchObject({ status: "active", orderId: order.id })
    expect(await CourseProgress.countDocuments({ userId: student._id, courseID: course._id })).toBe(1)

    // Emails are sent by independent listeners, so their order is not guaranteed.
    const mails = await sentMails()
    expect(mails).toHaveLength(2)
    const enrolledMail = mails.find((m) => m.subject === `Successfully Enrolled into ${course.courseName}`)
    const receipt = mails.find((m) => m.subject === "Payment Received")
    expect(enrolledMail).toMatchObject({ to: student.email })
    expect(receipt).toMatchObject({ to: student.email })
    // The receipt amount comes from the Razorpay order (in paise), not from the client.
    expect(receipt.html).toContain("499")
    expect(receipt.html).toContain(order.id)
  })

  it("keeps writing the legacy Course.studentsEnroled copy, but no longer User.courses", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    const order = await capture(student, [course])

    await verify(student, verifyBody(order, [course]))
    await flushEvents()

    expect((await Course.findById(course._id)).studentsEnroled.map(String)).toEqual([String(student._id)])
    const user = await User.findById(student._id)
    expect(user.courses).toHaveLength(0)
    expect(user.courseProgress).toHaveLength(0)
  })

  it("200 success:false when a field is missing", async () => {
    const student = await createStudent()
    const res = await verify(student, {})
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: false, message: "Payment Failed" })
  })

  it("200 success:false and no enrollment for a bad signature", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    const order = await capture(student, [course])
    const res = await verify(student, { ...verifyBody(order, [course]), razorpay_signature: "0".repeat(64) })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: false, message: "Payment Failed" })
    expect(await enrolledCourseIds(student)).toEqual([])
  })

  it("is idempotent: replaying the same verification enrolls and emails once (§1.6)", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    const order = await capture(student, [course])
    const body = verifyBody(order, [course])

    const first = await verify(student, body)
    const second = await verify(student, body)

    expect(first.body).toEqual({ success: true, message: "Payment Verified" })
    expect(second.body).toEqual({ success: true, message: "Payment Verified" })
    expect(await Enrollment.countDocuments({ userId: student._id, courseId: course._id })).toBe(1)
    expect(await CourseProgress.countDocuments({ userId: student._id, courseID: course._id })).toBe(1)
    expect(await sentMails()).toHaveLength(2)
    expect((await Course.findById(course._id)).studentsEnroled).toHaveLength(1)
  })

  it("enrolls the courses that were paid for, ignoring the courses the client lists", async () => {
    const student = await createStudent()
    const { course: cheap } = await createCourse({ price: 1 })
    const { course: expensive } = await createCourse({ price: 5000 })
    const order = await capture(student, [cheap])

    const res = await verify(student, verifyBody(order, [expensive]))

    expect(res.body).toEqual({ success: true, message: "Payment Verified" })
    expect(await enrolledCourseIds(student)).toEqual([String(cheap._id)])
  })

  it("200 success:false when the order was created for another user", async () => {
    const buyer = await createStudent()
    const other = await createStudent()
    const { course } = await createCourse()
    const order = await capture(buyer, [course])

    const res = await verify(other, verifyBody(order, [course]))

    expect(res.body).toEqual({ success: false, message: "Payment Failed" })
    expect(await enrolledCourseIds(other)).toEqual([])
    expect(await enrolledCourseIds(buyer)).toEqual([])
  })

  it("404 with a single JSON reply when a paid course no longer exists (§1.6)", async () => {
    const student = await createStudent()
    const { course } = await createCourse()
    const order = await capture(student, [course])
    await Course.deleteOne({ _id: course._id })

    const res = await verify(student, verifyBody(order, [course]))

    expect(res.status).toBe(404)
    expect(res.body).toEqual({ success: false, message: "Course not found" })
    expect(await enrolledCourseIds(student)).toEqual([])
  })
})

describe("POST /api/v1/payment/sendPaymentSuccessEmail", () => {
  it("400 when a field is missing", async () => {
    const student = await createStudent()
    const res = await api()
      .post("/api/v1/payment/sendPaymentSuccessEmail")
      .set(bearer(student))
      .send({ orderId: "order_1" })
    expect(res.status).toBe(400)
    expect(res.body).toEqual({ success: false, message: "Please provide all the details" })
  })

  it("200, and sends no second receipt (verifyPayment already sent it) (§1.7)", async () => {
    const student = await createStudent()
    const res = await api()
      .post("/api/v1/payment/sendPaymentSuccessEmail")
      .set(bearer(student))
      .send({ orderId: "order_1", paymentId: "pay_1", amount: 49900 })
      .timeout(2000)
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: true, message: "Payment receipt sent" })
    expect(await sentMails()).toHaveLength(0)
  })
})
