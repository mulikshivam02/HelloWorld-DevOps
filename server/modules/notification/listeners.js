// Transactional email, driven by events from other modules (plan §4 catalog).
const events = require("../../lib/events")
const identityService = require("../identity/service")
const courseService = require("../course/service")
const notify = require("./service")

const CONSUMER = "notification"

events.subscribe("otp.requested", CONSUMER, async ({ data }) => {
  await notify.sendOtp(data.email, data.otp)
})

events.subscribe("password.changed", CONSUMER, async ({ data }) => {
  const user = await identityService.getUserContact(data.userId)
  if (user) await notify.sendPasswordChanged(user)
})

events.subscribe("password.reset_requested", CONSUMER, async ({ data }) => {
  await notify.sendPasswordReset(data.email, data.resetUrl)
})

events.subscribe("enrollment.created", CONSUMER, async ({ data }) => {
  const [user, course] = await Promise.all([
    identityService.getUserContact(data.userId),
    courseService.getCourseSummary(data.courseId),
  ])
  if (user && course) await notify.sendEnrollmentConfirmation(user, course.courseName)
})

events.subscribe("payment.captured", CONSUMER, async ({ data }) => {
  const user = await identityService.getUserContact(data.userId)
  if (user) await notify.sendPaymentReceipt(user, data)
})
