const { instance } = require("../razorpay")
const Course = require("../../course/models/Course")
const crypto = require("crypto")
const User = require("../../identity/models/User")
const mailSender = require("../../notification/mail/mailSender")
const mongoose = require("mongoose")
const {
  courseEnrollmentEmail,
} = require("../../notification/mail/templates/courseEnrollmentEmail")
const { paymentSuccessEmail } = require("../../notification/mail/templates/paymentSuccessEmail")
const CourseProgress = require("../../enrollment/models/CourseProgress")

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

  for (const course_id of courses) {
    let course
    try {
      // Find the course by its ID
      course = await Course.findById(course_id)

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
      const uid = new mongoose.Types.ObjectId(userId)
      if (course.studentsEnroled.includes(uid)) {
        return res
          .status(200)
          .json({ success: false, message: "Student is already Enrolled" })
      }

      // Add the price of the course to the total amount
      total_amount += course.price
    } catch (error) {
      console.log(error)
      return res.status(500).json({ success: false, message: error.message })
    }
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
    console.log(paymentResponse)
    res.json({
      success: true,
      data: paymentResponse,
    })
  } catch (error) {
    console.log(error)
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

  const courses = await Course.find({ _id: { $in: courseIds } })
  if (courses.length !== new Set(courseIds).size) {
    return res.status(404).json({ success: false, message: "Course not found" })
  }

  const newlyEnrolled = await enrollStudents(courses, userId)

  // Replaying a verification enrolls nobody new and sends no more email.
  if (newlyEnrolled.length > 0) {
    await sendEnrollmentEmails({
      userId,
      courses: newlyEnrolled,
      amount: order.amount / 100,
      orderId: razorpay_order_id,
      paymentId: razorpay_payment_id,
    })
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

// Enrolls the student in each course. Idempotent: enrolling twice changes nothing.
// Returns the courses the student was not already enrolled in.
const enrollStudents = async (courses, userId) => {
  const newlyEnrolled = []
  for (const course of courses) {
    const { modifiedCount } = await Course.updateOne(
      { _id: course._id },
      { $addToSet: { studentsEnroled: userId } }
    )

    const courseProgress = await CourseProgress.findOneAndUpdate(
      { courseID: course._id, userId },
      { $setOnInsert: { completedVideos: [] } },
      { upsert: true, new: true }
    )

    await User.updateOne(
      { _id: userId },
      { $addToSet: { courses: course._id, courseProgress: courseProgress._id } }
    )

    if (modifiedCount === 1) newlyEnrolled.push(course)
  }
  return newlyEnrolled
}

// One enrollment email per new course, plus one payment receipt.
async function sendEnrollmentEmails({ userId, courses, amount, orderId, paymentId }) {
  const student = await User.findById(userId)
  if (!student) return
  const name = `${student.firstName} ${student.lastName}`
  for (const course of courses) {
    await mailSender(
      student.email,
      `Successfully Enrolled into ${course.courseName}`,
      courseEnrollmentEmail(course.courseName, name)
    )
  }
  await mailSender(
    student.email,
    `Payment Received`,
    paymentSuccessEmail(name, amount, orderId, paymentId)
  )
}
