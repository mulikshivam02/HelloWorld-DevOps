const { instance } = require("../razorpay")
const courseService = require("../../course/service")
const crypto = require("crypto")
const enrollmentService = require("../../enrollment/service")
const events = require("../../../lib/events")
const logger = require("../../../lib/logger")

// Razorpay order notes hold at most 256 characters per value; ten 24-character course
// ids joined by commas fit.
const MAX_COURSES_PER_ORDER = 10

// Capture the payment and initiate the Razorpay order
exports.capturePayment = async (req, res) => {
  const { courses } = req.body
  const userId = req.user.id
  if (!Array.isArray(courses) || courses.length === 0) {
    return res.json({ success: false, message: "Please Provide Course ID" })
  }
  if (courses.length > MAX_COURSES_PER_ORDER) {
    return res.json({
      success: false,
      message: `You can buy at most ${MAX_COURSES_PER_ORDER} courses at once`,
    })
  }

  let total_amount = 0

  try {
    // Prices and status come from the course module, in the requested order
    const purchaseInfo = await courseService.getPurchaseInfo(courses)
    for (const course of purchaseInfo) {
      // If the course is not found, return an error
      if (!course) {
        return res
          .status(200)
          .json({ success: false, message: "Could not find the Course" })
      }

      // Only published courses are for sale (Draft and Archived are not, D7)
      if (course.status !== "Published") {
        return res.status(200).json({
          success: false,
          message: "This course is not available for purchase",
        })
      }

      // Check if the user is already enrolled in the course
      if (await enrollmentService.isEnrolled(userId, course.id)) {
        return res
          .status(200)
          .json({ success: false, message: "Student is already Enrolled" })
      }

      // Add the price of the course to the total amount
      total_amount += course.price
    }
  } catch (error) {
    logger.error({ err: error }, "Request failed")
    return res.status(500).json({ success: false, message: error.message })
  }

  const options = {
    amount: total_amount * 100,
    currency: "INR",
    receipt: Math.random(Date.now()).toString(),
    // What was paid for is recorded on the order itself; verifyPayment enrolls exactly
    // these courses for exactly this user, whatever the client sends later.
    notes: {
      userId: String(userId),
      courseIds: courses.map(String).join(","),
    },
  }

  try {
    // Initiate the payment using Razorpay
    const paymentResponse = await instance.orders.create(options)
    res.json({
      success: true,
      data: paymentResponse,
    })
  } catch (error) {
    logger.error({ err: error }, "Request failed")
    res
      .status(500)
      .json({ success: false, message: "Could not initiate order." })
  }
}

function isValidSignature(orderId, paymentId, signature) {
  const expected = crypto
    .createHmac("sha256", process.env.RAZORPAY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest()
  const received = Buffer.from(String(signature), "hex")
  return received.length === expected.length && crypto.timingSafeEqual(received, expected)
}

const paymentFailed = (res) =>
  res.status(200).json({ success: false, message: "Payment Failed" })

// verify the payment
// Every path sends exactly one response. Errors not handled here (e.g. Razorpay being
// unreachable) go to the app's error handler.
exports.verifyPayment = async (req, res) => {
  const razorpay_order_id = req.body?.razorpay_order_id
  const razorpay_payment_id = req.body?.razorpay_payment_id
  const razorpay_signature = req.body?.razorpay_signature

  const userId = req.user.id

  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !userId) {
    return paymentFailed(res)
  }

  if (!isValidSignature(razorpay_order_id, razorpay_payment_id, razorpay_signature)) {
    return paymentFailed(res)
  }

  // The courses come from the paid order, not from the request body.
  const order = await instance.orders.fetch(razorpay_order_id)
  const courseIds = String(order.notes?.courseIds || "")
    .split(",")
    .filter(Boolean)
  if (String(order.notes?.userId) !== String(userId) || courseIds.length === 0) {
    return paymentFailed(res)
  }

  const courses = await courseService.getPurchaseInfo([...new Set(courseIds)])
  if (courses.some((course) => !course)) {
    return res.status(404).json({ success: false, message: "Course not found" })
  }

  // Idempotent: the enrollment module creates each enrollment once and publishes
  // enrollment.created for it (the notification module then sends the enrollment email).
  const newlyEnrolled = await enrollmentService.enroll({
    userId,
    courseIds: courses.map((course) => course.id),
    orderId: razorpay_order_id,
  })

  // One receipt per payment. Replaying a verification enrolls nobody new and publishes
  // nothing, so it sends no more email. (Until there is an Order record, Phase 4b,
  // "first enrollment" is how a captured payment is told apart from a replay.)
  if (newlyEnrolled.length > 0) {
    events.publish(
      "payment.captured",
      {
        orderId: razorpay_order_id,
        userId: String(userId),
        amount: order.amount,
        currency: order.currency,
        razorpayPaymentId: razorpay_payment_id,
        items: courses.map((course) => ({
          courseId: course.id,
          courseName: course.courseName,
          instructorId: course.instructorId,
          price: course.price,
        })),
      },
      { producer: "payment" }
    )
  }

  return res.status(200).json({ success: true, message: "Payment Verified" })
}

// Send Payment Success Email
// Kept for the current frontend, which calls it after verifyPayment. The receipt is now
// sent once by verifyPayment, with the amount from the Razorpay order, so this only
// validates the request and responds (it used to never respond, §1.7).
exports.sendPaymentSuccessEmail = async (req, res) => {
  const { orderId, paymentId, amount } = req.body

  const userId = req.user.id

  if (!orderId || !paymentId || !amount || !userId) {
    return res
      .status(400)
      .json({ success: false, message: "Please provide all the details" })
  }

  return res.status(200).json({ success: true, message: "Payment receipt sent" })
}
